(function(root, make) {
  if (typeof module === "object" && module.exports) module.exports = make(require("./profile.js"));
  else root.ShapeCompare = make(root.ShapeProfile);
})(this, function(P) {
  "use strict";
  const STATUS = ["review","evidence","added","changed","same"];
  const NAMES = {
    "removed":"Field absent", "new-missing":"Now sometimes absent", "new-null":"New nulls",
    "new-type":"New non-null type", "lost-type":"Type no longer observed", "lost-null":"No more nulls",
    "empty-before":"No earlier array items", "empty-after":"No later array items",
    "empty-both":"Both sets of arrays empty", "added":"New field",
    "less-present":"Lower coverage", "more-present":"Higher coverage"
  };
  const important = new Set(["removed","new-missing","new-null","new-type"]);
  const priority = item => STATUS.indexOf(item.status);

  function makeIndex(profile) {
    return new Map(P.normalize(profile).fields.map(record => [P.key(record.path), record]));
  }
  // Only direct parent objects can contribute to a field's denominator.
  // A null parent, for example, is not an object missing each of its keys.
  function observations(index, path, row) {
    const types = row?.types || {};
    const present = P.total(types);
    const eligible = !path.length ? 1 : path.at(-1) === null ? null :
      (index.get(P.key(path.slice(0,-1)))?.types.object || 0);
    return { present, eligible, missing:eligible === null ? null : eligible-present,
      nulls:types.null || 0, types };
  }
  function classify(a,b,leftItems,rightItems) {
    if (!a.present) return {status:"added", reasons:["added"]};
    if (!b.present) return {status:"review", reasons:["removed"]};
    const reasons = [];
    if (a.eligible && b.eligible) {
      const delta = b.present * a.eligible - a.present * b.eligible;
      if (!a.missing && b.missing) reasons.push("new-missing");
      else if (delta < 0) reasons.push("less-present");
      else if (delta > 0) reasons.push("more-present");
    }
    if (!a.nulls && b.nulls) reasons.push("new-null");
    if (a.nulls && !b.nulls) reasons.push("lost-null");
    const nonNull = P.TYPES.filter(t=>t!=="null");
    if (nonNull.some(t=>b.types[t] && !a.types[t])) reasons.push("new-type");
    if (nonNull.some(t=>a.types[t] && !b.types[t])) reasons.push("lost-type");
    if (a.types.array && b.types.array && (!leftItems || !rightItems)) {
      reasons.push(leftItems ? "empty-after" : rightItems ? "empty-before" : "empty-both");
    }
    const status = reasons.some(r=>important.has(r)) ? "review" :
      reasons.some(r=>r.startsWith("empty-")) ? "evidence" : reasons.length ? "changed" : "same";
    return {status,reasons};
  }

  function compare(before,after) {
    const a = makeIndex(before), b = makeIndex(after);
    const paths = new Map([...a,...b]);
    const ordered = [...paths].sort((u,v)=>u[1].path.length-v[1].path.length);
    const shown = [], owners = new Map();
    const counts = {review:0, evidence:0, added:0, changed:0, same:0, collapsed:0};
    // If an ancestor disappears, changes kind or has no items to sample, keep
    // a single explanation at the closest visible parent instead of cascades.
    for (const [key,{path}] of ordered) {
      const left=a.get(key), right=b.get(key);
      const x=observations(a,path,left), y=observations(b,path,right);
      if (path.length && (!left || !right) && (!x.eligible || !y.eligible)) {
        const parent=owners.get(P.key(path.slice(0,-1)));
        parent.collapsed++;
        owners.set(key,parent);
        counts.collapsed++;
        continue;
      }
      const itemKey = P.key([...path,null]);
      const result=classify(x,y,a.has(itemKey),b.has(itemKey));
      const row={path:P.label(path),before:x,after:y,...result,collapsed:0};
      counts[row.status]++;
      owners.set(key,row);
      shown.push(row);
    }
    shown.sort((x,y)=>x.path < y.path ? -1 : x.path > y.path ? 1 : 0);
    shown.forEach((row,i)=>{row.id = "F" + String(i+1).padStart(3,"0");});
    shown.sort((x,y)=>priority(x)-priority(y));
    return {format:"shapedelta-report/1", version:P.VERSION, masked:false, scope:"all",
      compared:shown.length, paths:paths.size, counts, rows:shown};
  }
  function select(report, scope="changes", mask=false) {
    if (!["changes","all",...STATUS].includes(scope)) throw Error("scope");
    const rows=report.rows.filter(r=>scope==="all" || (scope==="changes" ? r.status!=="same" : r.status===scope));
    return {...report, scope, masked:!!mask || report.masked,
      rows:mask ? rows.map(r=>({...r,path:null})) : rows};
  }

  const types = side => Object.entries(side.types).map(([k,v])=>k+" "+v).join(", ") || "—";
  const coverage = side => side.eligible === null ? side.present + " items" : side.present + "/" + side.eligible;
  const reason = row => row.reasons.map(k=>NAMES[k]).join(", ") || "No structural change";
  const summary = r => r.counts.review+" review · "+r.counts.evidence+" insufficient evidence · "+
    r.counts.added+" added · "+r.counts.changed+" changed · "+r.counts.same+" stable";
  const note = "Observed samples only. Coverage counts direct parent objects. A present null is not missing.";
  function markdown(report) {
    const escape = s=>s.replace(/[\\|&`<>*_~[\]@!#()]/g,c=>"&#"+c.charCodeAt(0)+";");
    const lines=["## JSON shape comparison","",summary(report),"",
      "Included " + report.rows.length + " of " + report.compared + " rows · " + report.counts.collapsed +
      " nested paths collapsed" + (report.masked ? " · paths hidden" : ""), "",
      "| Field | Status | Before | After | Observation |","| --- | --- | --- | --- | --- |"];
    const side=x=>coverage(x)+" ("+types(x)+")";
    for (const row of report.rows) lines.push("| <code>"+escape(row.path ?? row.id)+"</code> | "+row.status+
      " | "+side(row.before)+" | "+side(row.after)+" | "+reason(row)+(row.collapsed ? " · nested "+row.collapsed : "")+" |");
    lines.push("",note);
    return lines.join("\n")+"\n";
  }
  function csv(report) {
    const columns=["id","path","status","reasons","collapsed"];
    for (const key of ["before","after"]) {
      columns.push(...["present","eligible","missing",...P.TYPES].map(name=>key+"_"+name));
    }
    const quote=value=>{
      const s=String(value ?? "");
      return '"' + (/^\s*[=+\-@＝＋－＠]/u.test(s) ? "'" : "") + s.replaceAll('"','""') + '"';
    };
    const side=d=>[d.present,d.eligible,d.missing,...P.TYPES.map(t=>d.types[t] || 0)];
    return [columns.join(","),...report.rows.map(row=>[row.id,row.path,row.status,row.reasons.join(" "),
      row.collapsed,...side(row.before),...side(row.after)].map(quote).join(","))].join("\r\n")+"\r\n";
  }
  // A self-contained report card for pull requests. Every coordinate, color
  // and attribute comes from a constant or a count. Input only enters text.
  function svg(report) {
    const displayed=report.rows.slice(0,8), c=report.counts;
    const height=238+Math.max(1,displayed.length)*59;
    const tones={review:"#b33d24",evidence:"#97600c",added:"#067659",changed:"#534acc",same:"#465e79"};
    const escape = s=>String(s).replace(/[\u0000-\u001f\u007f-\u009f\ufffe\uffff]/g,"�")
      .replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
    function fit(text,units) {
      let used=0, result="";
      for (const ch of text) {
        used+=ch.codePointAt(0)>127?2:1;
        if (used>units) return result+"…";
        result+=ch;
      }
      return result;
    }
    const lines=['<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="'+height+
      '" viewBox="0 0 1080 '+height+'" role="img" aria-labelledby="title desc">',
      '<title id="title">ShapeDelta · JSON field comparison</title>',
      '<desc id="desc">'+escape(summary(report))+". Showing "+displayed.length+" of "+report.rows.length+' selected rows.</desc>'];
    const rect=(x,y,w,h,fill,r=0)=>lines.push('<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+
      '" rx="'+r+'" fill="'+fill+'"/>');
    const text=(x,y,value,scale=16,color="#1a2842",weight=500,mono=false)=>
      lines.push('<text x="'+x+'" y="'+y+'" font-size="'+scale+'" font-family="'+
        (mono?"Consolas, Liberation Mono, monospace":"system-ui, Segoe UI, sans-serif")+
        '" font-weight="'+weight+'" fill="'+color+'">'+escape(value)+'</text>');
    rect(0,0,1080,height,"#edf1f8",18);
    rect(1,1,1078,height-2,"#ffffff",17);
    rect(26,22,42,42,"#3441bf",11);
    lines.push('<path d="M37 53h20L47 33Z" fill="none" stroke="white" stroke-width="3" stroke-linejoin="round"/>',
      '<circle cx="54" cy="45" r="4" fill="#ffcc65"/>');
    text(82,52,"ShapeDelta",26,"#172943",750);
    text(267,51,"JSON field comparison",20,"#4a5a76",520);
    text(864,49,report.masked ? "PATHS HIDDEN" : "OBSERVED SAMPLES",14,"#495c7d",640);
    let x=27;
    for(const [key,label,width] of [["review","for review",157],["evidence","inconclusive",218],["added","added",141],
      ["changed","changed",220],["same","stable",145]]) {
      text(x,111,c[key]+" "+label,18,tones[key],645);
      x+=width;
    }
    rect(22,136,1036,40,"#f0f3fa",7);
    for (const [left,label] of [[50,"FIELD"],[430,"OBSERVATION"],[746,"BEFORE"],[906,"AFTER"]])
      text(left,161,label,13,"#4e607b",680);
    displayed.forEach((row,i)=>{
      const y=177+i*59;
      if (i) rect(26,y,1026,1,"#e5eaf1");
      rect(32,y+22,6,16,tones[row.status],3);
      text(50,y+35,fit(row.path??row.id,35),16,"#1c3046",580,true);
      const obs=row.reasons.length ? NAMES[row.reasons[0]] : "Stable";
      text(430,y+35,obs+(row.reasons.length>1?" +"+(row.reasons.length-1):""),16,tones[row.status],600);
      for (const [side,pos,color] of [[row.before,746,"#8095b3"],[row.after,906,"#4454d1"]]) {
        text(pos,y+29,coverage(side),15,"#30445f",620,true);
        if (side.eligible!==null) {
          rect(pos,y+39,109,5,"#e4e9f2",2.5);
          if (side.present) rect(pos,y+39,Math.max(1,Math.round(109*side.present/side.eligible)),5,color,2.5);
        }
      }
    });
    if (!displayed.length) text(48,215,"No matching fields",17);
    rect(25,height-56,1030,1,"#dce3ed");
    text(27,height-22,"Showing "+displayed.length+" of "+report.rows.length+" selected rows   ·   "+
      c.collapsed+" nested paths grouped   ·   A field with a null value counts as present.",14,"#51647f");
    return lines.join("\n")+"\n</svg>\n";
  }

  function render(report,format="summary") {
    if (format==="svg") return svg(report);
    if (format==="json") return JSON.stringify(report,null,2)+"\n";
    if (format==="markdown") return markdown(report);
    if (format==="csv") return csv(report);
    if (format!=="summary") throw Error("format");
    const out=[summary(report), report.rows.length+" rows shown · "+report.counts.collapsed+" nested paths collapsed"];
    for (const r of report.rows) out.push(r.status.toUpperCase()+"\t"+(r.path ?? r.id)+"\t"+
      coverage(r.before)+" → "+coverage(r.after)+"\t"+reason(r));
    return out.join("\n")+"\n";
  }
  // Missing keys have no observed type. Use present values on each side and
  // decide thresholds by integer products before rounding display percentages.
  function mix(report, threshold, minimum=1, mask=false) {
    if (report.scope!=="all") throw Error("mixOptions");
    if (!Number.isSafeInteger(threshold) || threshold<1 || threshold>100 ||
        !Number.isSafeInteger(minimum) || minimum<1 || minimum>200000) throw Error("mixOptions");
    const masked=Boolean(mask||report.masked), rows=[];
    let compared=0, insufficient=0, oneSided=0;
    for (const row of report.rows) {
      const a=row.before.present, b=row.after.present;
      if (!a || !b) { oneSided++; continue; }
      if (a<minimum || b<minimum) { insufficient++; continue; }
      compared++;
      const changes=[];
      for (const type of P.TYPES) {
        const x=row.before.types[type] || 0, y=row.after.types[type] || 0;
        const numerator=100*(y*a-x*b), denominator=a*b;
        if (Math.abs(numerator)>=threshold*denominator) {
          changes.push({type, before:x, after:y, deltaPP:Number((numerator/denominator).toFixed(4))});
        }
      }
      if (changes.length) rows.push({id:row.id,path:masked?null:row.path,before:a,after:b,changes});
    }
    rows.sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
    return {format:"shapedelta-mix/1",version:P.VERSION,thresholdPP:threshold,minimum,
      masked,compared,insufficient,oneSided,collapsed:report.counts.collapsed,
      flagged:rows.length,rows};
  }
  function renderMix(result, format="summary") {
    if (format==="json") return JSON.stringify(result,null,2)+"\n";
    if (format==="csv") {
      const q=s=>'"'+String(s??"").replaceAll('"','""')+'"';
      const lines=["id,path,type,before_count,before_present,after_count,after_present,delta_pp,threshold_pp,min_present"];
      for (const r of result.rows) for (const c of r.changes)
        lines.push([r.id,r.path,c.type,c.before,r.before,c.after,r.after,c.deltaPP,result.thresholdPP,result.minimum].map(q).join(","));
      return lines.join("\r\n")+"\r\n";
    }
    if (format!=="summary") throw Error("mixOptions");
    const lines=[result.flagged+" flagged fields / "+result.compared+" compared · at least "+result.thresholdPP+
      " pp · minimum "+result.minimum+" present per side",
      "Excluded: "+result.insufficient+" too small · "+result.oneSided+" one-sided · "+result.collapsed+" collapsed"];
    for (const r of result.rows) for (const c of r.changes) {
      lines.push([r.path??r.id, c.type, c.before+"/"+r.before+" -> "+c.after+"/"+r.after,
        (c.deltaPP>0?"+":"")+c.deltaPP+" pp"].join("\t"));
    }
    return lines.join("\n")+"\n";
  }
  return {mix,renderMix,STATUS,NAMES,compare,select,render,summary,coverage,types};
});
