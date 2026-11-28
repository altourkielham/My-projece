import {initializeApp} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import {getAuth,onAuthStateChanged,signInWithEmailAndPassword,createUserWithEmailAndPassword,signOut,sendPasswordResetEmail} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import {initializeFirestore,persistentLocalCache,persistentMultipleTabManager,doc,setDoc,collection,onSnapshot,query,where,orderBy,limit,writeBatch,increment,addDoc,getDocs} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import {firebaseConfig} from './firebase-config.js';
'use strict';
const $=s=>document.querySelector(s);
const imgSrc=p=>'../'+p;
const fmt=n=>Math.round(n).toLocaleString('en-US');
const money=n=>fmt(n)+' ل.س';
const KEY='maestro_v1';
const SIZE_ORDER=['medium','medium_stuffed','family','family_stuffed'];
let D={}, S=null, cart=[], tab='sell', cat='pizza';

const dayKey=t=>{const d=new Date(t);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')};
const today=()=>dayKey(Date.now());
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
function toast(m){const t=$('#toast');t.textContent=m;t.hidden=false;clearTimeout(toast.t);toast.t=setTimeout(()=>t.hidden=true,2500)}

const fapp=initializeApp(firebaseConfig);
const auth=getAuth(fapp);
const db=initializeFirestore(fapp,{localCache:persistentLocalCache({tabManager:persistentMultipleTabManager()})});
let OC={};let U=null,BR=null,branches=[],unsubs=[],userUnsub=null;
const isOwner=()=>U&&U.role==='owner';
const errAr=e=>({'auth/invalid-credential':'الإيميل أو كلمة المرور غير صحيحة','auth/wrong-password':'كلمة المرور غير صحيحة','auth/user-not-found':'الحساب غير موجود','auth/email-already-in-use':'هذا الإيميل مسجّل مسبقاً','auth/weak-password':'كلمة المرور ضعيفة (6 أحرف على الأقل)','auth/invalid-email':'الإيميل غير صحيح','auth/network-request-failed':'لا يوجد إنترنت','permission-denied':'ليس لديك صلاحية'}[e.code]||('خطأ: '+(e.code||e.message)));
const startOfToday=()=>{const d=new Date();d.setHours(0,0,0,0);return d.getTime()};
function touch(){if(!U||!BR)return;(tab==='sell'&&$('#cart'))?rCart():render()}

async function init(){
  const [ing,prod,set]=await Promise.all(['ingredients','products','settings'].map(f=>fetch('../data/'+f+'.json').then(r=>r.json())));
  D.ing=Object.fromEntries(ing.map(i=>[i.sku,i]));D.prods=prod;D.prod=Object.fromEntries(prod.map(p=>[p.sku,p]));D.set=set;D.seed=await fetch('../data/catalog_seed.json').then(r=>r.json()).catch(()=>({items:[]}));
  S={stock:{},cost:{},orders:[],log:[],wagesOn:set.wages_enabled_default,offersOn:true,catalog:{items:[],offers:[],supplies:[]},itemCost:{},usage:[]};
  resetDefaults();
  $('#title').textContent=set.restaurant_name_ar;
  document.querySelectorAll('#tabs button').forEach(b=>b.onclick=()=>{tab=b.dataset.tab;document.querySelectorAll('#tabs button').forEach(x=>x.classList.toggle('on',x===b));render()});
  setInterval(()=>$('#clock').textContent=new Date().toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'}),1000);
  try{navigator.storage&&navigator.storage.persist&&navigator.storage.persist()}catch(e){}
  const net=()=>{document.body.classList.toggle('offline',!navigator.onLine);$('#net').textContent=navigator.onLine?'🟢 متصل':'🔴 بدون إنترنت — يُرسَل عند عودة الاتصال'};
  addEventListener('online',net);addEventListener('offline',net);net();
  if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});
  document.body.classList.add('loggedout');
  onAuthStateChanged(auth,user=>{
    unsubAll();U=null;BR=null;cart=[];S.orders=[];S.log=[];S.usage=[];const bs=$('#br');if(bs)bs.hidden=true;
    if(userUnsub){userUnsub();userUnsub=null}
    if(!user){document.body.classList.add('loggedout');return rLogin()}
    $('#view').innerHTML='<p class="mut" style="padding:20px">جاري التحميل…</p>';
    userUnsub=onSnapshot(doc(db,'users',user.uid),snap=>{
      if(!snap.exists()){document.body.classList.add('loggedout');return rNoProfile(user)}
      if(U&&U.uid===user.uid&&U.role===snap.data().role&&(U.branch||null)===(snap.data().branch||null))return;
      unsubAll();
      const first=!U;
      U={uid:user.uid,email:user.email,...snap.data()};
      if(first){tab='sell';document.querySelectorAll('#tabs button').forEach(x=>x.classList.toggle('on',x.dataset.tab==='sell'))}
      document.body.classList.remove('loggedout');
      document.body.classList.toggle('cashier',!isOwner());
      if(!isOwner()&&tab!=='stock'&&tab!=='settings')tab='sell';
      startSession();
    },e=>{$('#view').innerHTML='<p style="padding:20px">'+esc(errAr(e))+'</p>'});
  });
}
function doLogout(){
  if(!navigator.onLine&&!confirm('لا يوجد إنترنت الآن: قد تكون بعض المبيعات لم تُرسل بعد. تسجيل الخروج لا يمسحها، وتُرسل عند عودة الاتصال ودخولك بنفس الحساب. متابعة؟'))return;
  signOut(auth);
}
function resetDefaults(){S.stock={};S.cost={};for(const k in D.ing){S.stock[k]=0;S.cost[k]=D.ing[k].unit_cost_syp}}
function unsubAll(){unsubs.forEach(f=>f());unsubs=[]}
const listen=(q,fn)=>unsubs.push(onSnapshot(q,fn,e=>console.warn(e.code)));

function startSession(){
  listen(doc(db,'config','public'),s=>{const d=s.exists()?s.data():{};S.offersOn=d.offersOn!==false;const c=d.catalog||{};S.catalog={items:c.items||[],offers:c.offers||[],supplies:c.supplies||[]};
    if(isOwner()&&(d.seedV||0)<1&&D.seed.items.length){const have=new Set(S.catalog.items.map(x=>x.id));S.catalog={...S.catalog,items:[...S.catalog.items,...D.seed.items.filter(x=>!have.has(x.id))]};setDoc(doc(db,'config','public'),{catalog:S.catalog,seedV:1},{merge:true}).catch(e=>console.warn(e.code))}
    rebuildCatalog();if(U&&BR)render()});
  if(isOwner()){
    listen(doc(db,'config','owner'),s=>{const d=s.exists()?s.data():{};S.wagesOn=d.wagesOn!==undefined?d.wagesOn:D.set.wages_enabled_default;
      OC=d;S.itemCost=d.itemCosts||{};refreshCosts();touch()});
    listen(collection(db,'branches'),s=>{branches=s.docs.map(d=>({id:d.id,...d.data()}));
      let saved=null;try{saved=localStorage.getItem('maestro_branch')}catch(e){}
      const want=BR||saved;const b=branches.find(x=>x.id===want)||branches[0];
      renderBranchSel();
      if(!b){BR=null;return rFirstBranch()}
      if(b.id!==BR)startBranch(b.id);
    });
  }else{
    if(!U.branch){$('#view').innerHTML='<p style="padding:20px">لم يُربط حسابك بفرع. تواصل مع المالك.</p>';return}
    startBranch(U.branch);
  }
}
function renderBranchSel(){
  const el=$('#br');if(!isOwner()||!branches.length){el.hidden=true;return}
  el.hidden=false;el.innerHTML=branches.map(b=>`<option value="${b.id}" ${b.id===BR?'selected':''}>${esc(b.name)}</option>`).join('');
  el.onchange=()=>{try{localStorage.setItem('maestro_branch',el.value)}catch(e){};startBranch(el.value)};
}
let branchUnsubs=[];
function startBranch(bid){
  branchUnsubs.forEach(f=>f());branchUnsubs=[];BR=bid;resetDefaultsStockOnly();
  try{localStorage.setItem('maestro_branch',bid)}catch(e){}
  const un=(q,fn)=>{const f=onSnapshot(q,fn,e=>console.warn(e.code));branchUnsubs.push(f);unsubs.push(f)};
  un(collection(db,'branches',bid,'stock'),s=>{resetDefaultsStockOnly();s.forEach(d=>S.stock[d.id]=d.data().q||0);touch()});
  un(query(collection(db,'branches',bid,'orders'),where('t','>=',isOwner()?0:startOfToday()),orderBy('t')),s=>{
    const cnt={};S.orders=s.docs.map(d=>{const o={id:d.id,...d.data()};const k=dayKey(o.t);o.no=cnt[k]=(cnt[k]||0)+1;return o});touch()});
  if(isOwner())un(query(collection(db,'branches',bid,'usage'),orderBy('t')),s=>{S.usage=s.docs.map(d=>d.data());touch()});
  un(query(collection(db,'branches',bid,'log'),orderBy('t','desc'),limit(8)),s=>{S.log=s.docs.map(d=>d.data());touch()});
  renderBranchSel();touch();
}
function resetDefaultsStockOnly(){for(const k in D.ing)S.stock[k]=0}
const itemCost=i=>i.cost!==undefined?i.cost:recipeCost(D.prod[i.sku]);

