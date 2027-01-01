"use strict";
const {test} = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"), path = require("node:path");
const P = require("./profile.js"), C = require("./compare.js");
const sample = require("./sample.js");
const snapshot = x=>P.read(JSON.stringify(x));
const compare = (a,b)=>C.compare(snapshot(a),snapshot(b));
const one = (r,p)=>r.rows.find(row=>row.path===p);
const demo = compare(sample.before,sample.after);

test("order example distinguishes absence, a null, an extra type and an empty sample",()=>{
  assert.deepEqual(demo.counts,{review:4,evidence:1,added:1,changed:1,same:5,collapsed:5});
  assert.equal(demo.compared,12);
  assert.equal(demo.paths,17);
  const r=one(demo,"$.orders[].buyer.name");
  assert.deepEqual(r.after,{present:2,eligible:3,missing:1,nulls:0,types:{string:2}});
  assert.deepEqual(r.reasons,["new-missing"]);
  assert.deepEqual(one(demo,"$.orders[].buyer").reasons,["new-null"]);
  assert.deepEqual(one(demo,"$.orders[].total").after.types,{string:1,number:3});
  assert.deepEqual(one(demo,"$.orders[].items").reasons,["empty-after"]);
  assert.equal(one(demo,"$.orders[].legacy").collapsed,2);
});

test("excluded parents, explicit null and absent keys each have their own counts",()=>{
  const r=compare([{a:{b:"ok"}}],[{a:null},{a:{b:null}},{a:{}},{},{a:{b:5}},true,[]]);
  assert.deepEqual(one(r,"$[].a").after,{present:4,eligible:5,missing:1,nulls:1,types:{object:3,null:1}});
  const child=one(r,"$[].a.b");
  assert.equal(child.after.eligible,3);
  assert.equal(child.after.missing,1);
  assert.equal(child.after.nulls,1);
  assert.deepEqual(child.reasons,["new-missing","new-null","new-type","lost-type"]);
  assert.equal(one(r,"$[]").after.eligible,null);
});

test("one missing branch produces one actionable finding for the whole subtree",()=>{
  const branch={a:{x:{y:true},z:[{q:1},{q:2}]}};
  const r=compare(branch,{});
  assert.equal(r.counts.review,1);
  assert.equal(r.counts.collapsed,5);
  assert.equal(one(r,"$.a").collapsed,5);
  assert.deepEqual(C.select(r).rows.map(row=>row.reasons),[["removed"]]);
  const reverse=compare({},branch);
  assert.equal(reverse.counts.review,0);
  assert.equal(reverse.counts.added,1);
  assert.equal(reverse.counts.collapsed,5);
});

test("a whole object changing to null explains its children without phantom deletions",()=>{
  const r=compare({x:{a:{b:1}}},{x:null});
  assert.equal(r.counts.collapsed,2);
  assert.deepEqual(one(r,"$.x").reasons,["new-null","lost-type"]);
  assert.equal(one(r,"$.x").after.nulls,1);
});

test("empty arrays mean insufficient evidence in either direction and when both are empty",()=>{
  for(const [a,b,reason] of [[[1],[],"empty-after"],[[],[1],"empty-before"],[[],[],"empty-both"]]){
    const r=compare(a,b);
    assert.equal(r.rows.length,1);
    assert.equal(r.rows[0].status,"evidence");
    assert.equal(r.counts.review,0);
    assert.deepEqual(r.rows[0].reasons,[reason]);
  }
});

test("empty siblings do not hide observations elsewhere on the same array path",()=>{
  const r=compare([[],[{x:true}]],[[],[],[{x:false},{x:false}]]);
  assert.equal(r.counts.evidence,0);
  assert.equal(C.select(r).rows.length,0);
  assert.equal(one(r,"$[][]").after.present,2);
  assert.equal(one(r,"$[][].x").after.eligible,2);
});

test("array fields can change type with one explanation at the parent",()=>{
  const r=compare({xs:[{key:"A"}]},{xs:{key:"B"}});
  assert.deepEqual(one(r,"$.xs").reasons,["new-type","lost-type"]);
  assert.equal(r.counts.collapsed,3);
  assert.equal(C.select(r).rows.length,1);
});

test("type introduction and type loss are directional",()=>{
  const narrow=[{x:false},{x:true}], wide=[{x:null},{x:true},{x:1}];
  assert.deepEqual(one(compare(narrow,wide),"$[].x").reasons,["new-null","new-type"]);
  const r=one(compare(wide,narrow),"$[].x");
  assert.deepEqual(r.reasons,["lost-null","lost-type"]);
  assert.equal(r.status,"changed");
});

