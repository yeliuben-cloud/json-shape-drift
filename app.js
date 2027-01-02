(() => {
  "use strict";
  const P = window.ShapeProfile, C = window.ShapeCompare, S = window.ShapeSample, words = window.ShapeWords;
  const $ = id => document.getElementById(id);
  const sides = ["before","after"], slots = {before:null,after:null};
  const revision = {before:0,after:0}, busy = {before:false,after:false};
  const groups = ["changes","all",...C.STATUS], PAGE = 10;
  let zh = /^zh/i.test(navigator.language), sample = false, report = null, scope = "changes";
  let page = 0, selected = null, mask = false;
  const t = key => words[key][zh ? 1 : 0];
  const num = n => n.toLocaleString(zh ? "zh-CN" : "en");
  function el(tag,cls,text) {
    const e=document.createElement(tag);
    if (cls) e.className=cls;
    if (text!==undefined) e.textContent=text;
    return e;
  }
  function button(text,action,cls="") {
    const b=el("button",cls,text);
    b.type="button"; b.onclick=action;
    return b;
  }
  function name(node,text) {
    node.title=text;
    node.setAttribute("aria-label",text);
  }
  function icon(id) {
    const url="http://www.w3.org/2000/svg";
    const svg=document.createElementNS(url,"svg"), use=document.createElementNS(url,"use");
    svg.setAttribute("class","icon");
    svg.setAttribute("aria-hidden","true");
    use.setAttribute("href","#"+id+"Icon");
    svg.append(use);
    return svg;
  }
  let previousError = null;
  function notice(text="") {
    if (!text) previousError=null;
    $("notice").hidden=!text;
    $("notice").textContent=text;
  }
  function diagnostic(e) {
    const key = e.message==="path" ? "longPath" : Object.hasOwn(words,e.message) ? e.message : "read";
    const prefix=e.batch ? t("batch")+" "+num(e.batch)+" · " : "";
    return prefix+t(key)+(e.line ? " "+t("location")+" "+e.line+" / "+e.column : "");
  }
  function dialog(title,...items) {
    $("dialogTitle").textContent=title;
    $("dialogBody").replaceChildren(...items);
    $("dialog").showModal();
  }
  function save(text,filename,mime) {
    const a=el("a");
    const url=URL.createObjectURL(new Blob([text],{type:mime+";charset=utf-8"}));
    a.download=filename; a.href=url; document.body.append(a); a.click(); a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),30000);
  }
  function select(items,value,label) {
    const list=el("select");
    name(list,label);
    for (const k of items) list.append(new Option(t(k==="profile" ? "profileName" : k),k));
    list.value=value;
    return list;
  }
  function snapshot(side) {
    const src=slots[side];
    if (!src) return;
    dialog(t("shape")+" · "+t(side),el("p","",t("snapshotInfo")),
      button(t("save")+" "+side+".shape.json",()=>{
        save(P.serialize(src.profile),side+".shape.json","application/json");
        $("dialog").close();
      },"primary"));
  }
  function paste(side) {
    const text=el("textarea"), mode=select(["json","jsonl","profile"],"json",t("mode"));
    name(text,t("contents"));
    text.spellcheck=false;
    text.autocomplete="off";
    text.placeholder='[{"id": 1}, {"id": null}]';
    const warning=el("p","warning");
    warning.hidden=true;
    warning.setAttribute("role","alert");
    dialog(t("paste")+" · "+t(side),mode,text,warning,button(t("confirm"),()=>{
      try {
        const profile=P.read(text.value,mode.value);
        begin(side);
        slots[side]={profile,mode:mode.value};
        text.value="";
        $("dialog").close();
        update();
      } catch(e) { warning.textContent=diagnostic(e); warning.hidden=false; }
    },"primary"));
    text.focus();
  }
  function changeSource(side,id,fn) {
    const b=button(t(id),fn,id==="shape" ? "flat snapshot" : "flat");
    name(b,t(side)+" · "+t(id));
    b.prepend(icon(id==="upload" ? "open" : id==="paste" ? "copy" : "shape"));
    if (id==="shape") b.disabled=!slots[side];
    return b;
  }
  function drawSource(side) {
    const src=slots[side], panel=$(side), left=side==="before";
    const heading=el("h2","label",t(side));
    heading.id=side+"-label";
    const file=el("input"); file.type="file"; file.hidden=true; file.multiple=true;
    file.onchange=()=>{if(file.files.length) load(side,[...file.files]);};
    const controls=el("div","source-tools");
    controls.append(changeSource(side,"upload",()=>file.click()),changeSource(side,"paste",()=>paste(side)),
      changeSource(side,"shape",()=>snapshot(side)));
    const meta=el("div","slot-data");
    const lead=el("div","slot-name");
    lead.append(heading);
    if (sample) lead.append(el("span","example",t("demoTag")));
    const title=busy[side] ? t("reading") : !src ? t("noInput") :
      src.batches ? num(src.batches)+" "+t("batchCount")+" · "+num(P.itemCount(src.profile))+" "+t("batchItems") :
      src.name || t("pasted");
    const line=el("div","slot-line");
    const filename=el("b","file",title);
    filename.dir="auto";
    filename.title=title;
    line.append(filename);
    if (src) line.append(el("span","mode",t(src.mode==="profile" ? "profileName" : src.mode)+" · "+
      num(src.profile.fields.length)+" "+t("pathCount")));
    meta.append(lead,line);
    const badge=el("div","badge",left?"A":"B");
    badge.setAttribute("aria-hidden","true");
    panel.replaceChildren(badge,meta,controls,file);
    panel.setAttribute("aria-busy",String(busy[side]));
  }

  function begin(side) {
    if (sample) {
      sample=false;
      for (const k of sides) { slots[k]=null; revision[k]++; busy[k]=false; }
    }
    slots[side]=null;
    busy[side]=false;
    notice();
    return ++revision[side];
  }
  async function load(side,files) {
    const request=begin(side);
    busy[side]=true;
    update();
    let current=0;
    try {
      if (!files.length || files.length>P.MAX_BATCHES) throw Error("batches");
      if (files.reduce((sum,f)=>sum+f.size,0)>P.MAX_BATCH_BYTES) throw Error("poolSize");
      const pool=files.length>1 ? P.createPool() : null;
      for (const [i,file] of files.entries()) {
        current=pool ? i+1 : 0;
        if (file.size>P.MAX_BYTES) throw Error("size");
        const bytes=await file.arrayBuffer();
        if (request!==revision[side]) return;
        const mode=P.detect(file.name);
        const profile=P.read(P.decode(bytes),mode);
        if (pool) pool.add(profile);
        else slots[side]={profile,name:file.name,mode};
      }
      if (pool) slots[side]={profile:pool.finish(),mode:"pooled",batches:files.length};
    } catch(e) {
      if (request===revision[side]) {
        if (current) e=Object.assign(Error(e.message),{batch:current,line:e.line,column:e.column});
        previousError={side,error:e};
        notice(t(side)+" · "+diagnostic(e));
      }
    } finally {
      if (request===revision[side]) {busy[side]=false;update();}
    }
  }
  function reset(demo=false) {
    sample=demo;
    for (const side of sides) {
      revision[side]++; busy[side]=false;
      slots[side]=demo ? {profile:P.read(JSON.stringify(S[side])),mode:"json",name:side+".json"} : null;
    }
    $("dialog").close();
    $("dialogBody").replaceChildren();
    notice(); update();
  }
  function update() {
    report=slots.before && slots.after ? C.compare(slots.before.profile,slots.after.profile) : null;
    scope=report && report.compared===report.counts.same ? "all" : "changes";
    page=0; selected=null; $("query").value="";
    refresh();
  }
  function refresh() {
    for (const side of sides) drawSource(side);
    $("mix").disabled=$("swap").disabled=$("export").disabled=!report;
    $("analysis").hidden=!report; $("start").hidden=!!report;
    $("startTitle").textContent=t(slots.before ? "addAfter" : slots.after ? "addBefore" : "waiting");
    if (!report) {
      for (const id of ["entries","categories","detail","position","method","reportTitle"]) $(id).replaceChildren();
      return;
    }
    drawFilters(); drawList();
    const n=num(report.counts.collapsed);
    $("method").textContent=zh ? "按直接父对象统计。null 算存在。已合并 "+n+" 个下级路径，避免同一分支重复提示。" :
      "Coverage counts direct parent objects. A null is present. Nested paths grouped under a parent finding · "+n+".";
  }
  function count(group) {
    if (group==="changes") return report.compared-report.counts.same;
    if (group==="all") return report.compared;
    return report.counts[group];
  }
  function apply(group) {
    scope=group; page=0; selected=null;
    drawFilters(); drawList();
  }
  function drawFilters() {
    const list=$("categories"); list.replaceChildren();
    for (const k of ["changes",...C.STATUS,"all"]) {
      const tab=button("",()=>{
        apply(k);
        list.querySelector('[aria-pressed="true"]').focus({preventScroll:true});
      },"category "+k);
      tab.setAttribute("aria-pressed",String(k===scope));
      tab.append(el("span","",t(k)),el("strong","",num(count(k))));
      list.append(tab);
    }
  }
  function observation(row) {
    return row.reasons.map(k=>t(k==="added" ? "newField" : k)).join(" · ") || t("same");
  }
  function fraction(side) {
    return side.eligible===null ? num(side.present)+" "+t("items") : num(side.present)+"/"+num(side.eligible);
  }
  function meter(value,max) {
    const bar=el("progress");
    bar.setAttribute("aria-hidden","true");
    bar.max=max||1; bar.value=value;
    return bar;
  }
  function stat(side,key) {
    const part=el("div","stat "+key);
    part.append(el("b","",fraction(side)));
    if (side.eligible!==null) part.append(meter(side.present,side.eligible));
    return part;
  }
  function drawList() {
    const q=$("query").value.trim().toLowerCase();
    const rows=report.rows.filter(r=>(scope==="all" || (scope==="changes" ? r.status!=="same" : r.status===scope)) &&
      (!q || r.path.toLowerCase().includes(q) || r.id.toLowerCase().includes(q)));
    const pages=Math.ceil(rows.length/PAGE);
    page=Math.max(0,Math.min(pages-1,page));
    const start=page*PAGE, shown=rows.slice(start,start+PAGE);
    if (!shown.includes(selected)) selected=shown[0] || null;
    $("reportTitle").textContent=t(scope)+" · "+num(rows.length);
    $("position").textContent=rows.length ? num(start+1)+"–"+num(start+shown.length)+" / "+num(rows.length) : "0";
    $("prev").disabled=!page; $("next").disabled=page+1>=pages;
    const list=$("entries"); list.replaceChildren();
    for (const row of shown) {
      const entry=button("",()=>{
        selected=row;
        for (const other of list.children) other.setAttribute("aria-pressed",String(entry===other));
        inspect();
        if (window.matchMedia("(max-width: 900px)").matches) $("detail").focus();
      },"row entry "+row.status);
      entry.setAttribute("aria-pressed",String(selected===row));
      entry.setAttribute("aria-controls","detail");
      const left=el("div","entry-label");
      const field=el("code","",row.path);
      field.dir="ltr";
      left.append(field,el("span","reason",observation(row)));
      entry.append(left,stat(row.before,"before"),stat(row.after,"after"),icon("down"));
      list.append(entry);
    }
    if (!rows.length) list.append(button(t("clearSearch"),()=>{
      $("query").value="";apply("all"); $("query").focus();
    },"reset-search"));
    inspect();
  }
  function inspect() {
    const box=$("detail"), r=selected;
    box.replaceChildren();
    const title=el("h2","focus-path",r?.path || t("noHits"));
    title.id="detailTitle"; title.dir=r ? "ltr" : "auto";
    if (!r) {box.append(title,el("p","",t("tryFilter")));return;}
    const head=el("div","detail-meta");
    head.append(el("span","flag "+r.status,t(r.status)),el("code","id",r.id));
    box.append(head,title,el("p","focus-reason",observation(r)));
    const children=r.before.eligible===null;
    box.append(el("h3","",t(children?"itemCount":"coverage")));
    const duo=el("div","duo");
    for (const k of sides) {
      const s=r[k], card=el("div","measure "+k);
      card.append(el("span","",t(k)),el("strong","",fraction(s)));
      if (!children) card.append(meter(s.present,s.eligible));
      const extra=(children ? "" : t("missing")+" "+num(s.missing)+" · ")+t("nulls")+" "+num(s.nulls);
      card.append(el("small","",extra)); duo.append(card);
    }
    box.append(duo,el("h3","",t("types")));
    const table=el("table","types");
    const tr=el("tr");
    tr.append(el("th","",t("type")),el("th","",t("before")),el("th","",t("after")));
    table.append(tr);
    for (const type of P.TYPES) {
      if (!r.before.types[type] && !r.after.types[type]) continue;
      const line=el("tr");
      const key=el("th","",t(type));key.scope="row";
      line.append(key);
      for (const k of sides) line.append(el("td",!r.before.types[type] && k==="after" ? "new-type" : "",
        num(r[k].types[type]||0)));
      table.append(line);
    }
    box.append(table);
    const advice=el("div","advice");
    const checks={"new-missing":"missing","new-type":"type","new-null":"null",removed:"removed",
      added:"added","empty-before":"sample","empty-after":"sample","empty-both":"sample"};
    const messages=r.reasons.filter(reason=>checks[reason]).map(reason=>checks[reason]);
    if (!messages.length) messages.push(r.status==="same" ? "unchanged" : "changed");
    advice.append(el("b","",t("note")));
    for (const key of messages) advice.append(el("p","",t("check_"+key)));
    if (r.collapsed) advice.append(el("p","nested",zh ? "此处已合并 "+num(r.collapsed)+" 个下级路径。" :
      "Nested paths grouped here · "+num(r.collapsed)));
    box.append(advice,button(t("back"),()=>{
      const current=$("entries").querySelector('[aria-pressed="true"]');
      if (current) {
        current.focus({preventScroll:true});
        current.scrollIntoView({block:"center"});
      }
    },"return-list"));
  }
  function mixDialog() {
    if (!report) return;
    const current=report;
    const inputs=el("div","mix-fields");
    function field(key,value,max) {
      const slot=el("label","",t(key)), input=el("input");
      input.type="number"; input.min=1; input.max=max; input.step=1; input.value=value;
      slot.append(input); inputs.append(slot);
      return input;
    }
    const threshold=field("mixThreshold",25,100), min=field("mixMinimum",1,200000);
    const hide=el("input"); hide.type="checkbox"; hide.checked=mask;
    const label=el("label","toggle"); label.append(hide,el("span","",t("mask")));
    const summary=el("strong"), excluded=el("p","muted"), list=el("div","mix-list");
    summary.setAttribute("role","status");
    const actions=el("div","actions");
    const more=button(t("mixMore"),append);
    let result, shown;
    const download=format=>{
      if (!result || current!==report) return;
      const csv=format==="csv";
      save((csv?"\uFEFF":"")+C.renderMix(result,format),"shapedelta-mix"+(hide.checked?"-masked":"")+"."+format,
        csv?"text/csv":"application/json");
    };
    const csv=button("CSV",()=>download("csv"));
    const json=button("JSON",()=>download("json"),"primary");
    actions.append(csv,json);
    function append() {
      for (const row of result.rows.slice(shown,shown+40)) {
        const box=el("div","mix-row");
        box.append(el("code","",row.path??row.id));
        for (const c of row.changes) {
          const delta=(c.deltaPP>0?"+":"")+c.deltaPP+(zh?" 个百分点":" pp");
          box.append(el("div","",t(c.type)+" · "+c.before+"/"+row.before+" → "+c.after+"/"+row.after+" · "+delta));
        }
        list.append(box);
      }
      shown+=40;
      more.hidden=shown>=result.flagged;
      if (!more.hidden) list.append(more);
    }
    function refreshMix() {
      shown=0; result=null; more.hidden=true; list.replaceChildren();
      csv.disabled=json.disabled=true; excluded.textContent="";
      if (![threshold,min].every(n=>/^[1-9]\d{0,5}$/.test(n.value) && n.validity.valid)) {
        summary.textContent=t("mixInvalid");
        return;
      }
      result=C.mix(current,Number(threshold.value),Number(min.value),hide.checked);
      const r=result;
      summary.textContent=r.compared ? t("mixFlagged")+" "+num(r.flagged)+" / "+num(r.compared) : t("mixNone");
      excluded.textContent=t("mixSmall")+" "+num(r.insufficient)+" · "+t("mixOne")+" "+num(r.oneSided)+
        " · "+t("mixFolded")+" "+num(r.collapsed);
      csv.disabled=!r.flagged; json.disabled=false;
      append();
    }
    threshold.oninput=min.oninput=hide.onchange=refreshMix;
    refreshMix();
    dialog(t("mix"),el("p","",t("mixHelp")),inputs,label,summary,excluded,list,actions);
  }

  function exportReport() {
    if (!report) return;
    const choice=select(groups,scope,t("scope"));
    const subset=el("label","subset",t("scope")); subset.append(choice);
    const toggle=el("input");toggle.type="checkbox";toggle.checked=mask;
    const control=el("label","toggle");control.append(toggle,el("span","",t("mask")));
    const countLabel=el("strong"), description=el("p","muted");
    countLabel.setAttribute("aria-live","polite");
    const refreshScope=()=>{
      mask=toggle.checked;
      countLabel.textContent=t(choice.value)+" · "+num(count(choice.value))+" / "+num(report.compared);
      description.textContent=mask?t("masked"):"";
      description.hidden=!mask;
    };
    choice.onchange=toggle.onchange=refreshScope;
    refreshScope();
    const actions=el("div","actions");
    for (const [label,format,ext,mime] of [["JSON","json","json","application/json"],
      ["CSV","csv","csv","text/csv"],["Markdown","markdown","md","text/markdown"],["SVG","svg","svg","image/svg+xml"]]) {
      actions.append(button(label,()=>{
        const data=C.render(C.select(report,choice.value,mask),format);
        save((ext==="csv"?"\uFEFF":"")+data,"shapedelta-"+choice.value+(mask?"-masked":"")+"."+ext,mime);
      },ext==="json"?"primary":""));
    }
    dialog(t("export"),subset,countLabel,el("p","",t("exportInfo")),control,description,actions);
  }
  function translate() {
    document.documentElement.lang=zh?"zh-CN":"en";
    document.title="ShapeDelta · "+t("title");
    if (previousError) notice(t(previousError.side)+" · "+diagnostic(previousError.error));
    for (const node of document.querySelectorAll("[data-i]")) node.textContent=t(node.dataset.i);
    $("lang").textContent=zh?"English":"简体中文";
    $("version").textContent="ShapeDelta v"+P.VERSION;
    $("query").placeholder=t("search");name($("query"),t("search"));
    name($("swap"),t("swap"));
    refresh();
  }
  for (const side of sides) {
    const box=$(side);
    box.ondragover=e=>{e.preventDefault();box.classList.add("drop");};
    box.ondragleave=()=>box.classList.remove("drop");
    box.ondrop=e=>{
      e.preventDefault();box.classList.remove("drop");
      if (!e.dataTransfer.files.length || $("dialog").open) return;
      load(side,[...e.dataTransfer.files]);
    };
  }
  for (const type of ["dragover","drop"]) window.addEventListener(type,e=>e.preventDefault());
  $("guide").onclick=()=>dialog(t("guide"),el("h3","",t("gettingStarted")),el("p","",t("how")),
    el("h3","",t("readTitle")),el("p","",t("howRead")),
    el("h3","",t("safety")),el("p","",t("snapshotInfo")),el("p","muted",t("limits")));
  $("demo").onclick=()=>reset(true);
  $("clear").onclick=()=>reset(false);
  $("swap").onclick=()=>{
    [slots.before,slots.after]=[slots.after,slots.before];
    notice();update();
  };
  $("mix").onclick=mixDialog;
  $("export").onclick=exportReport;
  $("lang").onclick=()=>{zh=!zh;translate();};
  $("query").oninput=()=>{page=0;selected=null;drawList();};
  $("prev").onclick=()=>{page--;drawList();$("reportTitle").scrollIntoView({block:"nearest"});};
  $("next").onclick=()=>{page++;drawList();$("reportTitle").scrollIntoView({block:"nearest"});};
  $("close").onclick=()=>$("dialog").close();
  $("dialog").onclose=()=>{ if (!$("dialog").open) $("dialogBody").replaceChildren(); };
  translate();
  reset(true);
})();