// ---- شاشات الدخول ----
function rLogin(){
  $('#view').innerHTML=`<div class="panel" style="max-width:420px;margin:30px auto"><h2>تسجيل الدخول</h2>
   <input class="field" id="em" type="email" placeholder="الإيميل" autocomplete="username">
   <input class="field" id="pw" type="password" placeholder="كلمة المرور" autocomplete="current-password">
   <div id="msg" class="low"></div>
   <button class="btn" style="width:100%" id="go">دخول</button>
   <button class="btn sec" style="width:100%;margin-top:10px" id="reg">أول مرة؟ إنشاء حساب المالك</button>
   <button class="btn sec" style="width:100%;margin-top:10px" id="fp">نسيت كلمة المرور؟</button></div>`;
  const run=async f=>{$('#msg').textContent='';if(!$('#em').value.trim()||!$('#pw').value){$('#msg').textContent='اكتب الإيميل وكلمة المرور في الخانتين أولاً، ثم اضغط الزر';return}try{await f(auth,$('#em').value.trim(),$('#pw').value)}catch(e){$('#msg').textContent=errAr(e)}};
  $('#go').onclick=()=>run(signInWithEmailAndPassword);
  $('#reg').onclick=()=>run(createUserWithEmailAndPassword);
  $('#fp').onclick=async()=>{const em=$('#em').value.trim();if(!em){$('#msg').textContent='اكتب الإيميل أولاً ثم اضغط نسيت كلمة المرور';return}try{await sendPasswordResetEmail(auth,em);$('#msg').classList.remove('low');$('#msg').textContent='أُرسل رابط تغيير كلمة المرور إلى بريدك (انظر أيضاً مجلد Spam)'}catch(e){$('#msg').textContent=errAr(e)}};
}
function rNoProfile(user){
  $('#view').innerHTML=`<div class="panel" style="max-width:460px;margin:30px auto"><h2>مرحباً ${esc(user.email)}</h2><div id="body"><p class="mut">جاري التحقق…</p></div><button class="btn sec" style="width:100%;margin-top:10px" id="out">تسجيل الخروج</button></div>`;
  $('#out').onclick=doLogout;
  onSnapshot(doc(db,'meta','owner'),s=>{
    const el=$('#body');if(!el)return;
    if(s.exists())el.innerHTML='<p>حسابك غير مفعّل بعد. اطلب من المالك إضافتك كاشيراً.</p>';
    else{el.innerHTML=`<p>لا يوجد مالك للنظام بعد. أنت أول من يسجّل، فاجعل هذا الحساب هو المالك.</p><input class="field" id="bn" placeholder="اسم الفرع الأول" value="الفرع الرئيسي"><div id="msg" class="low"></div><button class="btn" style="width:100%" id="claim">تفعيلي كمالك</button>`;
      $('#claim').onclick=async()=>{try{
        const bname=$('#bn').value.trim()||'الفرع الرئيسي';
        const b=writeBatch(db);b.set(doc(db,'meta','owner'),{uid:user.uid});b.set(doc(db,'users',user.uid),{role:'owner',email:user.email});await b.commit();
        await setDoc(doc(db,'branches','main'),{name:bname});
      }catch(e){$('#msg').textContent=errAr(e)}};}
  },()=>{});
}
function rFirstBranch(){
  $('#view').innerHTML=`<div class="panel"><h2>أضف الفرع الأول</h2><input class="field" id="bn" placeholder="اسم الفرع"><button class="btn" id="ab">إضافة</button></div>`;
  $('#ab').onclick=()=>{const n=$('#bn').value.trim();if(n)addDoc(collection(db,'branches'),{name:n}).catch(e=>toast(errAr(e)))};
}

// ---- حسابات ----
const supPerPizza=()=>Object.values(D.ing).reduce((a,i)=>a+(i.custom&&i.active&&i.use==='pizza'?i.perUse*(S.cost[i.sku]||0):0),0);
const supPerOrder=()=>Object.values(D.ing).reduce((a,i)=>a+(i.custom&&i.active&&i.use==='order'?i.perUse*(S.cost[i.sku]||0):0),0);
const recipeCost=p=>p.custom?(S.cost[p.sku]!==undefined?S.cost[p.sku]:(S.itemCost[p.sku]||0)):p.recipe.reduce((a,r)=>a+r.qty*(S.cost[r.ingredient]||0),0)+D.set.waste_per_pizza_syp+supPerPizza();
function mediumCount(){return cart.filter(l=>l.sku&&D.prod[l.sku].size==='medium').reduce((a,l)=>a+l.qty,0)}
function unitPrice(p){
  if(S.offersOn&&p.price_offer){
    if(p.size==='medium'&&mediumCount()<(p.min_qty_per_order||3))return p.price_normal;
    return p.price_offer;
  }
  return p.price_normal;
}
const offerOf=id=>S.catalog.offers.find(o=>o.id===id);
const cartTotal=()=>cart.reduce((a,l)=>a+(l.offer?(offerOf(l.offer)||{price:0}).price:unitPrice(D.prod[l.sku]))*l.qty,0);
const cartCount=()=>cart.reduce((a,l)=>a+l.qty,0);

// ---- العرض ----
function render(){if(!U||!BR)return;if(!isOwner()&&(tab==='today'||tab==='reports'))tab='sell';({sell:rSell,today:rToday,reports:rReports,stock:rStock,settings:rSettings})[tab]()}

function types(){const m=new Map();D.prods.forEach(p=>{if(!m.has(p.type))m.set(p.type,{type:p.type,ar:p.type_ar,list:[]});m.get(p.type).list.push(p)});return [...m.values()]}

