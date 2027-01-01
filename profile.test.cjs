"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const P = require("./profile.js");
const sample = require("./sample.js");
const profile = value=>P.read(JSON.stringify(value));
const at = (p,path)=>p.fields.find(row=>P.label(row.path)===path)?.types;

test("all JSON primitives including huge exponents are profiled by token kind",()=>{
  const raw='["19","",7,-0,3.2e+91,1e9999,false,true,null,{},[]]';
  const result=P.read(raw);
  assert.deepEqual(at(result,"$[]"),{object:1,array:1,string:2,number:4,boolean:2,null:1});
  for (const [s,t] of [['""',"string"],["0","number"],["false","boolean"],["null","null"],["[]","array"],["{}","object"]])
    assert.deepEqual(at(P.read(s),"$"),{[t]:1});
});

test("escaped keys and values, line endings and a leading UTF-8 BOM are handled",()=>{
  const input='\ufeff{\r\n"\\u00e9":"a\\r\\n\\t\\u0000\\\\\\/\\\"b", "d": [ 0 , 1 ] \r\n}';
  const v=P.read(P.decode(Buffer.from(input)));
  assert.equal(at(v,'$["é"]').string,1);
  assert.equal(at(v,"$.d[]").number,2);
  assert.throws(()=>P.decode(Uint8Array.from([0xc0,0x80])),/utf8/);
  assert.throws(()=>P.read("\ufeff\ufeff{}"),/syntax/);
});

test("extension detection only opts into saved snapshots with the full suffix",()=>{
  assert.deepEqual(["file.json","raw","A.JSONL","A.NDJSON","A.Shape.JSON","shape.json"].map(P.detect),
    ["json","json","jsonl","jsonl","profile","json"]);
  assert.throws(()=>P.read("{}","other"),/mode/);
});

test("JSON Lines profiles match arrays, including mixed values and blank lines",()=>{
  const data=[null,{"multi":"first\nsecond"},false,{},[9,10]];
  const lines=data.map(x=>JSON.stringify(x)).join("\r\n  \r\n");
  assert.deepEqual(P.read("\ufeff\t\n"+lines+"\n ","jsonl"),profile(data));
  assert.throws(()=>P.read("\n   \r\n","jsonl"),/empty/);
  for (const txt of ["true false","[\n1\n]","{}\r{}","1\n{\"s\":1}\n,"])
    assert.throws(()=>P.read(txt,"jsonl"),/syntax/);
});

test("syntax errors include location and never echo keys or scalar text",()=>{
  for (const text of ['[\n"private",\n]', '{"secret":nope}', 'null "private"', '0.', '01', '1e', '+1',
    '[-.2]', '[1,]', '{"a":3,}', 'NaN','undefined','"bad\\q"','"unclosed','"\\uD00"', '"literal\nline"', '/*x*/{}','{"x" true}']) {
    assert.throws(()=>P.read(text),e=>e.message==="syntax" && e.line>=1 && e.column>=1);
  }
  assert.throws(()=>P.read('{"ok":1}\n{"oops":#1}',"jsonl"),e=>e.line===2&&e.column===9);
  assert.throws(()=>P.read(" \n\t"),/empty/);
});

test("duplicate keys are rejected after escape decoding, with scope per object",()=>{
  assert.throws(()=>P.read('{"a":0,"\\u0061":2}'),/duplicate/);
  assert.throws(()=>P.read('{"x":{"t":false,"t":true}}'),/duplicate/);
  assert.throws(()=>P.read('{"x":0,"x":2}',"profile"),/duplicate/);
  assert.doesNotThrow(()=>P.read('[{"x":{"x":1}},{"x":"ok"}]'));
});

test("unusual keys, nested arrays, reserved object names and bidi controls stay distinct",()=>{
  const p=P.read('{"a.b":1,"a":{"b":2},"0":3,"":true,"[]":"s","__proto__":4,"constructor":null,"a[]":[],"x":[[1],[2]],"\\u202ek":true}');
  const labels=p.fields.map(r=>P.label(r.path));
  for(const name of ['$.a.b','$["a.b"]','$["0"]','$[""]','$["[]"]','$.__proto__','$.constructor','$["a[]"]','$.x[][]','$["\\u202ek"]'])
    assert.ok(labels.includes(name),name);
  assert.equal(new Set(labels).size,labels.length);
  assert.equal(at(p,"$.x[][]").number,2);
  assert.doesNotMatch(labels.join(""),/\u202e/);
  assert.deepEqual(P.read(P.serialize(p),"profile"),p);
});

test("canonical profiles retain names and counts without retaining scalar values",()=>{
  const p=profile(sample.before), out=P.serialize(p);
  assert.doesNotMatch(out,/A-101|Ash|north|parcel_03|Robin/);
  const reversed=structuredClone(sample.before);
  reversed.orders.reverse();
  reversed.cursor="different-cursor";
  assert.equal(P.serialize(profile(reversed)),out);
  assert.deepEqual(P.read(out,"profile"),p);
  const copy=structuredClone(p);copy.fields.reverse();
  assert.equal(P.serialize(copy),out);
});

