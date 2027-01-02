#!/usr/bin/env node
"use strict";
const fs = require("node:fs");
const P = require("./profile.js");
const C = require("./compare.js");

const help = [
  "ShapeDelta · Compare the shape of two local JSON samples",
  "",
  "  node cli.cjs --demo",
  "  node cli.cjs BEFORE AFTER [--format json] [--mask] [--strict]",
  "  node cli.cjs --profile BEFORE > baseline.shape.json",
  "  node cli.cjs --pool a.jsonl b.shape.json > pooled.shape.json",
  "  node cli.cjs baseline.shape.json - --after-format jsonl",
  "",
  "  --format TYPE        summary (default), json, csv, markdown or svg",
  "  --only GROUP         changes (default), all, review, evidence, added, changed or same",
  "  --mask               replace field paths in the report with IDs",
  "  --strict             exit 1 on review or evidence rows in the full comparison",
  "  --mix-pp N           compare type shares, flag changes of at least N percentage",
  "                       points (1–100). Summary, JSON or CSV. No --only.",
  "  --min-present N      minimum observations per side in mix mode (1–200000, default 1)",
  "                       In mix mode, strict exits 1 on shifts or no comparable fields.",
  "  --pool               combine 2–32 JSON arrays, JSON Lines files or array snapshots",
  "                       no deduplication, 32 MiB total input. Use without other flags.",
  "  --profile            read one sample and output its shape, including field names",
  "  --before-format F    json, jsonl or profile, including when using --profile",
  "  --after-format F     json, jsonl or profile",
  "  --demo               compare the included fictional order samples",
  "  --help, -h           show this text",
  "",
  "One file may be - for stdin. Infer .jsonl or .ndjson as JSON Lines, .shape.json",
  "as a saved profile and other extensions as JSON. Default stdin format is JSON.",
  "Reports omit scalar values. Field names and counts can still reveal sensitive information.",
  "Exit 0 for success, 1 for a strict finding, 2 for a usage, input or output error."
].join("\n")+"\n";