const CATS={drink:{ar:'مشروبات',em:'🥤',one:'مشروب'},dessert:{ar:'حلويات',em:'🍰',one:'حلوى'}};
function refreshCosts(){for(const k in D.ing)S.cost[k]=(OC.costs&&OC.costs[k])||(OC.itemCosts&&OC.itemCosts[k])||D.ing[k].unit_cost_syp||0}
const supActive=()=>S.catalog.supplies.filter(s=>s.active!==false);
function rebuildCatalog(){
  for(const k of Object.keys(D.ing))if(D.ing[k].custom)delete D.ing[k];
  S.catalog.supplies.forEach(s=>{D.ing[s.id]={sku:s.id,custom:true,name_ar:s.name,unit:s.unit,unit_cost_syp:0,low_stock_alert:s.low||0,use:s.use,perUse:s.perUse||1,active:s.active!==false};if(!(s.id in S.stock))S.stock[s.id]=0});
  refreshCosts();
  for(const k of Object.keys(D.prod))if(D.prod[k].custom)delete D.prod[k];
  S.catalog.items.forEach(it=>{if(it.track&&it.active!==false){D.ing[it.id]={sku:it.id,custom:true,isItem:true,name_ar:it.name,unit:'قطعة',unit_cost_syp:0,low_stock_alert:it.low||0,use:'item',perUse:1,active:true};if(!(it.id in S.stock))S.stock[it.id]=0}
    D.prod[it.id]={sku:it.id,custom:true,image:it.image,type:it.cat,type_ar:CATS[it.cat].ar,size:'single',size_ar:'عادي',name_ar:it.name,price_normal:it.price,price_offer:null,recipe:[],active:it.active!==false,cat:it.cat}});
}
const offerActive=o=>o.active!==false&&(!o.until||o.until>=today());
const offerNormal=o=>o.lines.reduce((a,l)=>a+(D.prod[l.sku]?D.prod[l.sku].price_normal:0)*l.qty,0);
function saveCatalog(){return setDoc(doc(db,'config','public'),{catalog:S.catalog},{merge:true}).catch(e=>toast(errAr(e)))}

function rSell(){
  const ts=types();const own=isOwner();
  const items=c=>S.catalog.items.filter(i=>i.cat===c&&i.active!==false);
  const itemCard=i=>`<button class="item" data-i="${i.id}">${i.image?`<img src="${imgSrc(i.image)}" alt="">`:`<div class="ph">${CATS[i.cat].em}</div>`}<b>${esc(i.name)}</b><small>${fmt(i.price)}</small>${own?`<span class="ed" data-ei="${i.id}">✏️</span>`:''}</button>`;
  const offerCard=o=>{const sv=offerNormal(o)-o.price;return `<button class="item offer" data-o="${o.id}"><div class="ph">🎁</div><b>${esc(o.name)}</b><small>${fmt(o.price)}${sv>0?` · وفّر ${fmt(sv)}`:''}</small>${o.until?`<small class="mut">حتى ${o.until}</small>`:''}${own?`<span class="ed" data-eo="${o.id}">✏️</span>`:''}</button>`};
  const offers=S.catalog.offers.filter(o=>own&&cat==='offer'?o.active!==false:offerActive(o));
  let body='';
  if(cat==='pizza')body=ts.map(t=>`<button class="item" data-t="${t.type}"><img src="${imgSrc(t.list[0].image)}" alt=""><b>${t.ar}</b></button>`).join('');
  else if(cat==='offer')body=offers.map(offerCard).join('')+(own?`<button class="item add" id="addOffer"><div class="ph">＋</div><b>عرض جديد</b></button>`:'');
  else body=items(cat).map(itemCard).join('')+(own?`<button class="item add" data-add="${cat}"><div class="ph">＋</div><b>إضافة ${CATS[cat].one}</b></button>`:'');
  if(!body)body='<p class="mut">لا يوجد شيء هنا بعد</p>';
  $('#view').innerHTML=`<div class="sell"><div>
    <div class="chips">${[['pizza','🍕 بيتزا'],['drink','🥤 مشروبات'],['dessert','🍰 حلويات'],['offer','🎁 عروض']].map(([k,t])=>`<button class="chip ${cat===k?'on':''}" data-c="${k}">${t}</button>`).join('')}</div>
    <div class="grid">${body}</div>
  </div><div class="cart" id="cart"></div></div>`;
  document.querySelectorAll('.chip').forEach(b=>b.onclick=()=>{cat=b.dataset.c;rSell()});
  document.querySelectorAll('.item[data-t]').forEach(b=>b.onclick=()=>pickSize(b.dataset.t));
  document.querySelectorAll('.item[data-i]').forEach(b=>b.onclick=()=>add(b.dataset.i));
  document.querySelectorAll('.item[data-o]').forEach(b=>b.onclick=()=>addOffer(b.dataset.o));
  document.querySelectorAll('[data-ei]').forEach(b=>b.onclick=e=>{e.stopPropagation();itemModal(D.prod[b.dataset.ei].cat,b.dataset.ei)});
  document.querySelectorAll('[data-eo]').forEach(b=>b.onclick=e=>{e.stopPropagation();offerModal(b.dataset.eo)});
  document.querySelectorAll('[data-add]').forEach(b=>b.onclick=()=>itemModal(b.dataset.add));
  const ao=$('#addOffer');if(ao)ao.onclick=()=>offerModal();
  rCart();
}

function pickSize(type){
  const t=types().find(x=>x.type===type);
  const list=[...t.list].sort((a,b)=>SIZE_ORDER.indexOf(a.size)-SIZE_ORDER.indexOf(b.size));
  const m=$('#modal');m.hidden=false;
  m.innerHTML=`<div class="sheet"><h3>${t.ar} — اختر الحجم</h3>${list.map(p=>`<button class="size" data-s="${p.sku}"><span>${p.size_ar}</span><span>${p.price_offer&&S.offersOn?`<em>${fmt(p.price_offer)}</em> <s class="mut">${fmt(p.price_normal)}</s>`:fmt(p.price_normal)}</span></button>`).join('')}<button class="btn sec" style="width:100%;margin-top:8px" id="x">إغلاق</button></div>`;
  m.onclick=e=>{if(e.target===m)closeModal()};$('#x').onclick=closeModal;
  m.querySelectorAll('.size').forEach(b=>b.onclick=()=>{add(b.dataset.s);closeModal()});
}
function closeModal(){$('#modal').hidden=true;$('#modal').innerHTML=''}
function add(sku){const l=cart.find(x=>x.sku===sku);l?l.qty++:cart.push({sku,qty:1});rCart()}
function addOffer(id){const l=cart.find(x=>x.offer===id);l?l.qty++:cart.push({offer:id,qty:1});rCart()}

function rCart(){
  const c=$('#cart');if(!c)return;
  const mc=mediumCount();
  c.innerHTML=`<h2>الطلب (${cartCount()})</h2>`+(cart.length?cart.map(l=>{
    if(l.offer){const o=offerOf(l.offer)||{name:'(عرض محذوف)',price:0};
      return `<div class="line"><div class="n">🎁 ${esc(o.name)}<br><span class="mut">${fmt(o.price)} × ${l.qty}</span></div><div class="qty"><button data-mo="${l.offer}">−</button><b>${l.qty}</b><button data-po="${l.offer}">+</button></div></div>`}
    const p=D.prod[l.sku],u=unitPrice(p);
    const hint=S.offersOn&&p.price_offer&&p.size==='medium'&&mc<(p.min_qty_per_order||3)?`<small>سعر العرض عند ${p.min_qty_per_order||3} وسط فأكثر (ناقص ${(p.min_qty_per_order||3)-mc})</small>`:'';
    return `<div class="line"><div class="n">${esc(p.name_ar)}<br><span class="mut">${fmt(u)} × ${l.qty}</span>${hint}</div><div class="qty"><button data-m="${l.sku}">−</button><b>${l.qty}</b><button data-p="${l.sku}">+</button></div></div>`}).join(''):'<p class="mut">اضغط على صنف لإضافته</p>')+
  `<div class="total"><span>المجموع</span><span>${money(cartTotal())}</span></div>
   <input class="field" id="deliv" type="number" inputmode="numeric" placeholder="أجرة التوصيل (اختياري، يدفعها الزبون)">
   <div style="display:flex;gap:8px"><button class="btn ok" id="pay" style="flex:1" ${cart.length?'':'disabled'}>💵 دفع نقدي</button><button class="btn sec" id="clr" ${cart.length?'':'disabled'}>إفراغ</button></div>`;
  const chg=(key,val,d)=>{const l=cart.find(x=>x[key]===val);l.qty+=d;if(l.qty<=0)cart=cart.filter(x=>x!==l);rCart()};
  c.querySelectorAll('[data-p]').forEach(b=>b.onclick=()=>chg('sku',b.dataset.p,1));
  c.querySelectorAll('[data-m]').forEach(b=>b.onclick=()=>chg('sku',b.dataset.m,-1));
  c.querySelectorAll('[data-po]').forEach(b=>b.onclick=()=>chg('offer',b.dataset.po,1));
  c.querySelectorAll('[data-mo]').forEach(b=>b.onclick=()=>chg('offer',b.dataset.mo,-1));
  $('#clr').onclick=()=>{cart=[];rCart()};
  $('#pay').onclick=pay;
}

