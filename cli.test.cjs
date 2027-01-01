"use strict";
const {test} = require("node:test");
const assert = require("node:assert/strict");
const {spawnSync} = require("node:child_process");
const fs = require("node:fs"), path = require("node:path"), os = require("node:os");
const P = require("./profile.js"), C = require("./compare.js");
const before="examples/before.json",after="examples/after.json";
const raw=name=>fs.readFileSync(path.join(__dirname,name),"utf8");
const run=(args,input="",status=0)=>{
  const p=spawnSync(process.execPath,[path.join(__dirname,"cli.cjs"),...args],
    {cwd:__dirname,encoding:"utf8",input,windowsHide:true,timeout:25000});
  assert.ifError(p.error);
  assert.equal(p.status,status,p.stderr || args.join(" "));
  if (status===2) {assert.equal(p.stdout,""); assert.match(p.stderr,/^ShapeDelta/);}
  else assert.equal(p.stderr,"");
  return status===2?p.stderr:p.stdout;
};
const report=C.compare(P.read(raw(before)),P.read(raw(after)));

test("demo and both files agree with the core for every export format",()=>{
  for (const fmt of ["summary","json","csv","markdown","svg"]) {
    const expected=C.render(C.select(report),fmt);
    assert.equal(run(["--demo","--format",fmt]),expected);
    assert.equal(run([before,after,"--format",fmt]),expected);
  }
});

test("pipe a profile, a raw JSON file, or a JSON Lines stream to either side",()=>{
  const profile=run(["--profile",before]);
  assert.equal(profile,P.serialize(P.read(raw(before))));
  assert.doesNotMatch(profile,/A-101|Ash/);
  assert.equal(run(["-",after,"--before-format","profile"],profile),run([before,"-"],raw(after)));
  const expected=run([before+"l",after+"l","--mask"]);
  assert.equal(run([before+"l","-","--after-format","jsonl","--mask"],raw(after+"l")),expected);
  assert.doesNotMatch(expected,/orders|buyer/);
});

test("read both local .shape.json files and preserve all inputs byte for byte",t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"samples-"));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const snapshots=[before,after].map(file=>{
    const data=run(["--profile",file]);
    const name=path.join(dir,path.basename(file)+".shape.json");
    fs.writeFileSync(name,data);
    return {name,data};
  });
  const output=run([...snapshots.map(x=>x.name),"--format","json","--only","all"]);
  assert.deepEqual(JSON.parse(output),report);
  for (const {name,data} of snapshots) assert.equal(fs.readFileSync(name,"utf8"),data);
  assert.equal(fs.readdirSync(dir).length,2);
});

test("strict mode checks the entire comparison even when the filtered list is empty",()=>{
  assert.match(run(["--demo","--strict","--only","added"],"",1),/ADDED/);
  const empty=JSON.parse(run([before,"-","--strict","--only","same","--format","json"],"null",1));
  assert.deepEqual(empty.rows,[]);
  assert.equal(empty.counts.review,1);
  assert.match(run([before,before,"--strict"]),/0 review/);
  const addition=JSON.parse(raw(before));addition.bonus=42;
  assert.match(run([before,"-","--strict"],JSON.stringify(addition)),/ADDED/);
});

test("an empty array fails strict mode even when no field disappeared",()=>{
  const later=JSON.parse(raw(before));
  later.orders.forEach(order=>{order.items=[];});
  const out=run([before,"-","--strict"],JSON.stringify(later),1);
  assert.match(out,/0 review · 1 insufficient evidence/);
  assert.match(out,/No later array items/);
});

test("masking applies to summaries, JSON, CSV and Markdown without mutating the selection",()=>{
  for (const fmt of ["summary","json","csv","markdown","svg"]) {
    const output=run(["--demo","--only","review","--format",fmt,"--mask"]);
    assert.equal(output,C.render(C.select(report,"review",true),fmt));
    assert.doesNotMatch(output,/orders|legacy|name|A-104|Noor/);
  }
});

test("input failures do not print values, keys, file names or partial reports",()=>{
  const privateText='{"confidential":"never print this","b":bad}';
  const msg=run([before,"-"],privateText,2);
  assert.match(msg,/after 1:\d+/);
  assert.doesNotMatch(msg,/confidential|never print|bad/);
  assert.doesNotMatch(run(["unavailable-private-file.json",after],"",2),/unavailable-private-file/);
  assert.match(run([".",after],"",2),/regular file/);
  assert.match(run(["--profile","-"],Buffer.from([0xff]),2),/UTF-8/);
  assert.match(run(["--profile","-"],'{"x":1,"x":2}',2),/Duplicate/);
  assert.match(run(["--profile","-","--before-format","profile"],"{}",2),/Invalid ShapeDelta/);
});

test("ambiguous CLI usage fails with exit 2 while help needs no input",()=>{
  const {options}=require("./cli.cjs");
  assert.match(run(["--help"]),/before-format/);
  assert.match(run(["--demo","--mask","--mask"],"",2),/repeated/);
  for (const args of [[],["-","-"],[before],["--demo",before],["--demo","--mask","--mask"],
    ["--demo","--before-format","json"],["--profile",before,"--mask"],["--profile",before,after],
    ["--only","reviewed",before,after],["--demo","--format","yaml"],["--bogus"],[before,after,"--before-format"]])
    assert.throws(()=>options(args),/args|scope|format|mode/);
});