test("snapshots reject stray fields, duplicate paths and inconsistent roots",()=>{
  const p=profile({x:2});
  for (const change of [
    o=>o.format="other",o=>o.leak=true,o=>o.fields[1].value="private",
    o=>o.fields.pop()&&o.fields.pop(),o=>o.fields.shift(),o=>o.fields.push(o.fields[1]),
    o=>o.fields[0].types.object=2,o=>o.fields[1].path=[false],o=>o.fields[1].types={bad:1},
    o=>o.fields[1].types={},o=>o.fields[1].types.number=0,o=>o.fields[1].types.number=1.5,
    o=>o.fields[1].types.number=-1,o=>o.fields[1].types.number="1",o=>o.fields[1].types.number=2,
    o=>o.fields[1].path=["orphan","x"],o=>o.fields[1].path=[null]
  ]) {
    const copy=structuredClone(p);change(copy);
    assert.throws(()=>P.read(JSON.stringify(copy),"profile"),/profile/);
  }
  assert.throws(()=>P.read('{"x":true}',"profile"),/profile/);
});

test("exact depth and path-byte limits fail closed above the boundary",()=>{
  const build=n=>"[".repeat(n)+"1"+"]".repeat(n);
  assert.equal(P.read(build(P.MAX_DEPTH)).fields.length,P.MAX_DEPTH+1);
  assert.throws(()=>P.read(build(P.MAX_DEPTH+1)),/depth/);
  assert.doesNotThrow(()=>profile({["x".repeat(P.MAX_PATH-4)]:1}));
  assert.throws(()=>profile({["x".repeat(P.MAX_PATH-3)]:1}),/path/);
  assert.throws(()=>profile({["字".repeat(341)]:1}),/path/);
  const many=Object.fromEntries(Array.from({length:3000},(_,i)=>["q".repeat(700)+i,null]));
  assert.throws(()=>profile(many),/path/);
});

test("8 MiB bound uses UTF-8 bytes and the parser accepts a single long string",()=>{
  const large='"'+"x".repeat(P.MAX_BYTES-2)+'"';
  assert.equal(at(P.read(large),"$").string,1);
  assert.throws(()=>P.read(large+" "),/size/);
  const escaped = '"'+'\\n'.repeat(1600000);
  assert.equal(at(P.read(escaped+'"'),"$").string,1);
  assert.throws(()=>P.read(escaped+'\\u1'),/syntax/);
  assert.throws(()=>P.read(large.slice(0,-1)),/syntax/);
  assert.throws(()=>P.read('"N'+"字".repeat(2800000)+'"'),/size/);
  assert.throws(()=>P.decode({byteLength:P.MAX_BYTES+1}),/size/);
});

test("field and observation caps count the root and every array member",()=>{
  const large=Object.fromEntries(Array.from({length:P.MAX_FIELDS-1},(_,i)=>["v"+i,i]));
  assert.equal(profile(large).fields.length,P.MAX_FIELDS);
  large.extra=1;
  assert.throws(()=>profile(large),/fields/);
  const text="["+"0,".repeat(P.MAX_VALUES-2)+"0]";
  assert.equal(at(P.read(text),"$[]").number,P.MAX_VALUES-1);
  assert.throws(()=>P.read(text.slice(0,-1)+",0]"),/values/);
});

test("seeded nested samples match a separate in-memory reference traversal",()=>{
  let seed=181;
  const rand=n=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)>>>7)%n;
  const names=["a","b c","a.b","[\n]","こんにちは","/","#","__proto__","",'"',"\\","😀"];
  function next(depth) {
    const n=rand(depth?9:5);
    if (n<5) return [rand(7),"s"+rand(6),null,true,false][n];
    if (n<7) return Array.from({length:rand(5)},()=>next(depth-1));
    return Object.fromEntries(Array.from({length:rand(5)},()=>[names[rand(names.length)],next(depth-1)]));
  }
  for (let sampleId=0;sampleId<240;sampleId++) {
    const value=next(5), expected=new Map();
    function visit(item,path) {
      const k=JSON.stringify(path);
      if(!expected.has(k)) expected.set(k,{});
      const types=expected.get(k);
      const t=item===null?"null":Array.isArray(item)?"array":typeof item;
      types[t]=(types[t]||0)+1;
      if (t==="array") for(const part of item) visit(part,[...path,null]);
      if (t==="object") for(const [name,part] of Object.entries(item)) visit(part,[...path,name]);
    }
    visit(value,[]);
    const got=P.read(JSON.stringify(value,null,rand(4)));
    assert.deepEqual(new Map(got.fields.map(r=>[JSON.stringify(r.path),r.types])),expected);
    assert.equal(P.serialize(P.read(P.serialize(got),"profile")),P.serialize(got));
  }
});