// ---- إدارة المشروبات والحلويات والعروض (للمالك) ----
function itemModal(c,id){
  const it=id?S.catalog.items.find(x=>x.id===id):null;
  const m=$('#modal');m.hidden=false;
  m.innerHTML=`<div class="sheet"><h3>${it?'تعديل':'إضافة'} ${CATS[c].one}</h3>
   <input class="field" id="in" placeholder="الاسم" value="${esc(it?it.name:'')}">
   <input class="field" id="ip" type="number" inputmode="numeric" placeholder="سعر البيع" value="${it?it.price:''}">
   <input class="field" id="ic" type="number" inputmode="numeric" placeholder="تكلفتك عليك للقطعة (لحساب الربح)" value="${it&&S.itemCost[id]?S.itemCost[id]:''}">
   <label class="row"><span>أتابع كميته في المخزون (يُخصم عند كل بيع)</span><input type="checkbox" id="it" ${it&&it.track?'checked':''} style="width:26px;height:26px"></label>
   <input class="field" id="il" type="number" inputmode="numeric" placeholder="نبّهني عندما تقل الكمية عن" value="${it&&it.low?it.low:''}">
   <button class="btn" style="width:100%" id="ok">حفظ</button>
   ${it?'<button class="btn sec" style="width:100%;margin-top:8px" id="del">حذف</button>':''}
   <button class="btn sec" style="width:100%;margin-top:8px" id="x">إلغاء</button></div>`;
  m.onclick=e=>{if(e.target===m)closeModal()};$('#x').onclick=closeModal;
  $('#ok').onclick=()=>{
    const name=$('#in').value.trim(),price=parseFloat($('#ip').value),cost=parseFloat($('#ic').value)||0;
    if(!name||!(price>0))return toast('أدخل الاسم والسعر');
    const nid=id||('X'+Date.now().toString(36));
    const items=S.catalog.items.filter(x=>x.id!==nid);items.push({...(it||{}),id:nid,name,price,cat:c,active:true,track:$('#it').checked,low:parseFloat($('#il').value)||0});
    S.catalog={...S.catalog,items};saveCatalog();
    setDoc(doc(db,'config','owner'),{itemCosts:{[nid]:cost}},{merge:true}).catch(e=>toast(errAr(e)));
    closeModal();
  };
  if(it)$('#del').onclick=()=>{if(!confirm('حذف '+it.name+'؟'))return;
    S.catalog={...S.catalog,items:S.catalog.items.map(x=>x.id===id?{...x,active:false}:x)};saveCatalog();closeModal()};
}
function offerModal(id){
  const of=id?offerOf(id):null;
  const f={name:of?of.name:'',price:of?of.price:'',until:of&&of.until?of.until:'',lines:of?of.lines.map(l=>({...l})):[]};
  const m=$('#modal');m.hidden=false;m.onclick=e=>{if(e.target===m)closeModal()};
  const opts=[...D.prods,...S.catalog.items.filter(i=>i.active!==false).map(i=>D.prod[i.id])].filter(Boolean);
  const draw=()=>{
    const hintText=()=>{const nm=f.lines.reduce((a,l)=>a+D.prod[l.sku].price_normal*l.qty,0);return `مجموع الأسعار العادية: ${fmt(nm)}${f.price>0&&nm?` — الخصم: ${fmt(nm-f.price)}`:''}`};
    m.innerHTML=`<div class="sheet"><h3>${of?'تعديل':'عرض جديد'}</h3>
     <input class="field" id="on" placeholder="اسم العرض (مثال: عرض العائلة)" value="${esc(f.name)}">
     <input class="field" id="op" type="number" inputmode="numeric" placeholder="سعر العرض الكلي" value="${f.price}">
     <label class="mut">ينتهي بتاريخ (اختياري)</label><input class="field" id="ou" type="date" value="${f.until}">
     <div>${f.lines.map((l,i)=>`<div class="line"><div class="n">${esc(D.prod[l.sku].name_ar)}</div><div class="qty"><button data-lm="${i}">−</button><b>${l.qty}</b><button data-lp="${i}">+</button></div></div>`).join('')||'<p class="mut">أضف أصناف العرض</p>'}</div>
     <div style="display:flex;gap:6px"><select class="field" id="os">${opts.map(p=>`<option value="${p.sku}">${esc(p.name_ar)} — ${fmt(p.price_normal)}</option>`).join('')}</select><button class="btn" id="oa">＋</button></div>
     <p class="mut"><span id="hint">${hintText()}</span><br>الربح يُحسب على أساس توزيع سعر العرض على الأصناف.</p>
     <button class="btn" style="width:100%" id="ok">حفظ</button>
     ${of?'<button class="btn sec" style="width:100%;margin-top:8px" id="del">حذف العرض</button>':''}
     <button class="btn sec" style="width:100%;margin-top:8px" id="x">إلغاء</button></div>`;
    const sync=()=>{f.name=$('#on').value;f.price=parseFloat($('#op').value)||'';f.until=$('#ou').value};
    $('#on').oninput=sync;$('#op').oninput=()=>{sync();$('#hint').textContent=hintText()};$('#ou').onchange=sync;
    $('#oa').onclick=()=>{sync();const sku=$('#os').value;const l=f.lines.find(x=>x.sku===sku);l?l.qty++:f.lines.push({sku,qty:1});draw()};
    m.querySelectorAll('[data-lp]').forEach(b=>b.onclick=()=>{sync();f.lines[b.dataset.lp].qty++;draw()});
    m.querySelectorAll('[data-lm]').forEach(b=>b.onclick=()=>{sync();const l=f.lines[b.dataset.lm];if(--l.qty<=0)f.lines.splice(b.dataset.lm,1);draw()});
    $('#x').onclick=closeModal;
    $('#ok').onclick=()=>{sync();
      if(!f.name.trim()||!(f.price>0)||!f.lines.length)return toast('أدخل الاسم والسعر وصنفاً واحداً على الأقل');
      const nid=id||('O'+Date.now().toString(36));
      const o={id:nid,name:f.name.trim(),price:f.price,lines:f.lines,active:true};if(f.until)o.until=f.until;
      S.catalog={...S.catalog,offers:[...S.catalog.offers.filter(x=>x.id!==nid),o]};saveCatalog();closeModal();
    };
    if(of)$('#del').onclick=()=>{if(!confirm('حذف العرض؟'))return;S.catalog={...S.catalog,offers:S.catalog.offers.map(x=>x.id===id?{...x,active:false}:x)};saveCatalog();closeModal()};
  };
  draw();
}