test("equal fractions are stable despite changes in row count, ordering and values",()=>{
  const a=[{x:42},{}],b=[{},{},{x:8},{x:0}];
  assert.equal(one(compare(a,b),"$[].x").status,"same");
  assert.equal(one(compare(a,[...b,{}]),"$[].x").status,"changed");
  assert.deepEqual(one(compare(a,[...b,{}]),"$[].x").reasons,["less-present"]);
  assert.deepEqual(one(compare(a,b.slice(1)),"$[].x").reasons,["more-present"]);
});

test("scalar roots have no field-name assumption",()=>{
  assert.deepEqual(compare(42,null).rows[0].reasons,["new-null","lost-type"]);
  assert.equal(compare("a","b").counts.same,1);
  assert.equal(compare(false,[]).counts.review,1);
});

test("snapshot comparison preserves unmasked names exactly, regardless of source order",()=>{
  const a=snapshot(sample.before),b=snapshot(sample.after);
  const json=P.serialize(a);
  const r=C.compare(P.read(json,"profile"),P.read(P.serialize(b),"profile"));
  assert.deepEqual(r,demo);
  a.fields.reverse();
  assert.deepEqual(C.compare(a,b),r);
  assert.equal(a.fields.at(-1).path.length,0);
});

test("masking leaves no names or values and IDs stay stable across filters and directions",()=>{
  const before={secretClientLabel:"private value"},after={secretClientLabel:4};
  const result=compare(before,after);
  const masked=C.select(result,"all",true);
  assert.equal(C.select(masked,"all",false).masked,true);
  const review=C.select(result,"review",true);
  assert.equal(review.rows[0].id,masked.rows[0].id);
  assert.equal(one(compare(after,before),"$.secretClientLabel").id,review.rows[0].id);
  assert.equal(result.counts.review,1);
  for(const format of ["json","markdown","csv","summary"]) {
    assert.doesNotMatch(C.render(masked,format),/secretClientLabel|private value/);
    assert.doesNotMatch(C.render(result,format),/private value/);
  }
  assert.match(C.render(result,"json"),/secretClientLabel/);
  assert.equal(result.masked,false);
});

test("scopes leave overall counts intact and totals partition all distinct paths",()=>{
  let n=0;
  for (const group of C.STATUS) {
    const selection=C.select(demo,group);
    assert.equal(selection.rows.length,demo.counts[group]);
    n+=selection.rows.length;
    assert.deepEqual(selection.counts,demo.counts);
  }
  assert.equal(n+demo.counts.collapsed,demo.paths);
  assert.throws(()=>C.select(demo,"other"),/scope/);
  assert.throws(()=>C.render(demo,"other"),/format/);
});

test("Markdown escapes table syntax, tags and mentions, CSV quotes names and string controls",()=>{
  const key='x|\n" <code> @somebody ` # []';
  const r=C.select(compare({}, {[key]:true}));
  const md=C.render(r,"markdown"), csv=C.render(r,"csv");
  assert.doesNotMatch(md,/@somebody|" <code>|x\|/);
  assert.ok(md.includes("&#124;"));
  assert.equal(csv.split("\r\n").length,3);
  assert.equal(csv.split("\r\n")[0].split(",").length,23);
  assert.ok(csv.includes('""'));
  assert.ok(csv.includes("\\n"));
  assert.match(C.render(r),/ADDED/);
});

test("SVG is reproducible, has a bounded row preview and reuses the same masked selection",()=>{
  const s=C.render(C.select(demo),"svg");
  assert.equal(s,fs.readFileSync(path.join(__dirname,"examples/field-map.svg"),"utf8").replaceAll("\r\n","\n"));
  assert.match(s,/Showing 7 of 7 selected rows/);
  assert.match(C.render(demo,"svg"),/Showing 8 of 12 selected rows/);
  const hidden=C.render(C.select(demo,"all",true),"svg");
  assert.doesNotMatch(hidden,/buyer|orders|legacy|Fiction/);
  assert.match(hidden,/PATHS HIDDEN/);
  const empty=C.render(C.select(compare(false,true)),"svg");
  assert.match(empty,/No matching fields/);
});

test("all SVG markup and coordinates are independent of user-supplied keys",()=>{
  const key="</text><script>x & y</script>";
  const r=C.render(C.select(compare({}, {[key]:true, ["a".repeat(200)]:null})),"svg");
  assert.doesNotMatch(r,/<script|<image|<foreignObject|href=|onload=/i);
  assert.match(r,/&lt;\/text&gt;&lt;script&gt;/);
  assert.match(r,/&amp;/);
  assert.match(r,/…/);
  assert.doesNotMatch(r,/a{80}/);
});

test("the README example is always the actual Markdown report",()=>{
  const expected=fs.readFileSync(path.join(__dirname,"examples/review.md"),"utf8").replaceAll("\r\n","\n");
  assert.equal(C.render(C.select(demo),"markdown"),expected);
});
