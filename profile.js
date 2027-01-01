/* A bounded JSON reader. Only object keys are decoded. Scalar values never enter a profile. */
(function(root, make) {
  if (typeof module === "object" && module.exports) module.exports = make();
  else root.ShapeProfile = make();
})(this, function() {
  "use strict";
  const VERSION = "0.2.0";
  const MAX_BATCHES = 32, MAX_BATCH_BYTES = 32 * 1024 * 1024;
  const FORMAT = "shapedelta-profile/1";
  const TYPES = ["object", "array", "string", "number", "boolean", "null"];
  const MAX_BYTES = 8 * 1024 * 1024, MAX_VALUES = 200000, MAX_FIELDS = 10000;
  const MAX_DEPTH = 48, MAX_PATH = 1024, PATH_BUDGET = 2 * 1024 * 1024;
  const encoder = new TextEncoder();
  const size = s => encoder.encode(s).byteLength;
  const key = path => JSON.stringify(path);
  const total = types => Object.values(types).reduce((sum,n) => sum + n,0);
  const order = (a,b) => a < b ? -1 : a > b ? 1 : 0;
  const object = x => x !== null && typeof x === "object" && !Array.isArray(x);
  const fields = (x, names) => object(x) && Object.keys(x).length === names.length &&
    names.every(k => Object.hasOwn(x,k));

  function error(code, line, column) {
    const e = Error(code);
    if (line) { e.line = line; e.column = column; }
    throw e;
  }
  function decode(bytes) {
    if (bytes.byteLength > MAX_BYTES) error("size");
    try { return new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(bytes); }
    catch { error("utf8"); }
  }
  function label(path) {
    let result = "$";
    for (const part of path) {
      if (part === null) result += "[]";
      else if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(part)) result += "." + part;
      else result += "[" + JSON.stringify(part).replace(/[\x7f-\x9f\u061c\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g,
        c => "\\u" + c.charCodeAt(0).toString(16).padStart(4,"0")) + "]";
    }
    return result;
  }
  function sortRows(rows) {
    return rows.map(row => ({ name:label(row.path), row }))
      .sort((a,b) => order(a.name,b.name)).map(pair => pair.row);
  }

  // Derive a canonical, re-readable snapshot. Validate imported profiles as
  // data: no unknown keys, orphan fields or impossible object denominators.
  function normalize(input) {
    if (!fields(input,["format","fields"]) || input.format !== FORMAT ||
        !Array.isArray(input.fields) || !input.fields.length) error("profile");
    if (input.fields.length > MAX_FIELDS) error("fields");
    let bytes = 0, values = 0;
    const index = new Map();
    for (const item of input.fields) {
      if (!fields(item,["path","types"]) || !Array.isArray(item.path) ||
          !object(item.types) || !Object.keys(item.types).length) error("profile");
      if (item.path.length > MAX_DEPTH) error("depth");
      if (item.path.some(p => p !== null && typeof p !== "string")) error("profile");
      const id = key(item.path);
      if (index.has(id)) error("profile");
      const length = size(id);
      if (length > MAX_PATH || (bytes += length) > PATH_BUDGET) error("path");
      const types = {};
      if (Object.keys(item.types).some(t => !TYPES.includes(t))) error("profile");
      for (const t of TYPES) {
        if (!Object.hasOwn(item.types,t)) continue;
        const n = item.types[t];
        if (!Number.isSafeInteger(n) || n <= 0) error("profile");
        if ((values += n) > MAX_VALUES) error("values");
        types[t] = n;
      }
      index.set(id, {path:item.path.slice(), types});
    }
    const root = index.get("[]");
    if (!root || total(root.types) !== 1) error("profile");
    for (const {path,types} of index.values()) {
      if (!path.length) continue;
      const parent = index.get(key(path.slice(0,-1)));
      if (!parent) error("profile");
      if (path.at(-1) === null) {
        if (!parent.types.array) error("profile");
      } else if (total(types) > (parent.types.object || 0)) error("profile");
    }
    return {format:FORMAT, fields:sortRows([...index.values()])};
  }

  function read(text, mode = "json") {
    if (typeof text !== "string" || !["json","jsonl","profile"].includes(mode)) error("mode");
    if (text.length > MAX_BYTES || size(text) > MAX_BYTES) error("size");
    if (text.startsWith("\ufeff")) text = text.slice(1);
    const snapshot = mode === "profile", stream = mode === "jsonl";
    const rows = new Map(), path = [];
    let i = 0, values = 0, pathBytes = 0;
    // Never backtrack over a whole string. A single scalar may fill the input.
    function stringToken() {
      if (text[i] !== '"') fail();
      i++;
      while (i < text.length) {
        const code = text.charCodeAt(i);
        if (code === 34) { i++; return; }
        if (code < 32) fail();
        i++;
        if (code !== 92) continue;
        if (text[i] === "u") {
          i++;
          for (let digit=0;digit<4;digit++) {
            const n=text.charCodeAt(i);
            if (!((n>=48 && n<=57) || (n>=65 && n<=70) || (n>=97 && n<=102))) fail();
            i++;
          }
        } else {
          if (i === text.length || !'"\\/bfnrt'.includes(text[i])) fail();
          i++;
        }
      }
      fail();
    }
    const numberRE = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
    function fail(code = "syntax") {
      const before = text.slice(0,i);
      let line = 1;
      for (let j=0;j<i;j++) if (text[j]==="\n") line++;
      error(code,line,i-before.lastIndexOf("\n"));
    }
    function space() {
      while (text[i]===" " || text[i]==="\t" || text[i]==="\r" || (!stream && text[i]==="\n")) i++;
    }
    function token(re) {
      re.lastIndex = i;
      if (!re.test(text)) fail();
      i = re.lastIndex;
    }
    function emit(type) {
      if (snapshot) return;
      if (++values > MAX_VALUES) fail("values");
      const id = key(path);
      let row = rows.get(id);
      if (!row) {
        if (rows.size >= MAX_FIELDS) fail("fields");
        const bytes = size(id);
        if (bytes > MAX_PATH || (pathBytes += bytes) > PATH_BUDGET) fail("path");
        row = {path:path.slice(), types:{}};
        rows.set(id,row);
      }
      row.types[type] = (row.types[type] || 0) + 1;
    }
    function value(level) {
      if (level > MAX_DEPTH) fail("depth");
      space();
      const c = text[i];
      if (c === "{" || c === "[") {
        const record = c === "{", end = record ? "}" : "]";
        emit(record ? "object" : "array");
        i++; space();
        if (text[i] === end) { i++; return; }
        const seen = record ? new Set() : null;
        while (true) {
          let part = null;
          if (record) {
            const start = i;
            stringToken();
            if (i - start > MAX_PATH * 6 + 2) fail("path");
            part = JSON.parse(text.slice(start,i));
            if (seen.has(part)) fail("duplicate");
            seen.add(part);
            space();
            if (text[i] !== ":") fail();
            i++;
          }
          path.push(part);
          value(level+1);
          path.pop();
          space();
          if (text[i] === end) { i++; return; }
          if (text[i] !== ",") fail();
          i++; space();
        }
      }
      if (c === '"') { stringToken(); emit("string"); }
      else if (text.startsWith("true",i)) { i+=4; emit("boolean"); }
      else if (text.startsWith("false",i)) { i+=5; emit("boolean"); }
      else if (text.startsWith("null",i)) { i+=4; emit("null"); }
      else { token(numberRE); emit("number"); }
    }
    if (stream) {
      // A JSON Lines file is equivalent to an array of its nonblank lines.
      emit("array");
      path.push(null);
      while (i < text.length) {
        space();
        if (i === text.length) break;
        if (text[i] !== "\n") {
          value(1);
          space();
          if (i !== text.length && text[i] !== "\n") fail();
        }
        if (i < text.length) i++;
      }
      if (values === 1) fail("empty");
    } else {
      space();
      if (i === text.length) fail("empty");
      value(0); space();
      if (i !== text.length) fail();
    }
    if (snapshot) return normalize(JSON.parse(text));
    return normalize({format:FORMAT, fields:[...rows.values()]});
  }

  // Treat the batches as disjoint slices of one root array. The synthetic
  // array is counted once. Every other observation keeps its original weight.
  function createPool() {
    const rows = new Map([["[]", {path:[], types:{array:1}}]]);
    let values = 1, bytes = 2, count = 0, failed = false;
    function add(input) {
      if (failed || count >= MAX_BATCHES) { failed = true; error("batches"); }
      // An invalid or oversized batch must never leave a partial output available.
      failed = true;
      const profile = normalize(input);
      const root = profile.fields.find(f => !f.path.length);
      if (root.types.array !== 1) error("arrayRoot");
      for (const item of profile.fields) {
        if (!item.path.length) continue;
        const id = key(item.path);
        if (!rows.has(id)) {
          if (rows.size >= MAX_FIELDS) error("fields");
          if ((bytes += size(id)) > PATH_BUDGET) error("path");
          rows.set(id, {path:item.path, types:{}});
        }
        const row = rows.get(id);
        for (const [type,n] of Object.entries(item.types)) {
          if ((values += n) > MAX_VALUES) error("values");
          row.types[type] = (row.types[type] || 0) + n;
        }
      }
      count++;
      failed = false;
    }
    function finish() {
      if (failed || count < 2) error("batches");
      return normalize({format:FORMAT, fields:[...rows.values()]});
    }
    return {add, finish};
  }
  function pool(profiles) {
    if (!Array.isArray(profiles) || profiles.length < 2 || profiles.length > MAX_BATCHES) error("batches");
    const combined = createPool();
    for (const profile of profiles) combined.add(profile);
    return combined.finish();
  }
  function itemCount(profile) {
    const items = profile.fields.find(f => f.path.length === 1 && f.path[0] === null);
    return items ? total(items.types) : 0;
  }

  function serialize(profile) { return JSON.stringify(normalize(profile)) + "\n"; }
  function detect(name) {
    if (/\.shape\.json$/i.test(name)) return "profile";
    if (/\.(?:jsonl|ndjson)$/i.test(name)) return "jsonl";
    return "json";
  }
  return { createPool, pool, itemCount, MAX_BATCHES, MAX_BATCH_BYTES, VERSION, FORMAT, TYPES, MAX_BYTES, MAX_FIELDS, MAX_DEPTH, MAX_VALUES, MAX_PATH,
    PATH_BUDGET, detect, label, key, total, normalize, decode, read, serialize };
});