function applyStock(b,items,sign){
  const acc={};
  items.forEach(i=>{const p=D.prod[i.sku];p.recipe.forEach(r=>acc[r.ingredient]=(acc[r.ingredient]||0)+r.qty*i.qty);
    if(p.custom&&D.ing[p.sku]&&D.ing[p.sku].isItem)acc[p.sku]=(acc[p.sku]||0)+i.qty;
    if(!p.custom)Object.values(D.ing).forEach(s=>{if(s.custom&&s.active&&s.use==='pizza')acc[s.sku]=(acc[s.sku]||0)+s.perUse*i.qty})});
  Object.values(D.ing).forEach(s=>{if(s.custom&&s.active&&s.use==='order')acc[s.sku]=(acc[s.sku]||0)+s.perUse});
  for(const k in acc)b.set(doc(db,'branches',BR,'stock',k),{q:increment(sign*acc[k])},{merge:true});
  return acc;
}
function expandOffer(o,qty){
  const denom=offerNormal(o)||1;
  return o.lines.map(l=>{const p=D.prod[l.sku];return{sku:l.sku,qty:l.qty*qty,price:o.price*p.price_normal/denom,offer:o.name}});
}
function pay(){
  const deliv=Math.max(0,parseInt($('#deliv').value)||0);
  let items=[];
  cart.forEach(l=>{
    if(l.offer){const o=offerOf(l.offer);if(o)items.push(...expandOffer(o,l.qty))}
    else items.push({sku:l.sku,qty:l.qty,price:unitPrice(D.prod[l.sku])});
  });
  if(isOwner())items=items.map(i=>({...i,cost:recipeCost(D.prod[i.sku])}));
  const total=cartTotal();
  const b=writeBatch(db);
  const od={t:Date.now(),items,delivery:deliv,total,by:U.uid};if(isOwner())od.orderCost=supPerOrder();
  b.set(doc(collection(db,'branches',BR,'orders')),od);
  const acc=applyStock(b,items,-1);
  b.commit().catch(e=>toast('تعذّر حفظ الطلب: '+errAr(e)));
  cart=[];toast(`تم حفظ الطلب — ${money(total)}${deliv?` + توصيل ${fmt(deliv)}`:''}`);
  const low=Object.keys(acc).filter(k=>S.stock[k]-acc[k]<=D.ing[k].low_stock_alert);
  rSell();
  if(low.length)setTimeout(()=>toast('⚠️ مواد قاربت على النفاد: '+low.map(k=>D.ing[k].name_ar).slice(0,4).join('، ')),2700);
}

// ---- لوحة اليوم ----
function rToday(){
  const os=S.orders.filter(o=>dayKey(o.t)===today());
  const all=os.flatMap(o=>o.items);
  const n=all.filter(i=>!D.prod[i.sku].custom).reduce((a,i)=>a+i.qty,0);
  const rev=all.reduce((a,i)=>a+i.price*i.qty,0);
  const waste=n*D.set.waste_per_pizza_syp;
  const orderCostOf=o=>o.orderCost!==undefined?o.orderCost:supPerOrder();
  const usageToday=S.usage.filter(u=>dayKey(u.t)===today());
  const spent=usageToday.reduce((a,u)=>a+u.qty*(S.cost[u.sku]||0),0);
  const mat=all.reduce((a,i)=>a+itemCost(i)*i.qty,0)-waste+os.reduce((a,o)=>a+orderCostOf(o),0);
  const wages=S.wagesOn?D.set.daily_wages_syp:0;
  const gross=rev-mat-waste-spent, net=gross-wages;
  const pzGross=all.filter(i=>!D.prod[i.sku].custom).reduce((a,i)=>a+(i.price-itemCost(i))*i.qty,0);
  const avg=n?pzGross/n:D.prods.reduce((a,p)=>a+p.price_normal-recipeCost(p),0)/D.prods.length;
  const needBE=wages?Math.max(0,Math.ceil((wages-gross)/avg)):0, needTG=Math.max(0,Math.ceil((wages+D.set.daily_profit_target_syp-gross)/avg));
  const pct=Math.max(0,Math.min(100,Math.round(gross/((wages+D.set.daily_profit_target_syp)||1)*100)));
  $('#view').innerHTML=`
  <div class="panel"><h2>صافي اليوم</h2><div class="big ${net>=0?'pos':'neg'}">${money(net)}</div><div class="mut">${n} بيتزا — ${os.length} طلب${n?'':' (المتوسط تقديري من القائمة)'}</div>
   <div class="bar"><i style="width:${pct}%"></i></div>
   <div>${wages?(needBE===0?'✅ غطّينا مصاريف اليوم':`باقي <b>${needBE}</b> بيتزا لتغطية مصاريف اليوم`):'الأجور موقوفة اليوم'}</div>
   <div>${needTG===0?'🎯 وصلنا لهدف الربح':`باقي <b>${needTG}</b> بيتزا لهدف الربح (${money(D.set.daily_profit_target_syp)})`}</div></div>
  <div class="panel"><h2>التفاصيل</h2>
   <div class="row"><span>الغلة</span><b>${money(rev)}</b></div>
   <div class="row"><span>تكلفة المواد</span><b>${money(mat)}</b></div>
   ${spent?`<div class="row"><span>مواد مصروفة يدوياً</span><b>${money(spent)}</b></div>`:''}
   <div class="row"><span>الهدر الثابت</span><b>${money(waste)}</b></div>
   <div class="row"><span>الأجور اليومية</span><b>${money(wages)}</b></div>
   <div class="row"><span>أجرة التوصيل المقبوضة (لا تدخل بالحساب)</span><b>${money(os.reduce((a,o)=>a+o.delivery,0))}</b></div></div>
  <div class="panel"><h2>طلبات اليوم</h2>${os.length?os.slice().reverse().map(o=>`<div class="row"><span>#${o.no} ${new Date(o.t).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'})} — ${o.items.reduce((a,i)=>a+i.qty,0)} قطعة</span><span>${money(o.total)} <button class="btn sec" style="padding:4px 10px;font-size:14px" data-del="${o.no}">إلغاء</button></span></div>`).join(''):'<p class="mut">لا يوجد طلبات بعد</p>'}</div>`;
  document.querySelectorAll('[data-del]').forEach(b=>b.onclick=()=>{
    if(!confirm('إلغاء الطلب #'+b.dataset.del+' وإرجاع المواد للمخزون؟'))return;
    const o=S.orders.find(o=>o.no==b.dataset.del&&dayKey(o.t)===today());if(!o)return;
    const bt=writeBatch(db);bt.delete(doc(db,'branches',BR,'orders',o.id));applyStock(bt,o.items,1);
    bt.commit().catch(e=>toast(errAr(e)));
  });
}

