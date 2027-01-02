"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const P=require("./profile.js"),C=require("./compare.js");
const {spawnSync}=require("node:child_process");
const cli=(...args)=>spawnSync(process.execPath,["cli.cjs",...args],{cwd:__dirname,encoding:"utf8"});
const profile=x=>P.read(JSON.stringify(x));
const diff=(a,b)=>C.compare(profile(a),profile(b));
const list=(n,x)=>Array.from({length:n},(_,i)=>({x:i<x?null:12}));
test("null incidence can change even with identical field sets, coverage and types",()=>{
  const r=diff(list(10,1),list(10,7));
  assert.equal(r.compared,r.counts.same);
  const mix=C.mix(r,60);
  assert.equal(mix.flagged,1);
  assert.deepEqual(mix.rows[0].changes,[{type:"number",before:9,after:3,deltaPP:-60},{type:"null",before:1,after:7,deltaPP:60}]);
  assert.equal(C.mix(r,61).flagged,0);
});
test("denominator is present values, not missing fields, null parents or missing array entries",()=>{
  const r=diff([null,{},...list(4,2)],[null,...list(8,4)]);
  const m=C.mix(r,1);
  assert.ok(!m.rows.some(x=>x.path==="$[].x"));
  assert.equal(C.mix(r,1,7).compared,0);
  const d=C.mix(diff([{},...list(3,1)],list(5,4)),46,3);
  const score=d.rows.find(x=>x.path==="$[].x");
  assert.deepEqual([score.before,score.after],[3,5]);
  assert.equal(score.changes[0].deltaPP,-46.6667);
});
test("single-sided keys and collapsed branches have distinct exclusion counts",()=>{
  const mixed=C.mix(diff([{a:2,old:[]},{a:3}],[{a:2,new:{k:true}}]),20);
  assert.equal(mixed.oneSided,2);
  assert.ok(mixed.collapsed>0);
  assert.equal(mixed.compared+mixed.oneSided+mixed.insufficient,4+1);
});
test("threshold decisions use exact rational counts before rounding",()=>{
  const compare=(a,b)=>C.mix(diff(list(3,0),list(a,b)),25);
  assert.equal(compare(3999,999).flagged,0);
  assert.equal(compare(4000,1000).flagged,1);
  for(let n=1;n<=24;n++)for(let x=0;x<=n;x++){
    const t=C.mix(diff(list(3,1),list(n,x)),10);
    assert.equal(t.flagged,Number(Math.abs(3*x-n)*10>=3*n));
  }
});
test("masking removes paths and observed values across all mix exports",()=>{
  const r=diff([{private_label:"never_echo"}],[{private_label:12}]);
  const m=C.mix(r,100,1,true);
  assert.equal(m.rows[0].path,null);
  assert.equal(m.rows[0].changes.length,2);
  for (const f of ["summary","csv","json"]){
    const out=C.renderMix(m,f);
    assert.doesNotMatch(out,/private_label|never_echo/);
    assert.match(out,/F\d{3}/);
  }
  assert.equal(C.mix(C.select(r,"all",true),1).masked,true);
  assert.throws(()=>C.mix(C.select(r,"changes"),20),/mixOptions/);
});
test("row label collisions and CSV quoting preserve distinct identifiers",()=>{
  const r=diff([{'a".b':1,a:{b:2}}],[{'a".b':false,a:{b:true}}]);
  const m=C.mix(r,100);
  assert.equal(new Set(m.rows.map(x=>x.id)).size,2);
  assert.equal(C.renderMix(m,"csv").trim().split("\r\n").length,5);
});
test("CLI reports thresholds, distinguishes no comparable evidence and keeps ordinary strict unchanged",()=>{
  const files=["examples/mix-before.jsonl","examples/mix-after.jsonl"];
  assert.equal(cli(...files,"--strict").status,0);
  const output=cli(...files,"--mix-pp","60","--min-present","10","--format","json","--strict");
  assert.equal(output.status,1,output.stderr);
  assert.equal(JSON.parse(output.stdout).flagged,1);
  assert.equal(cli(...files,"--strict","--mix-pp","61").status,0);
  const none=cli(...files,"--mix-pp","10","--min-present","11","--strict");
  assert.equal(none.status,1);
  assert.match(none.stdout,/0 compared/);
  const sample=JSON.parse(cli("--demo","--mix-pp","25","--format","json","--mask").stdout);
  assert.equal(sample.flagged,2);
  assert.ok(sample.rows.every(r=>!r.path));
});
test("reject invalid threshold, unsupported formats and misplaced options",()=>{
  for(const args of [["--mix-pp","101"],["--mix-pp","1.5"],["--mix-pp","1","--only","same"],
    ["--min-present","5"],["--mix-pp","20","--min-present","0"],["--mix-pp","5","--format","svg"]]){
    const r=cli("--demo",...args);
    assert.equal(r.status,2);
    assert.equal(r.stdout,"");
  }
});