const messages = {
  "mixOptions":"Use --mix-pp 1..100 with optional --min-present 1..200000, no --only and summary, JSON or CSV.",
  "batches":"Choose 2 to 32 disjoint batches.",
  "arrayRoot":"Expected an array, JSON Lines, or a snapshot of an array.",
  "poolSize":"Combined input exceeds 32 MiB.",
  "args":"Invalid or repeated argument. See --help.",
  "format":"Choose summary, json, markdown, csv or svg.",
  "scope":"Unknown --only selection.",
  "mode":"Choose json, jsonl or profile.",
  "empty":"Empty input.",
  "utf8":"Expected UTF-8.",
  "syntax":"Invalid JSON. In JSON Lines mode each nonblank line must be one complete value.",
  "duplicate":"Duplicate object key.",
  "size":"Each input must fit in 8 MiB.",
  "profile":"Invalid ShapeDelta profile.",
  "values":"More than 200,000 JSON values.",
  "fields":"More than 10,000 distinct field paths.",
  "depth":"More than 48 nested path segments.",
  "path":"A field path or the combined path budget is too large.",
  "read":"Expected a readable regular file or stdin.",
  "output":"Could not write output."
};
function options(args) {
  if (args.includes("--help") || args.includes("-h")) return {help:true};
  const parsed = {files:[],format:"summary",only:"changes"};
  const seen = new Set();
  const values = {
    "--format":["summary","json","markdown","csv","svg"],
    "--only":["all","changes",...C.STATUS],
    "--before-format":["json","jsonl","profile"],
    "--after-format":["json","jsonl","profile"]
  };
  for (let i=0;i<args.length;i++) {
    const k = args[i];
    if (k==="-" || !k.startsWith("-")) {
      if (!k) throw Error("args");
      parsed.files.push(k);
      continue;
    }
    if (seen.has(k)) throw Error("args");
    seen.add(k);
    if (["--mask","--strict","--demo","--profile","--pool"].includes(k)) parsed[k.slice(2)]=true;
    else if (k==="--mix-pp" || k==="--min-present") {
      const raw=args[++i];
      if (!/^[1-9]\d{0,5}$/.test(raw)) throw Error("mixOptions");
      parsed[k.slice(2)]=Number(raw);
    }
    else if (Object.hasOwn(values,k)) {
      const value=args[++i];
      if (!values[k].includes(value)) throw Error(k==="--only" ? "scope" : k==="--format" ? "format" : "mode");
      parsed[k.slice(2)]=value;
    } else throw Error("args");
  }
  if (parsed["min-present"] && !parsed["mix-pp"]) throw Error("mixOptions");
  if (parsed["mix-pp"] && (parsed["mix-pp"]>100 || parsed["min-present"]>200000 ||
      seen.has("--only") || !["json","csv","summary"].includes(parsed.format))) throw Error("mixOptions");
  if (parsed.pool) {
    if (seen.size!==1 || parsed.files.filter(f=>f==="-").length>1) throw Error("args");
    if (parsed.files.length<2 || parsed.files.length>P.MAX_BATCHES) throw Error("batches");
  } else if (parsed.profile) {
    if (parsed.files.length!==1 || [...seen].some(k=>!["--profile","--before-format"].includes(k))) throw Error("args");
  } else if (parsed.demo) {
    if (parsed.files.length || parsed["before-format"] || parsed["after-format"]) throw Error("args");
  } else if (parsed.files.length!==2 || parsed.files.every(f=>f==="-")) throw Error("args");
  return parsed;
}
async function load(file, mode, side, budget) {
  try {
    if (file!=="-") {
      const st=fs.lstatSync(file);
      if (!st.isFile() || st.isSymbolicLink()) throw Error("read");
      if (st.size>P.MAX_BYTES) throw Error("size");
    }
    const stream=file==="-" ? process.stdin : fs.createReadStream(file);
    const chunks=[];
    let n=0;
    for await (const chunk of stream) {
      if ((n+=chunk.length)>P.MAX_BYTES) throw Error("size");
      if (budget && (budget.bytes+=chunk.length)>P.MAX_BATCH_BYTES) throw Error("poolSize");
      chunks.push(chunk);
    }
    return P.read(P.decode(Buffer.concat(chunks)), mode || P.detect(file));
  } catch (err) {
    const code=Object.hasOwn(messages,err.message) ? err.message : "read";
    const message=Object.assign(Error(code),{side});
    if (err.line) { message.line=err.line; message.column=err.column; }
    throw message;
  }
}

async function main(args) {
  const opts=options(args);
  if (opts.help) return help;
  if (opts.pool) {
    const combined=P.createPool(), budget={bytes:0};
    for (const [i,file] of opts.files.entries()) {
      const side="batch "+(i+1);
      const profile=await load(file,undefined,side,budget);
      try { combined.add(profile); }
      catch(e) { e.side=side; throw e; }
    }
    return P.serialize(combined.finish());
  }
  const demo=opts.demo ? require("./sample.js") : null;
  const get=(name,index)=>demo ? P.read(JSON.stringify(demo[name])) :
    load(opts.files[index],opts[name+"-format"],name);
  const before=await get("before",0);
  if (opts.profile) return P.serialize(before);
  const report=C.compare(before,await get("after",1));
  if (opts["mix-pp"]) {
    const mix=C.mix(report,opts["mix-pp"],opts["min-present"],opts.mask);
    if (opts.strict && (mix.flagged || !mix.compared)) process.exitCode=1;
    return C.renderMix(mix,opts.format);
  }
  if (opts.strict && (report.counts.review || report.counts.evidence)) process.exitCode=1;
  return C.render(C.select(report,opts.only,opts.mask),opts.format);
}
function diagnostic(err) {
  const prefix=err.side ? err.side + (err.line ? " "+err.line+":"+err.column : "") + " · " : "";
  process.stderr.write("ShapeDelta · "+prefix+(Object.hasOwn(messages,err.message) ? messages[err.message] : messages.read)+"\n");
  process.exitCode=2;
}
if (require.main === module) {
  process.stdout.on("error",()=>diagnostic(Error("output")));
  main(process.argv.slice(2)).then(result=>process.stdout.write(result)).catch(diagnostic);
}
module.exports = {options};