// ---- التقارير ----
let period='7';
function rReports(){
  const days=period==='all'?null:+period;
  const from=days===null?0:(()=>{const d=new Date();d.setHours(0,0,0,0);d.setDate(d.getDate()-(days-1));return d.getTime()})();
  const os=S.orders.filter(o=>o.t>=from);
  const lines=os.flatMap(o=>o.items);
  const agg=(keyFn)=>{const m=new Map();lines.forEach(i=>{const k=keyFn(D.prod[i.sku]);const a=m.get(k)||{q:0,rev:0,pr:0};a.q+=i.qty;a.rev+=i.price*i.qty;a.pr+=(i.price-itemCost(i))*i.qty;m.set(k,a)});return [...m.entries()].sort((a,b)=>b[1].q-a[1].q)};
  const n=lines.reduce((a,i)=>a+i.qty,0),rev=lines.reduce((a,i)=>a+i.price*i.qty,0),pr=lines.reduce((a,i)=>a+(i.price-itemCost(i))*i.qty,0);
  const share=q=>n?Math.round(q/n*100)+'%':'-';
  const tbl=(rows,nameFn)=>`<table><tr><th></th><th>العدد</th><th>النسبة</th><th>الغلة</th><th>الربح</th></tr>${rows.map(([k,a])=>`<tr><td>${nameFn(k)}</td><td>${a.q}</td><td>${share(a.q)}</td><td>${fmt(a.rev)}</td><td class="${a.pr>=0?'pos':'neg'}">${fmt(a.pr)}</td></tr>`).join('')}</table>`;
  const bySku=agg(p=>p.sku).map(([k,a])=>[k,{...a,per:a.pr/a.q}]);
  const byPer=[...bySku].sort((a,b)=>b[1].per-a[1].per);
  const byTot=[...bySku].sort((a,b)=>b[1].pr-a[1].pr);
  const nm=k=>D.prod[k].name_ar;
  const sizeAr={};D.prods.forEach(p=>sizeAr[p.size]=p.size_ar);
  const days_=new Map();os.forEach(o=>{const k=dayKey(o.t);const a=days_.get(k)||{q:0,rev:0};a.q+=o.items.reduce((s,i)=>s+i.qty,0);a.rev+=o.total;days_.set(k,a)});
  $('#view').innerHTML=`<div class="chips">${[['1','اليوم'],['7','7 أيام'],['30','30 يوم'],['all','الكل']].map(([v,t])=>`<button class="chip ${period===v?'on':''}" data-p="${v}">${t}</button>`).join('')}</div>
  <div class="panel"><h2>الملخص</h2><div class="row"><span>عدد الطلبات</span><b>${os.length}</b></div><div class="row"><span>عدد البيتزا</span><b>${n}</b></div><div class="row"><span>الغلة</span><b>${money(rev)}</b></div><div class="row"><span>ربح البيتزا (قبل الأجور)</span><b class="${pr>=0?'pos':'neg'}">${money(pr)}</b></div></div>`+
  (n?`<div class="panel"><h2>⭐ الأكثر والأضعف ربحاً</h2>
   <div class="row"><span>أعلى ربح للقطعة</span><b>${nm(byPer[0][0])} (${fmt(byPer[0][1].per)})</b></div>
   <div class="row"><span>أضعف ربح للقطعة</span><b>${nm(byPer.at(-1)[0])} (${fmt(byPer.at(-1)[1].per)})</b></div>
   <div class="row"><span>أكبر مجموع ربح</span><b>${nm(byTot[0][0])} (${fmt(byTot[0][1].pr)})</b></div>
   <div class="row"><span>أضعف مجموع ربح</span><b>${nm(byTot.at(-1)[0])} (${fmt(byTot.at(-1)[1].pr)})</b></div></div>
  <div class="panel"><h2>حسب النوع</h2>${tbl(agg(p=>p.type_ar),k=>k)}</div>
  <div class="panel"><h2>حسب الحجم</h2>${tbl(agg(p=>p.size_ar),k=>k)}</div>
  <div class="panel"><h2>حسب الصنف والحجم</h2>${tbl(bySku,nm)}</div>
  <div class="panel"><h2>حسب اليوم</h2><table><tr><th>اليوم</th><th>العدد</th><th>الغلة</th></tr>${[...days_.entries()].sort().reverse().map(([k,a])=>`<tr><td>${k}</td><td>${a.q}</td><td>${fmt(a.rev)}</td></tr>`).join('')}</table></div>`:'<p class="mut">لا توجد مبيعات في هذه الفترة</p>');
  document.querySelectorAll('[data-p]').forEach(b=>b.onclick=()=>{period=b.dataset.p;rReports()});
}

