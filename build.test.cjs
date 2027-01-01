"use strict";
const {test} = require("node:test");
const assert = require("node:assert/strict");
const {createHash} = require("node:crypto");
const path = require("node:path"), fs = require("node:fs");
const build = require("./build.cjs"), sample=require("./sample.js"), words=require("./words.js");
const P = require("./profile.js"), C = require("./compare.js");
const read = file=>fs.readFileSync(path.join(__dirname,file),"utf8").replaceAll("\r\n","\n");

test("the single file is deterministic and pins each script and stylesheet",()=>{
  const app=build();
  assert.equal(app,build());
  const policy=app.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];
  assert.match(policy,/default-src 'none'/);
  assert.match(policy,/connect-src 'none'/);
  assert.doesNotMatch(policy,/unsafe-inline|unsafe-eval|'self'/);
  assert.doesNotMatch(app,/<link |<script [^>]*src=|<iframe|<img /i);
  for (const tag of ["script","style"]) {
    const blocks=[...app.matchAll(new RegExp("<"+tag+">([\\s\\S]*?)</"+tag+">","g"))];
    const pins=policy.split(";").map(v=>v.trim()).find(v=>v.startsWith(tag+"-src ")).split(" ").slice(1);
    assert.equal(blocks.length,tag==="style"?1:5);
    assert.deepEqual(pins,blocks.map(m=>"'sha256-"+createHash("sha256").update(m[1]).digest("base64")+"'"));
  }
  assert.equal(JSON.parse(read("package.json")).version,P.VERSION);
});

test("the example files, JSON Lines and both embedded inputs agree",()=>{
  for(const key of ["before","after"]) {
    assert.deepEqual(JSON.parse(read("examples/"+key+".json")),sample[key]);
    const data=read("examples/"+key+".jsonl");
    assert.deepEqual(P.read(data,"jsonl"),P.read(JSON.stringify(sample[key].orders)));
  }
});

test("translations have distinct keys and separate batch totals from array details",()=>{
  const keys=[...read("words.js").matchAll(/(?:^|,)\s*"?([\w-]+)"?\s*:\s*\[/gm)].map(m=>m[1]);
  assert.deepEqual(keys.slice().sort(),Object.keys(words).sort());
  assert.deepEqual(words.batchItems,["items","条记录"]);
  assert.notDeepEqual(words.batchItems,words.itemCount);
});

test("the UI has both languages for template strings, statuses, types and reasons",()=>{
  const html=read("index.html"),js=read("app.js");
  const keys=[...html.matchAll(/data-i="([\w-]+)"/g),...js.matchAll(/\bt\("([\w-]+)"\)/g)].map(m=>m[1]);
  for (const key of [...keys,...C.STATUS,...P.TYPES,...Object.keys(C.NAMES)]) {
    assert.equal(words[key]?.length,2,key);
    assert.ok(words[key].every(v=>v.trim()),key);
  }
  const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
  assert.equal(new Set(ids).size,ids.length);
  for(const [,id] of js.matchAll(/\$\("([^"]+)"\)/g)) assert.ok(ids.includes(id),id);
});

test("browser code uses text nodes and contains no network or persistent storage calls",()=>{
  const src=["profile","compare","app"].map(file=>read(file+".js")).join("\n");
  assert.doesNotMatch(src,/\b(?:XMLHttpRequest|WebSocket|localStorage|sessionStorage|indexedDB)\b|\b(?:eval|fetch)\s*\(|\.innerHTML\b/);
});
