"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"), path=require("node:path"), os=require("node:os");
const {spawnSync}=require("node:child_process");
const P=require("./profile.js"), C=require("./compare.js");
const first="examples/before.jsonl", second="examples/after.jsonl";
const data=file=>fs.readFileSync(path.join(__dirname,file),"utf8");
const read=file=>P.read(data(file),"jsonl");
const cli=(args,input="")=>spawnSync(process.execPath,["cli.cjs","--pool",...args],
  {cwd:__dirname,encoding:"utf8",input});
const sample=x=>P.read(JSON.stringify(x));
const field=(profile,name)=>profile.fields.find(f=>P.label(f.path)===name).types;

test("pooling unequal order batches matches a fresh scan and counts the array root only once",()=>{
  const x=read(first), y=read(second);
  const a=P.pool([x,y]), b=P.read(data(first).trim()+"\n"+data(second),"jsonl");
  assert.deepEqual(a,b);
  assert.deepEqual(field(a,"$"),{array:1});
  assert.equal(P.itemCount(a),7);
  assert.deepEqual(field(a,"$[].total"),{string:1,number:6});
  assert.deepEqual(field(a,"$[].buyer"),{object:6,null:1});
  assert.deepEqual(field(a,"$[].buyer.name"),{string:5});
  assert.deepEqual(C.compare(a,x),C.compare(b,x));
  assert.equal(P.serialize(a),P.serialize(P.pool([y,x])));
  assert.deepEqual(x,read(first));
  assert.doesNotMatch(P.serialize(a),/A-10|Ash|Robin|north|ink/);
});

test("empty batches, sparse objects, literal keys, null elements and nested arrays retain distinct paths",()=>{
  const x=P.read('[{"__proto__":{"a":1},"[]":true,"":{"a.b":[]}},null]');
  const y=P.read('[[],[1],{"__proto__":null,"[]":0,"items":[[],[null]]}]');
  const p=P.pool([sample([]),x,y]);
  assert.equal(P.itemCount(p),5);
  assert.equal(P.itemCount(P.pool([sample([]),sample([])])),0);
  assert.deepEqual(field(p,"$[].__proto__"),{object:1,null:1});
  assert.deepEqual(field(p,"$[][]"),{number:1});
  assert.deepEqual(field(p,"$[].items[][]"),{null:1});
  assert.equal({}.a,undefined);
  assert.deepEqual(P.read(P.serialize(p),"profile"),p);
});

test("pooling is associative and overlapping batches are deliberately counted twice",()=>{
  const a=sample([{a:"x"}]), b=sample([2,3]), c=sample([null,[{}]]);
  assert.deepEqual(P.pool([P.pool([a,b]),c]),P.pool([a,P.pool([b,c])]));
  assert.deepEqual(P.pool([a,a]),sample([{a:"x"},{a:"y"}]));
});

test("100 seeded partitions with missing keys and mixed JSON types reproduce a direct sample",()=>{
  let s=27;
  const n=m=>((s=(Math.imul(s,1664525)+1013904223)>>>0)>>>7)%m;
  for (let i=0;i<100;i++) {
    const batches=Array.from({length:2+n(5)},()=>Array.from({length:n(10)},()=>{
      const options=[null,3,{},false,{x:1},{x:[{p:true},null]},{x:"s",y:[]},["q",[1]]];
      return options[n(options.length)];
    }));
    assert.deepEqual(P.pool(batches.map(sample)),sample(batches.flat()));
  }
});

test("reject non-array profiles and malformed snapshots without retaining a partial result",()=>{
  const good=sample([{}]);
  for (const invalid of [sample({}),sample(null),sample(true)]) {
    const p=P.createPool();
    p.add(good); p.add(good);
    assert.throws(()=>p.add(invalid),/arrayRoot/);
    assert.throws(()=>p.finish(),/batches/);
  }
  const bad=structuredClone(good);
  bad.fields.push({path:[null,"orphan"],types:{string:200}});
  assert.throws(()=>P.pool([good,bad]),/profile/);
  for (const count of [0,1,P.MAX_BATCHES+1])
    assert.throws(()=>P.pool(Array(count).fill(good)),/batches/);
  assert.equal(P.itemCount(P.pool(Array(P.MAX_BATCHES).fill(good))),P.MAX_BATCHES);
});

test("apply observation, path and field limits to the union",()=>{
  const p=sample([1]);
  field(p,"$[]").number=P.MAX_VALUES-2;
  assert.equal(P.itemCount(P.pool([p,sample([1])])),P.MAX_VALUES-1);
  assert.throws(()=>P.pool([p,sample([1,1])]),/values/);
  const wide=(lead,count,len)=>sample([Object.fromEntries(Array.from({length:count},(_,i)=>
    [lead+String(i)+"a".repeat(len),true]))]);
  assert.throws(()=>P.pool([wide("x",5000,0),wide("y",5000,0)]),/fields/);
  assert.throws(()=>P.pool([wide("x",1400,800),wide("y",1400,800)]),/path/);
});

test("CLI can combine saved profiles, JSON Lines and an array on stdin",t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"shape-pool-"));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const f=path.join(dir,"input.shape.json"), before=P.serialize(read(first));
  fs.writeFileSync(f,before);
  const out=cli([f,second,"-"],'[{"total":1}]');
  assert.equal(out.status,0);
  assert.equal(out.stdout,P.serialize(P.pool([read(first),read(second),sample([{total:1}])])));
  assert.equal(fs.readFileSync(f,"utf8"),before);
  const same=cli([first,second]);
  assert.equal(same.stdout,P.serialize(P.pool([read(first),read(second)])));
  assert.equal(same.stderr,"");
});

test("failed CLI pools omit sample details, paths and output",()=>{
  for (const args of [[first],[first,"examples/after.json"],["-","-"],[first,second,"--mask"],
    [first,second,"--profile"],[first,"-"],[first,second,"--format","json"]]) {
    const out=cli(args,'[{"private":"SECRET"},]');
    assert.equal(out.status,2);
    assert.equal(out.stdout,"");
    assert.doesNotMatch(out.stderr,/examples|after\.json|private|SECRET|A-10/);
  }
  assert.match(cli([first,"examples/after.json"]).stderr,/batch 2/);
});