// ---- المخزون ----
function rStock(){
  const UN={kg:'كغ',liter:'لتر',piece:'قطعة',cylinder:'أسطوانة'};const own=isOwner();
  const USE={pizza:'مع كل بيتزا',order:'مع كل طلب',manual:'صرف يدوي',item:'يُخصم عند البيع'};
  const sm='style="padding:6px 10px;font-size:14px"';
  $('#view').innerHTML=`<div class="panel"><h2>المخزون ${own?`<button class="btn" ${sm} id="ns" style="float:left;padding:6px 12px;font-size:15px">＋ مادة جديدة</button>`:''}</h2>${own?`<button class="btn sec" ${sm} id="zero" style="margin-bottom:8px">🗑️ تصفير كل الكميات (للجرد)</button>`:''}<table><tr><th>المادة</th><th>الكمية</th>${own?'<th>التكلفة/وحدة</th>':''}<th></th></tr>
  ${Object.values(D.ing).filter(i=>i.active!==false).map(i=>{const q=S.stock[i.sku]||0,low=q<=i.low_stock_alert;return `<tr><td>${esc(i.name_ar)}${i.custom?`<br><small class="mut">${USE[i.use]}${i.use!=='manual'&&i.use!=='item'&&i.perUse!==1?' ('+i.perUse+')':''}</small>`:''}</td><td class="${low?'low':''}">${+q.toFixed(2)} ${UN[i.unit]||esc(i.unit)}${low?' ⚠️':''}</td>${own?`<td>${fmt(S.cost[i.sku]||0)}</td>`:''}<td><button class="btn sec" ${sm} data-r="${i.sku}">استلام</button> <button class="btn sec" ${sm} data-j="${i.sku}">جرد</button>${i.custom&&i.use==='manual'?` <button class="btn sec" ${sm} data-u="${i.sku}">صرف</button>`:''}${own&&i.custom?` <button class="btn sec" ${sm} data-es="${i.sku}">✏️</button>`:''}</td></tr>`}).join('')}</table></div>
  <div class="panel"><h2>آخر الحركات</h2>${S.log.map(l=>`<div class="row"><span>${esc(l.txt)}</span><span class="mut">${new Date(l.t).toLocaleDateString('en-GB')}</span></div>`).join('')||'<p class="mut">لا يوجد</p>'}</div>`;
  document.querySelectorAll('[data-r]').forEach(b=>b.onclick=()=>stockModal(b.dataset.r,'r'));
  document.querySelectorAll('[data-j]').forEach(b=>b.onclick=()=>stockModal(b.dataset.j,'j'));
  document.querySelectorAll('[data-u]').forEach(b=>b.onclick=()=>stockModal(b.dataset.u,'u'));
  document.querySelectorAll('[data-es]').forEach(b=>b.onclick=()=>D.ing[b.dataset.es].isItem?itemModal(D.prod[b.dataset.es].cat,b.dataset.es):supplyModal(b.dataset.es));
  const ns=$('#ns');if(ns)ns.onclick=()=>supplyModal();
  const z=$('#zero');if(z)z.onclick=()=>{
    if(!confirm('سيتم جعل كمية كل المواد والمشروبات = صفر في هذا الفرع.\nأسعار الشراء تبقى كما هي.\nهل أنت متأكد؟'))return;
    zeroStock().then(()=>toast('تم تصفير المخزون')).catch(e=>toast(errAr(e)));
  };
}
function supplyModal(id){
  const s=id?S.catalog.supplies.find(x=>x.id===id):null;
  const m=$('#modal');m.hidden=false;m.onclick=e=>{if(e.target===m)closeModal()};
  const units=['قطعة','كغ','لتر','علبة','كرتونة','رول','كيس'];
  const u0=s?s.unit:'قطعة';
  m.innerHTML=`<div class="sheet"><h3>${s?'تعديل مادة':'مادة جديدة في المخزون'}</h3>
   <input class="field" id="sn" placeholder="الاسم (مثال: علب بيتزا)" value="${esc(s?s.name:'')}">
   <label class="mut">وحدة العدّ</label><select class="field" id="su">${[...new Set([...units,u0])].map(u=>`<option ${u===u0?'selected':''}>${esc(u)}</option>`).join('')}</select>
   ${s?'':`<div class="mut" style="margin-top:6px">سعر الشراء: اكتب سعر الدفعة كاملة وعدد الوحدات فيها، والتطبيق يحسب سعر الوحدة</div>
   <input class="field" id="sp" type="number" inputmode="numeric" placeholder="سعر الدفعة (مثال 420000)">
   <input class="field" id="sq" type="number" inputmode="numeric" placeholder="عدد الوحدات في الدفعة (مثال 100)">
   <div id="sc" class="pos"></div>
   <input class="field" id="sk" type="number" inputmode="decimal" placeholder="الكمية الموجودة الآن (اختياري)">`}
   <input class="field" id="sl" type="number" inputmode="decimal" placeholder="نبّهني عندما تقل الكمية عن" value="${s?s.low||'':''}">
   <label class="mut">متى تُصرف؟</label>
   <select class="field" id="sw"><option value="pizza" ${s&&s.use==='pizza'?'selected':''}>تلقائياً مع كل بيتزا تُباع</option><option value="order" ${s&&s.use==='order'?'selected':''}>تلقائياً مع كل طلب</option><option value="manual" ${!s||s.use==='manual'?'selected':''}>أصرفها يدوياً (زر صرف)</option></select>
   <input class="field" id="sa" type="number" step="any" inputmode="decimal" placeholder="الكمية لكل بيتزا/طلب (الافتراضي 1)" value="${s&&s.perUse&&s.perUse!==1?s.perUse:''}">
   <button class="btn" style="width:100%" id="ok">حفظ</button>
   ${s?'<button class="btn sec" style="width:100%;margin-top:8px" id="del">حذف المادة</button>':''}
   <button class="btn sec" style="width:100%;margin-top:8px" id="x">إلغاء</button></div>`;
  $('#x').onclick=closeModal;
  const calc=()=>{const p=parseFloat($('#sp').value),q=parseFloat($('#sq').value);$('#sc').textContent=p>0&&q>0?`سعر الوحدة: ${fmt(p/q)} ل.س`:''};
  if(!s){$('#sp').oninput=calc;$('#sq').oninput=calc}
  $('#ok').onclick=()=>{
    const name=$('#sn').value.trim();if(!name)return toast('أدخل الاسم');
    const nid=id||('S'+Date.now().toString(36));
    const rec={id:nid,name,unit:$('#su').value,low:parseFloat($('#sl').value)||0,use:$('#sw').value,perUse:parseFloat($('#sa').value)||1,active:true};
    S.catalog={...S.catalog,supplies:[...S.catalog.supplies.filter(x=>x.id!==nid),rec]};saveCatalog();
    if(!s){
      const p=parseFloat($('#sp').value),q=parseFloat($('#sq').value),k=parseFloat($('#sk').value);
      if(p>0&&q>0)setDoc(doc(db,'config','owner'),{itemCosts:{[nid]:p/q}},{merge:true}).catch(e=>toast(errAr(e)));
      if(k>=0&&BR)setDoc(doc(db,'branches',BR,'stock',nid),{q:k},{merge:true}).catch(e=>toast(errAr(e)));
    }
    closeModal();
  };
  if(s)$('#del').onclick=()=>{if(!confirm('حذف '+s.name+'؟'))return;S.catalog={...S.catalog,supplies:S.catalog.supplies.map(x=>x.id===id?{...x,active:false}:x)};saveCatalog();closeModal()};
}
function stockModal(sku,mode){
  const i=D.ing[sku],m=$('#modal');m.hidden=false;
  const title={r:'استلام',j:'جرد',u:'صرف'}[mode];
  m.innerHTML=`<div class="sheet"><h3>${title}: ${esc(i.name_ar)}</h3>
   <label>${mode==='r'?'الكمية المستلمة':mode==='u'?'الكمية المصروفة':'الكمية الفعلية الآن'}</label><input class="field" id="q" type="number" step="any" inputmode="decimal">
   ${mode==='r'&&isOwner()?`<label>سعر شراء الوحدة (اتركه فارغاً لو لم يتغيّر: ${fmt(S.cost[sku]||0)})</label><input class="field" id="pr" type="number" step="any" inputmode="decimal">
   <label>أو السعر الإجمالي لهذه الكمية كلها</label><input class="field" id="tp" type="number" step="any" inputmode="decimal">`:mode!=='r'?`<label>السبب</label><input class="field" id="why" placeholder="${mode==='u'?'مثال: تنظيف، استعمال المحل':'مثال: تالف، خطأ عدّ'}">`:''}
   <button class="btn" style="width:100%" id="ok">حفظ</button><button class="btn sec" style="width:100%;margin-top:8px" id="x">إلغاء</button></div>`;
  m.onclick=e=>{if(e.target===m)closeModal()};$('#x').onclick=closeModal;
  $('#ok').onclick=()=>{
    const q=parseFloat($('#q').value);if(isNaN(q)||q<0)return toast('أدخل كمية صحيحة');
    const ref=doc(db,'branches',BR,'stock',sku),t=Date.now(),b=writeBatch(db);
    const log=txt=>b.set(doc(collection(db,'branches',BR,'log')),{t,txt});
    if(mode==='r'){
      let pr=NaN;if(isOwner()){pr=parseFloat($('#pr').value);const tp=parseFloat($('#tp').value);if(!(pr>0)&&tp>0&&q>0)pr=tp/q}
      b.set(ref,{q:increment(q)},{merge:true});
      if(pr>0)b.set(doc(db,'config','owner'),{costs:{[sku]:pr}},{merge:true});
      log(`استلام ${q} ${i.name_ar}`+(pr>0?` بسعر ${fmt(pr)} للوحدة`:''));
    }else if(mode==='u'){
      b.set(ref,{q:increment(-q)},{merge:true});
      b.set(doc(collection(db,'branches',BR,'usage')),{t,sku,qty:q,why:$('#why').value||''});
      log(`صرف ${q} ${i.name_ar} (${$('#why').value||'بدون سبب'})`);
    }else{
      b.set(ref,{q},{merge:true});
      log(`جرد ${i.name_ar}: ${+(S.stock[sku]||0).toFixed(2)} ← ${q} (${$('#why').value||'بدون سبب'})`);
    }
    b.commit().catch(e=>toast(errAr(e)));closeModal();
  };
}

