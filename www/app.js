"use strict";
(function(){
const SAMPLE = `تاريخ29/11/2026

الأحداث الجنائية

العشارة-الفيحاء: قام شخص مجهول بالدخول على مدرسة العشارة الريفية، وقام بالعبث بمحتوياتها من تقطيع للأسلاك الكهربائية والعبث بأقفال الأبواب بقصد السرقة/9:20ص

درنج-المناصرة: أقدم مجهولين على سرقة ثلاثة عشر رأساً من الأغنام وتعود ملكيتها للمدعو عبد القادر فياض الجعدان/4:00ص

القورية- حي الجزيرة الشرقية: قام المدعو أحمد الناصر الحمود بإطلاق النار بإتجاه منزل إبن عمه المدعو ثامر الحامد ، وذلك بسبب وجود خلاف عائلي فيما بينهم/2:15م

سويدان جزيرة- حي الهلال: إطلاق نار في حي الهلال وتبين بعد المتابعة إنه في منزل المدعو عمر حسن الأحمد من أجل تجريب سلاح، وهو عسكري يتبع لوزارة الدفاع/11:00م

الأحداث السياسية

ذيبان-اللطوه: قام عمال بلدية ناحية ذيبان ورئيس البلدية بتصوير بيان يناشدون فيه الحكومة بصرف رواتبهم الماضية/11:30ص

الاعمال

ذيبان- حي اللطوه: قام شخص بتسليم نفسه لقسم شرطة ذيبان وذالك بسبب تزوريه للبطاقة الشخصية/10:00ص

العشارة- قام قسم شرطة العشارة بإعتقال شخصين بسبب مشاجرة في مابينهم/3:20م

جمه: قام قسم شرطة ذيبان بإعتقال شخص بسبب وجود بحقه تهمة وهي سب وشتم وقطع الطريق/6:00م`;
const DEF = {h1:"قيادة الأمن الداخلي- منطقة الميادين", h2:"قسم المعلومات", ttl:"الإحاطة اليومية بأهم الأحداث والأعمال المسجلة بمنطقة الميادين"};
const MONTHS = ["يناير","فبراير","مارس","أبريل","مايو","يونيو","يوليو","أغسطس","سبتمبر","أكتوبر","نوفمبر","ديسمبر"];
const FONT = 'Arial, "Noto Naskh Arabic", Tahoma, sans-serif';

const $ = id => document.getElementById(id);
const txt=$("txt"), dt=$("dt"), adj=$("adj"), fs=$("fs"), pagesEl=$("pages"), msg=$("msg");
const store = {get(k){try{return localStorage.getItem(k)}catch(e){return null}}, set(k,v){try{localStorage.setItem(k,v)}catch(e){}}};

// ---------- init fields
txt.value = store.get("brief_txt") ?? SAMPLE;
for (const k of ["h1","h2","ttl"]) $(k).value = store.get("brief_"+k) ?? DEF[k];
adj.value = store.get("brief_adj") ?? "0";
fs.value = store.get("brief_fs") ?? "14";
const today = new Date();
dt.value = iso(today);

function iso(d){return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0")}
const toArDigits = s => String(s).replace(/\d/g, d => "٠١٢٣٤٥٦٧٨٩"[d]);
const toLatin = s => s.replace(/[٠-٩]/g, d => "٠١٢٣٤٥٦٧٨٩".indexOf(d)).replace(/[۰-۹]/g, d => "۰۱۲۳۴۵۶۷۸۹".indexOf(d));

function hijri(d){
  const x = new Date(d.getTime() + Number(adj.value)*864e5);
  try{
    const p = new Intl.DateTimeFormat("ar-SA-u-ca-islamic-umalqura-nu-arab",{day:"numeric",month:"long",year:"numeric"}).formatToParts(x);
    const g = t => (p.find(q=>q.type===t)||{}).value||"";
    return `${g("day")} ${g("month")} ${g("year")}`;
  }catch(e){return ""}
}
const greg = d => `${toArDigits(d.getDate())} ${MONTHS[d.getMonth()]} ${toArDigits(d.getFullYear())}`;

// ---------- parse text
const TIME = /\d{1,2}\s*:\s*\d{2}/;
const DATE_LINE = /^\s*(?:ال)?تاريخ\s*:?\s*(\d{1,2})\s*[\/\-.]\s*(\d{1,2})\s*[\/\-.]\s*(\d{4})\s*$/;
function parse(raw){
  const blocks=[]; let date=null;
  for (let line of raw.split(/\r?\n/)){
    line=line.trim(); if(!line) continue;
    const m = toLatin(line).match(DATE_LINE);
    if (m){ date = new Date(+m[3], +m[2]-1, +m[1], 12); continue; }
    if (line.startsWith("#")) { blocks.push({h:true,t:line.replace(/^#+\s*/,"")}); continue; }
    const head = !TIME.test(toLatin(line)) && line.length <= 40 && !/[:：]/.test(line);
    blocks.push({h:head,t:line});
  }
  return {blocks,date};
}

// ---------- canvas rendering (A4 @150dpi)
const W=1240, H=1754, R=1140, L=100, TOP=410, BOTTOM=1625;
let logoImg=null;
const logoReady = new Promise(res=>{const i=new Image();i.onload=()=>{logoImg=i;res()};i.onerror=res;i.src="icons/logo.jpg";});

function wrap(ctx, text, maxW){
  const words=text.split(/\s+/).filter(Boolean), lines=[]; let cur=[];
  for (const w of words){
    const test=[...cur,w].join(" ");
    if (cur.length && ctx.measureText(test).width>maxW){ lines.push(cur); cur=[w]; } else cur.push(w);
  }
  if (cur.length) lines.push(cur);
  return lines;
}
function drawLine(ctx, words, y, justify){
  ctx.textAlign="right"; ctx.direction="rtl";
  if (!justify || words.length<2){ ctx.fillText(words.join(" "), R, y); return; }
  const ws=words.map(w=>ctx.measureText(w).width), total=ws.reduce((a,b)=>a+b,0);
  const gap=(R-L-total)/(words.length-1);
  let x=R; words.forEach((w,i)=>{ ctx.fillText(w,x,y); x-=ws[i]+gap; });
}

function layout(blocks, px){
  // returns array of pages, each an array of draw ops {words,y,bold,just}
  const c=document.createElement("canvas").getContext("2d");
  const lh=Math.round(px*1.72), pages=[[]]; let y=TOP;
  blocks.forEach((b,bi)=>{
    c.font=`${b.h?"bold ":""}${px}px ${FONT}`;
    const lines=wrap(c,b.t,R-L);
    if (b.h && bi>0) y+=Math.round(px*.45);
    // keep a heading with at least its first body line
    const need = b.h ? lh*2 : lh;
    if (y+need-lh*0.3 > BOTTOM && pages[pages.length-1].length){ pages.push([]); y=TOP; }
    lines.forEach((ln,i)=>{
      if (y > BOTTOM){ pages.push([]); y=TOP; }
      pages[pages.length-1].push({words:ln,y,bold:b.h,just:!b.h && i<lines.length-1});
      y+=lh;
    });
    y += b.h ? Math.round(px*.1) : Math.round(px*.62);
  });
  return pages;
}

function drawPage(ops, n, total, px, d){
  const cv=document.createElement("canvas"); cv.width=W; cv.height=H;
  const ctx=cv.getContext("2d");
  ctx.fillStyle="#fff"; ctx.fillRect(0,0,W,H);
  // page frame (double)
  ctx.strokeStyle="#4a4a4a"; ctx.lineWidth=2.6; ctx.strokeRect(50,52,W-100,H-104);
  ctx.lineWidth=1.2; ctx.strokeRect(57,59,W-114,H-118);
  // corner marks
  ctx.strokeStyle="#9a9a9a"; ctx.lineWidth=1.4;
  [[L-12,92,1,1],[R+12,92,-1,1],[L-12,H-92,1,-1],[R+12,H-92,-1,-1]].forEach(([x,y,sx,sy])=>{
    ctx.beginPath(); ctx.moveTo(x-28*sx,y); ctx.lineTo(x,y); ctx.lineTo(x,y-28*sy); ctx.stroke();
  });
  ctx.fillStyle="#000"; ctx.direction="rtl";
  // header
  const hp=Math.round(px*.9), HW=405;
  ctx.font=`bold ${hp}px ${FONT}`; ctx.textAlign="right";
  ctx.fillText($("h1").value, R, 128, HW); ctx.fillText($("h2").value, R, 178, HW);
  ctx.textAlign="left";
  ctx.fillText(`التاريخ : ${hijri(d)}`, L+10, 128, HW);
  ctx.fillText(`الموافق : ${greg(d)}`, L+10, 178, HW);
  if (logoImg){ const lw=165, lh=lw*logoImg.height/logoImg.width; ctx.drawImage(logoImg, W/2-lw/2, 70, lw, lh); }
  // rule
  ctx.fillStyle="#8c8c8c"; ctx.fillRect(L,262,R-L,5);
  // title + double line
  ctx.fillStyle="#000"; ctx.textAlign="center";
  ctx.font=`bold ${Math.round(px*1.12)}px ${FONT}`; ctx.fillText($("ttl").value, W/2, 330);
  ctx.fillStyle="#6e6e6e"; ctx.fillRect(L,350,R-L,5);
  ctx.fillStyle="#000"; ctx.fillRect(L,362,R-L,2);
  // body
  for (const o of ops){ ctx.font=`${o.bold?"bold ":""}${px}px ${FONT}`; drawLine(ctx,o.words,o.y,o.just); }
  // footer
  ctx.fillStyle="#8a8a8a"; ctx.font=`${Math.round(px*.7)}px ${FONT}`; ctx.textAlign="right";
  ctx.fillText(`الصفحة ${toArDigits(n)} من ${toArDigits(total)}`, R, H-110);
  return cv;
}

let rendered=[], fileDate="";
async function render(){
  await logoReady;
  try{ await Promise.all([document.fonts.load(`20px "Noto Naskh Arabic"`), document.fonts.load(`bold 20px "Noto Naskh Arabic"`)]); }catch(e){}
  const {blocks,date} = parse(txt.value);
  if (date && !isNaN(date)) dt.value = iso(date);
  const [yy,mm,dd] = dt.value.split("-").map(Number);
  const d = dt.value ? new Date(yy,mm-1,dd,12) : new Date();
  $("dates").textContent = `الهجري: ${hijri(d)}  —  الميلادي: ${greg(d)}`;
  fileDate = `${String(d.getDate()).padStart(2,"0")}-${String(d.getMonth()+1).padStart(2,"0")}-${d.getFullYear()}`;
  // 14pt at 150dpi ≈ 29px
  const px = Math.round(Number(fs.value)*150/72);
  const pages = layout(blocks, px);
  rendered = pages.map((ops,i)=>drawPage(ops,i+1,pages.length,px,d));
  pagesEl.replaceChildren(...rendered.map((cv,i)=>{
    const w=document.createElement("div"); w.className="pg";
    const img=new Image(); img.alt=`صفحة ${i+1}`; img.src=cv.toDataURL("image/png");
    w.append(img);
    if (rendered.length>1){
      const bar=document.createElement("div"); bar.className="bar";
      const s=document.createElement("span"); s.className="msg"; s.textContent=`الصفحة ${i+1} من ${rendered.length}`;
      const b=document.createElement("button"); b.type="button"; b.textContent="حفظ هذه الصفحة";
      b.addEventListener("click",()=>save([i]));
      bar.append(s,b); w.append(bar);
    }
    return w;
  }));
  $("saveAll").textContent = rendered.length>1 ? `حفظ كل الصفحات (${rendered.length})` : "حفظ الصورة";
}

const toBlob = cv => new Promise(r=>cv.toBlob(r,"image/png"));
const fname = i => `الإحاطة_${fileDate}${rendered.length>1?`_ص${i+1}`:""}.png`;
const NATIVE = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
async function nativeFiles(idx){
  const FS=window.Capacitor.Plugins.Filesystem, out=[];
  for (const i of idx){
    const data=rendered[i].toDataURL("image/png").split(",")[1];
    const r=await FS.writeFile({path:fname(i),data,directory:"CACHE"});
    out.push(r.uri);
  }
  return out;
}
async function save(idx){
  if (NATIVE){
    try{
      const files=await nativeFiles(idx);
      await window.Capacitor.Plugins.Share.share({title:"الإحاطة اليومية",files,dialogTitle:"حفظ / إرسال الإحاطة"});
      msg.textContent="تم ✓";
    }catch(e){ if(!/cancel/i.test(String(e&&e.message))) msg.textContent="تعذّر الحفظ."; }
    return;
  }
  for (const i of idx){
    const blob = await toBlob(rendered[i]);
    const a=document.createElement("a");
    a.href=URL.createObjectURL(blob); a.download=fname(i);
    document.body.append(a); a.click(); a.remove();
    setTimeout(()=>URL.revokeObjectURL(a.href),4000);
    await new Promise(r=>setTimeout(r,250));
  }
  msg.textContent="تم الحفظ ✓";
}
async function share(){
  if (NATIVE) return save(rendered.map((_,i)=>i));
  try{
    const files=await Promise.all(rendered.map(async(cv,i)=>new File([await toBlob(cv)],fname(i),{type:"image/png"})));
    if (navigator.canShare && navigator.canShare({files})){ await navigator.share({files,title:"الإحاطة اليومية"}); return; }
    msg.textContent="المشاركة غير مدعومة على هذا الجهاز، استخدم «حفظ».";
  }catch(e){ if(e&&e.name!=="AbortError") msg.textContent="تعذّرت المشاركة."; }
}
function printAll(){
  const w=window.open("","_blank"); if(!w){msg.textContent="اسمح بالنوافذ المنبثقة للطباعة.";return;}
  w.document.write(`<!doctype html><meta charset=utf-8><title>الإحاطة</title><style>@page{size:A4;margin:0}body{margin:0}img{display:block;width:210mm;height:297mm;page-break-after:always}</style>`+
    rendered.map(c=>`<img src="${c.toDataURL("image/png")}">`).join(""));
  w.document.close(); w.onload=()=>{w.print();};
}
$("share").addEventListener("click",share);
$("print").addEventListener("click",printAll);
if (NATIVE) { $("print").hidden=true; $("share").hidden=true; }
$("saveAll").addEventListener("click",()=>save(rendered.map((_,i)=>i)));
$("reset").addEventListener("click",()=>{ txt.value=SAMPLE; store.set("brief_txt",SAMPLE); render(); });

let t=null;
const later=()=>{ clearTimeout(t); t=setTimeout(render,350); };
txt.addEventListener("input",()=>{ store.set("brief_txt",txt.value); later(); });
for (const k of ["h1","h2","ttl"]) $(k).addEventListener("input",()=>{ store.set("brief_"+k,$(k).value); later(); });
adj.addEventListener("change",()=>{ store.set("brief_adj",adj.value); render(); });
fs.addEventListener("change",()=>{ store.set("brief_fs",fs.value); render(); });
dt.addEventListener("change",()=>{
  // a date picked by hand replaces the date line in the text
  const [y,m,d]=dt.value.split("-");
  const line=`تاريخ${+d}/${+m}/${y}`;
  const lines=txt.value.split(/\r?\n/); const i=lines.findIndex(l=>DATE_LINE.test(toLatin(l.trim())));
  if (i>=0) lines[i]=line; else lines.unshift(line,"");
  txt.value=lines.join("\n"); store.set("brief_txt",txt.value); render();
});

render();
if ("serviceWorker" in navigator) addEventListener("load",()=>navigator.serviceWorker.register("sw.js").catch(()=>{}));

})();