// ---- الإعدادات ----
async function wipeSales(){
  let n=0;
  for(const c of ['orders','log','usage']){
    const s=await getDocs(collection(db,'branches',BR,c));const ds=s.docs;
    for(let i=0;i<ds.length;i+=400){const b=writeBatch(db);ds.slice(i,i+400).forEach(d=>b.delete(doc(db,'branches',BR,c,d.id)));await b.commit();n+=Math.min(400,ds.length-i)}
  }
  return n;
}
async function zeroStock(){
  const b=writeBatch(db);Object.keys(D.ing).forEach(k=>b.set(doc(db,'branches',BR,'stock',k),{q:0},{merge:true}));
  b.set(doc(collection(db,'branches',BR,'log')),{t:Date.now(),txt:'تصفير كامل للمخزون (جرد)'});
  await b.commit();
}
async function deleteOtherUsers(){
  const s=await getDocs(collection(db,'users'));const ds=s.docs.filter(d=>d.id!==U.uid);
  if(ds.length){const b=writeBatch(db);ds.forEach(d=>b.delete(doc(db,'users',d.id)));await b.commit()}
  return ds.length;
}
function rSettings(){
  if(!isOwner()){$('#view').innerHTML=`<div class="panel"><h2>الحساب</h2><p>${esc(U.email)} — كاشير</p><button class="btn sec" id="out">تسجيل الخروج</button></div>`;$('#out').onclick=doLogout;return}
  const legacy=(()=>{try{return localStorage.getItem('maestro_v1')}catch(e){return null}})();
  const br=branches.find(b=>b.id===BR);
  $('#view').innerHTML=`<div class="panel"><h2>الإعدادات (${esc(br?br.name:'')})</h2>
   <label class="row"><span>احتساب الأجور اليومية (${money(D.set.daily_wages_syp)})</span><input type="checkbox" id="w" ${S.wagesOn?'checked':''} style="width:28px;height:28px"></label>
   <label class="row"><span>تفعيل أسعار العرض</span><input type="checkbox" id="o" ${S.offersOn?'checked':''} style="width:28px;height:28px"></label></div>
  <div class="panel"><h2>الفروع</h2><div style="display:flex;gap:8px"><input class="field" id="nb" placeholder="اسم فرع جديد"><button class="btn" id="ab">إضافة</button></div></div>
  <div class="panel"><h2>إضافة حساب جديد</h2><input class="field" id="ce" type="email" placeholder="إيميل الحساب"><input class="field" id="cp" type="text" placeholder="كلمة مرور (6 أحرف فأكثر)">
   <select class="field" id="cb">${branches.map(b=>`<option value="${b.id}" ${b.id===BR?'selected':''}>${esc(b.name)}</option>`).join('')}</select><select class="field" id="cr"><option value="cashier">كاشير (بيع ومخزون فقط، بدون أرباح)</option><option value="owner">مالك (كل الصلاحيات والفروع)</option></select><div id="cm" class="low"></div><button class="btn" id="ac">إنشاء الحساب</button></div>
  ${legacy?`<div class="panel"><h2>بيانات قديمة على هذا الجهاز</h2><p class="mut">نقل المبيعات والمخزون المسجّلة قبل ربط Firebase إلى الفرع الحالي (مرة واحدة).</p><button class="btn" id="mig">نقل إلى الفرع الحالي</button></div>`:''}
  <div class="panel"><h2>تكلفة الأصناف (من الوصفة)</h2><table>${D.prods.map(p=>{const c=recipeCost(p);return `<tr><td>${p.name_ar}</td><td>${fmt(c)}</td><td class="${p.price_normal-c>0?'pos':'neg'}">ربح ${fmt(p.price_normal-c)}</td></tr>`}).join('')}</table></div>
  <div class="panel"><h2>البدء من جديد</h2><p class="mut">يحذف كل المبيعات وحركات المخزون المسجّلة في هذا الفرع (مثلاً بعد التجارب). المواد والأسعار والحسابات تبقى.</p><button class="btn sec" id="wipe">🗑️ حذف كل المبيعات والحركات</button><p class="mut" style="margin-top:12px">أو إعادة ضبط كاملة: حذف المبيعات + تصفير المخزون + حذف كل الحسابات عدا حسابك.</p><button class="btn" id="reset">♻️ إعادة ضبط كاملة</button></div>
  <div class="panel"><h2>الحسابات</h2><div id="ulist"><p class="mut">جاري التحميل…</p></div></div>
  <div class="panel"><h2>الحساب</h2><p>${esc(U.email)} — مالك</p><button class="btn sec" id="out">تسجيل الخروج</button></div>`;
  $('#w').onchange=e=>setDoc(doc(db,'config','owner'),{wagesOn:e.target.checked},{merge:true}).catch(x=>toast(errAr(x)));
  $('#o').onchange=e=>setDoc(doc(db,'config','public'),{offersOn:e.target.checked},{merge:true}).catch(x=>toast(errAr(x)));
  $('#out').onclick=doLogout;
  $('#wipe').onclick=async()=>{
    if(!confirm('حذف كل المبيعات وحركات المخزون في هذا الفرع نهائياً؟'))return;
    if(!confirm('تأكيد أخير: لا يمكن التراجع. متابعة؟'))return;
    try{const n=await wipeSales();toast('تم الحذف ('+n+')')}catch(e){toast('فشل الحذف: '+errAr(e))}
  };
  $('#reset').onclick=async()=>{
    if(!confirm('إعادة ضبط كاملة:\n• حذف كل المبيعات والحركات\n• تصفير كل كميات المخزون\n• حذف كل الحسابات الأخرى (يبقى حسابك فقط)\nالأسعار والأصناف تبقى. متابعة؟'))return;
    if(!confirm('تأكيد أخير: لا يمكن التراجع. متابعة؟'))return;
    try{await wipeSales();await zeroStock();const n=await deleteOtherUsers();toast('تمت إعادة الضبط، حُذف '+n+' حساب');rSettings()}catch(e){toast('فشلت إعادة الضبط: '+errAr(e))}
  };
  getDocs(collection(db,'users')).then(s=>{
    const el=$('#ulist');if(!el)return;
    const rows=s.docs.map(d=>({id:d.id,...d.data()}));
    el.innerHTML=rows.map(u=>{const br=branches.find(b=>b.id===u.branch);return `<div class="row"><span>${esc(u.email||u.id)}<br><small class="mut">${u.role==='owner'?'مالك':'كاشير'}${br?' — '+esc(br.name):''}</small></span>${u.id===U.uid?'<span class="mut">أنت</span>':`<button class="btn sec" style="padding:4px 10px;font-size:14px" data-du="${u.id}">حذف</button>`}</div>`}).join('')||'<p class="mut">لا يوجد</p>';
    el.querySelectorAll('[data-du]').forEach(b=>b.onclick=()=>{if(!confirm('حذف هذا الحساب؟ لن يستطيع الدخول بعدها.'))return;const bt=writeBatch(db);bt.delete(doc(db,'users',b.dataset.du));bt.commit().then(()=>{toast('تم حذف الحساب');rSettings()}).catch(e=>toast(errAr(e)))});
  }).catch(e=>{const el=$('#ulist');if(el)el.textContent=errAr(e)});
  $('#ab').onclick=()=>{const n=$('#nb').value.trim();if(n)addDoc(collection(db,'branches'),{name:n}).then(()=>toast('تمت إضافة الفرع')).catch(e=>toast(errAr(e)))};
  $('#ac').onclick=async()=>{
    const em=$('#ce').value.trim(),pw=$('#cp').value,bid=$('#cb').value;$('#cm').textContent='';
    try{
      const sec=initializeApp(firebaseConfig,'sec'+Date.now());const sa=getAuth(sec);
      const cred=await createUserWithEmailAndPassword(sa,em,pw);const uid=cred.user.uid;await signOut(sa);
      const role=$('#cr').value;await setDoc(doc(db,'users',uid),role==='owner'?{role,email:em}:{role,email:em,branch:bid});
      toast('تم إنشاء الحساب');$('#ce').value=$('#cp').value='';
    }catch(e){$('#cm').textContent=errAr(e)}
  };
  if(legacy)$('#mig').onclick=async()=>{
    if(!confirm('نقل البيانات القديمة إلى هذا الفرع؟'))return;
    try{
      const L=JSON.parse(legacy);
      for(let i=0;i<L.orders.length;i+=200){const b=writeBatch(db);L.orders.slice(i,i+200).forEach(o=>b.set(doc(collection(db,'branches',BR,'orders')),{t:o.t,items:o.items,delivery:o.delivery||0,total:o.total,by:U.uid}));await b.commit()}
      const b=writeBatch(db);for(const k in L.stock)b.set(doc(db,'branches',BR,'stock',k),{q:L.stock[k]},{merge:true});
      b.set(doc(db,'config','owner'),{costs:L.cost||{},wagesOn:L.wagesOn!==false},{merge:true});await b.commit();
      localStorage.setItem('maestro_v1_migrated',legacy);localStorage.removeItem('maestro_v1');toast('تم النقل');rSettings();
    }catch(e){toast('فشل النقل: '+errAr(e))}
  };
}

init().catch(e=>{document.body.innerHTML='<p style="padding:20px">تعذّر تحميل البيانات. افتح التطبيق عبر خادم (انظر README). '+e+'</p>'});
