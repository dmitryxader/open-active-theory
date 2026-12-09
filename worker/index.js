const CDN = "https://cdn.jsdelivr.net/gh/dmitryxader/open-active-theory@d33f2cb4813ee0e6e4a15eb3bbaef06e8536d076/public";
const RAW = "https://raw.githubusercontent.com/dmitryxader/open-active-theory/d33f2cb4813ee0e6e4a15eb3bbaef06e8536d076/public";
const sessions = new Map();
const rooms = new Map();
const failures = new Map();
const leadAttempts = new Map();
const MAX_UPLOAD = 1200 * 1024;

function response(data, status=200, headers={}) {
  return new Response(JSON.stringify(data), {status, headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store",...headers}});
}
function secureHeaders(headers=new Headers()) {
  headers.set("X-Content-Type-Options","nosniff");
  headers.set("Referrer-Policy","strict-origin-when-cross-origin");
  headers.set("X-Frame-Options","DENY");
  headers.set("Permissions-Policy","camera=(), microphone=(), geolocation=()");
  return headers;
}
function escapeHTML(value) {
  return String(value).replace(/[&<>"]/g, c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
}
function escapeXML(value) {
  return String(value).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;"}[c]));
}
function jsonSafe(value) { return JSON.stringify(value); }
async function getContent(env) {
  const row=await env.DB.prepare("SELECT content_json FROM site_content WHERE id=1").first();
  if(!row?.content_json) throw new Error("WEBCRAFT content is not initialized in D1");
  return JSON.parse(row.content_json);
}
function validLink(value,email=false) {
  if(typeof value!=="string"||value.length>2048) return false;
  if(!value) return true;
  return email ? /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) : /^https:\/\//i.test(value);
}
function safeAsset(value) {
  return typeof value==="string"&&value.length<=2048&&!value.split("/").includes("..")&&
    (/^\/(?:assets|uploads)\/[a-zA-Z0-9_./-]+$/.test(value)||/^https:\/\//i.test(value));
}
function plain(value,max) { return typeof value==="string"&&value.length<=max&&!/[<>]/.test(value); }
function validateContent(data) {
  if(!data||typeof data!=="object"||Array.isArray(data)) throw new Error("Неверный формат данных");
  if(!plain(data.brand,60)||!data.brand.trim()) throw new Error("Название бренда: от 1 до 60 символов");
  if(!plain(data.slogan,240)||!data.slogan.trim()) throw new Error("Описание: от 1 до 240 символов");
  if(!Array.isArray(data.services)||data.services.length>30||data.services.some(x=>!plain(x,100)||!x.trim())) throw new Error("Проверьте список услуг");
  const c=data.contacts||{};
  for(const key of ["max","whatsapp","telegram"]) if(!validLink(c[key]||"")) throw new Error("Ссылки контактов должны начинаться с https://");
  if(!validLink(c.email||"",true)) throw new Error("Некорректный email");
  if(!Array.isArray(data.studies)||data.studies.length<1||data.studies.length>100) throw new Error("В портфолио должно быть от 1 до 100 проектов");
  const slugs=new Set();
  const studies=data.studies.map((item,index)=>{
    if(!item||typeof item!=="object"||Array.isArray(item)||!plain(item.name,100)||!item.name.trim()) throw new Error("У проекта должно быть название");
    if(typeof item.id!=="string"||!/^[a-zA-Z0-9_-]{2,100}$/.test(item.id)) throw new Error("Некорректный ID проекта");
    if(typeof item.slug!=="string"||!/^[a-z0-9-]{2,80}$/.test(item.slug)||slugs.has(item.slug)) throw new Error("Slug проекта должен быть уникальным");
    slugs.add(item.slug);
    if(!plain(item.clientName||"",100)||!plain(item.description,1200)||!plain(item.tags,200)) throw new Error("Проверьте описание, название и теги проекта");
    if(!/^#?[0-9a-f]{6}$/i.test(item.uiColor||"")) throw new Error("Цвет проекта должен быть в формате #RRGGBB");
    if(typeof item.completionDate!=="string"||!Number.isFinite(Date.parse(item.completionDate))) throw new Error("Проверьте дату проекта");
    if(!item.video||!safeAsset(item.video.thumbnail)||!safeAsset(item.video.url)) throw new Error("Укажите корректные URL обложки и медиа проекта");
    if(!item.projectLogo||!safeAsset(item.projectLogo.url)||!Number.isFinite(item.projectLogo.width)||!Number.isFinite(item.projectLogo.height)||item.projectLogo.width<1||item.projectLogo.width>2000||item.projectLogo.height<1||item.projectLogo.height>2000) throw new Error("Укажите корректный логотип и его размеры");
    if(item.projectURL!=="#contact"&&!validLink(item.projectURL||"")) throw new Error("Ссылка проекта должна быть https:// или #contact");
    return {id:item.id,name:item.name.trim(),slug:item.slug,description:item.description,clientName:(item.clientName||data.brand+" / Концепт").trim(),completionDate:item.completionDate,uiColor:item.uiColor,tags:item.tags.trim(),priority:index+1,projectURL:item.projectURL||"#contact",projectLogo:{url:item.projectLogo.url,width:item.projectLogo.width,height:item.projectLogo.height},video:{url:item.video.url,thumbnail:item.video.thumbnail}};
  });
  return {brand:data.brand.trim(),slogan:data.slogan.trim(),contacts:{max:c.max||"",whatsapp:c.whatsapp||"",telegram:c.telegram||"",email:c.email||""},services:data.services.map(x=>x.trim()).filter(Boolean),studies};
}
async function readLimited(request,maxBytes) {
  const declared=Number(request.headers.get("content-length")||0);
  if(declared>maxBytes) return {ok:false};
  if(!request.body) return {ok:true,text:""};
  const reader=request.body.getReader(), chunks=[];
  let total=0;
  while(true) {
    const {done,value}=await reader.read();
    if(done) break;
    total+=value.byteLength;
    if(total>maxBytes) { try { await reader.cancel(); } catch {} return {ok:false}; }
    chunks.push(value);
  }
  const bytes=new Uint8Array(total); let offset=0;
  for(const chunk of chunks) { bytes.set(chunk,offset); offset+=chunk.byteLength; }
  return {ok:true,text:new TextDecoder().decode(bytes)};
}
function allowed(req,expected) {
  const supplied=(req.headers.get("authorization")||"").replace(/^Bearer\s+/i,"");
  if(expected.length<24||supplied.length!==expected.length) return false;
  let diff=0; for(let i=0;i<expected.length;i++) diff|=expected.charCodeAt(i)^supplied.charCodeAt(i);
  return diff===0;
}
function rateAllowed(req) {
  const ip=req.headers.get("CF-Connecting-IP")||"unknown", now=Date.now();
  for(const [key,item] of failures) if(now-item.start>60000) failures.delete(key);
  if(!failures.has(ip)&&failures.size>=5000) failures.delete(failures.keys().next().value);
  let item=failures.get(ip);
  if(!item||now-item.start>60000) { failures.set(ip,{start:now,count:1}); return true; }
  if(item.count>=20) return false;
  item.count++; return true;
}
async function admin(request,env,url) {
  const config=await env.DB.prepare("SELECT token FROM admin_config WHERE id=1").first();
  const expected=config?.token||"";
  if(expected.length<24) return response({error:"Админ API не настроен"},503);
  if(!allowed(request,expected)) { const permitted=rateAllowed(request); return response({error:permitted?"Неверный токен доступа":"Слишком много попыток. Повторите через минуту."},permitted?401:429); }
  failures.delete(request.headers.get("CF-Connecting-IP")||"unknown");
  if(url.pathname==="/api/admin/content"&&request.method==="GET") return response(await getContent(env));
  if(url.pathname==="/api/admin/leads"&&request.method==="GET") {
    const rows=await env.DB.prepare("SELECT id,name,contact,service,budget,message,created_at,status FROM leads ORDER BY created_at DESC LIMIT 100").all();
    return response(rows.results||[]);
  }
  if(url.pathname==="/api/admin/content"&&request.method==="PUT") {
    const body=await readLimited(request,512*1024);
    if(!body.ok) return response({error:"Размер данных сайта превышает 512 КБ"},413);
    let raw; try { raw=JSON.parse(body.text); } catch { return response({error:"Некорректный JSON"},400); }
    let data; try { data=validateContent(raw); } catch(e) { return response({error:e.message},400); }
    await env.DB.prepare("INSERT OR REPLACE INTO site_content (id,content_json,updated_at) VALUES (1,?,?)").bind(JSON.stringify(data),new Date().toISOString()).run();
    return response({ok:true,savedAt:new Date().toISOString()});
  }
  if(url.pathname==="/api/admin/upload"&&request.method==="POST") {
    const raw=await readLimited(request,MAX_UPLOAD*1.5+8192);
    if(!raw.ok) return response({error:"Максимальный размер файла — 1,2 МБ"},413);
    let body; try { body=JSON.parse(raw.text); } catch { return response({error:"Некорректный JSON"},400); }
    if(typeof body.data!=="string"||body.data.length>MAX_UPLOAD*1.5+8||!/^[A-Za-z0-9+/]+={0,2}$/.test(body.data)) return response({error:"Некорректный файл"},400);
    let bytes; try { bytes=Uint8Array.from(atob(body.data),c=>c.charCodeAt(0)); } catch { return response({error:"Некорректный base64"},400); }
    if(!bytes.length||bytes.length>MAX_UPLOAD) return response({error:"Максимальный размер изображения — 1,2 МБ"},413);
    let ext,mime;
    if(bytes.length>=8&&[137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v)){ext="png";mime="image/png";}
    else if(bytes[0]===255&&bytes[1]===216&&bytes[2]===255){ext="jpg";mime="image/jpeg";}
    else if(bytes.length>=12&&String.fromCharCode(...bytes.slice(0,4))==="RIFF"&&String.fromCharCode(...bytes.slice(8,12))==="WEBP"){ext="webp";mime="image/webp";}
    else return response({error:"Поддерживаются только PNG, JPEG и WebP"},415);
    const filename=crypto.randomUUID()+"."+ext;
    await env.DB.prepare("INSERT INTO uploads (filename,mime,body_b64,created_at) VALUES (?,?,?,?)").bind(filename,mime,body.data,new Date().toISOString()).run();
    return response({url:"/uploads/"+filename,mime});
  }
  return response({error:"Метод не поддерживается"},405);
}
function leadAllowed(request) {
  const ip=request.headers.get("CF-Connecting-IP")||"unknown", now=Date.now();
  for(const [key,times] of leadAttempts) {
    const recent=times.filter(t=>now-t<600000);
    if(recent.length) leadAttempts.set(key,recent); else leadAttempts.delete(key);
  }
  if(!leadAttempts.has(ip)&&leadAttempts.size>=5000) leadAttempts.delete(leadAttempts.keys().next().value);
  const recent=leadAttempts.get(ip)||[];
  if(recent.length>=3) return false;
  recent.push(now); leadAttempts.set(ip,recent); return true;
}
function requestPage(services) {
  const options=services.map(x=>'<option>'+escapeHTML(x)+'</option>').join('');
  const html=`<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Заявка — WEBCRAFT</title><style>
  *{box-sizing:border-box}body{margin:0;min-height:100vh;background:#080808;color:#f5f5f5;font:16px/1.5 Arial,sans-serif;padding:28px 16px}.wrap{max-width:680px;margin:4vh auto}.brand{letter-spacing:.18em;font-weight:800;font-size:13px;color:#d9ff65}.panel{margin-top:22px;padding:clamp(20px,5vw,36px);border:1px solid #333;border-radius:18px;background:#111}h1{font-size:clamp(28px,6vw,42px);line-height:1.1;margin:10px 0 12px}p{color:#aaa}.grid{display:grid;grid-template-columns:1fr 1fr;gap:14px}label{display:block;font-size:13px;color:#ccc;margin:0 0 7px}input,select,textarea{width:100%;min-height:48px;border:1px solid #444;border-radius:9px;background:#090909;color:#fff;padding:12px;font:inherit}textarea{min-height:120px;resize:vertical}.wide{grid-column:1/-1}.consent{display:flex;gap:10px;align-items:flex-start;font-size:13px;color:#aaa}.consent input{width:20px;min-height:20px;flex:none;margin:1px 0}.btn{width:100%;min-height:50px;border:0;border-radius:9px;background:#d9ff65;color:#111;font-weight:700;font-size:15px}.btn:disabled{opacity:.55}.status{min-height:24px;color:#d9ff65;font-size:14px}.back{display:inline-block;color:#aaa;text-decoration:none;margin-top:18px}@media(max-width:560px){.grid{grid-template-columns:1fr}.wide{grid-column:auto}.wrap{margin:2vh auto}}
  </style></head><body><main class="wrap"><div class="brand">WEBCRAFT</div><section class="panel"><h1>Расскажите о вашем проекте</h1><p>Опишите задачу — мы свяжемся с вами по указанному контакту.</p><form id="leadForm"><div class="grid"><div><label for="name">Как к вам обращаться *</label><input id="name" name="name" maxlength="80" autocomplete="name" required></div><div><label for="contact">Телефон, мессенджер или email *</label><input id="contact" name="contact" maxlength="160" autocomplete="tel" required></div><div><label for="service">Что нужно сделать?</label><select id="service" name="service"><option value="">Пока не определился</option>${options}</select></div><div><label for="budget">Планируемый бюджет</label><select id="budget" name="budget"><option value="">Не определён</option><option>До 50 000 ₽</option><option>50 000–100 000 ₽</option><option>100 000–300 000 ₽</option><option>От 300 000 ₽</option></select></div><div class="wide"><label for="message">Кратко о задаче</label><textarea id="message" name="message" maxlength="2000" placeholder="Какой сайт нужен, какие функции и сроки?"></textarea></div><div style="position:absolute;left:-10000px" aria-hidden="true"><label for="website">Website</label><input id="website" name="website" tabindex="-1" autocomplete="off"></div><label class="consent wide"><input type="checkbox" required><span>Согласен(на) на обработку указанных данных для ответа на мою заявку.</span></label><div class="wide"><button class="btn" id="send" type="submit">Отправить заявку</button><div class="status" id="status" role="status" aria-live="polite"></div></div></div></form></section><a class="back" href="/">← Вернуться на сайт</a></main><script>
  const form=document.getElementById('leadForm'),button=document.getElementById('send'),status=document.getElementById('status');
  form.addEventListener('submit',async e=>{e.preventDefault();button.disabled=true;status.textContent='Отправляем…';const data=Object.fromEntries(new FormData(form).entries());try{const r=await fetch('/api/leads',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});const result=await r.json();if(!r.ok)throw new Error(result.error||'Не удалось отправить заявку');form.reset();status.textContent='Заявка отправлена. Спасибо!';}catch(err){status.textContent=err.message;}finally{button.disabled=false;}});
  </script></body></html>`;
  return new Response(html,{headers:secureHeaders(new Headers({"content-type":"text/html; charset=utf-8","cache-control":"no-store"}))});
}
async function submitLead(request,env) {
  if(!leadAllowed(request)) return response({error:"Слишком много заявок. Попробуйте позже."},429);
  const raw=await readLimited(request,8*1024);
  if(!raw.ok) return response({error:"Заявка слишком большая"},413);
  let d; try{d=JSON.parse(raw.text)}catch{return response({error:"Некорректный запрос"},400)}
  if(!d||typeof d!=="object"||Array.isArray(d)) return response({error:"Некорректная заявка"},400);
  if(typeof d.website==="string"&&d.website.trim()) return response({ok:true});
  const name=typeof d.name==="string"?d.name.trim():"";
  const contact=typeof d.contact==="string"?d.contact.trim():"";
  const service=typeof d.service==="string"?d.service.trim():"";
  const budget=typeof d.budget==="string"?d.budget.trim():"";
  const message=typeof d.message==="string"?d.message.trim():"";
  if(!name||name.length>80||/[<>]/.test(name)) return response({error:"Укажите имя (до 80 символов)"},400);
  if(!contact||contact.length>160||/[<>]/.test(contact)) return response({error:"Укажите контакт для связи"},400);
  if(service.length>100||budget.length>80||message.length>2000||/[<>]/.test(service+budget+message)) return response({error:"Проверьте поля заявки"},400);
  const id=crypto.randomUUID(),created=new Date().toISOString();
  await env.DB.prepare("INSERT INTO leads (id,name,contact,service,budget,message,created_at,status) VALUES (?,?,?,?,?,?,?,?)").bind(id,name,contact,service,budget,message,created,"new").run();
  return response({ok:true,id});
}
async function dynamic(request,env,url) {
  const content=await getContent(env);
  const p=url.pathname;
  if(p==="/remote/cms/projects-dev.json"||p==="/remote/cms/projects-latest.json") return response(content.studies,200,{"cache-control":"public, max-age=60"});
  if(p==="/remote/cms/metadata-dev.json"||p==="/remote/cms/metadata-latest.json") {
    const social={url:"/assets/daily/hero.jpg"};
    return response({title:content.brand,description:content.slogan,ogImage:social,twitterImage:social});
  }
  if(p==="/remote/cms/services-dev.json"||p==="/remote/cms/services-latest.json") return response(content.services);
  if(p==="/remote/cms/contact-dev.json"||p==="/remote/cms/contact-latest.json") {
    const c=content.contacts, links=[["MAX",c.max],["WhatsApp",c.whatsapp],["Telegram",c.telegram],["Email",c.email?"mailto:"+c.email:""]].filter(x=>x[1]);
    return response({links:links.length?links.map(x=>({title:x[0],url:x[1]})):[{title:"WEBCRAFT",url:"#contact"}]});
  }
  if(p==="/assets/daily/wordmark.svg") {
    const svg='<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200" viewBox="0 0 400 200"><rect width="400" height="200" fill="none"/><text x="200" y="112" text-anchor="middle" fill="#fff" font-family="Arial,sans-serif" font-size="42" font-weight="700" letter-spacing="3">'+escapeXML(content.brand)+'</text></svg>';
    return new Response(svg,{headers:{"content-type":"image/svg+xml","cache-control":"no-store"}});
  }
  if(p==="/assets/data/uil.json"||p==="/assets/data/uil.1780406240914.json") {
    const file=await staticAsset(request,p);
    if(!file.ok) return file;
    let uil; try { uil=await file.json(); } catch { return file; }
    const transliteration={А:"A",Б:"B",В:"V",Г:"G",Д:"D",Е:"E",Ё:"E",Ж:"ZH",З:"Z",И:"I",Й:"I",К:"K",Л:"L",М:"M",Н:"N",О:"O",П:"P",Р:"R",С:"S",Т:"T",У:"U",Ф:"F",Х:"H",Ц:"TS",Ч:"CH",Ш:"SH",Щ:"SHCH",Ъ:"",Ы:"Y",Ь:"",Э:"E",Ю:"YU",Я:"YA"};
    const latin=v=>String(v).toUpperCase().replace(/[А-ЯЁ]/g,ch=>transliteration[ch]??ch).replace(/[^A-Z0-9 &.-]/g,"");
    uil.INPUT_Element_3_About_text3d_text=latin(content.brand);
    uil.INPUT_Element_4_About_text3d_text=latin(content.brand)+"\n"+latin(content.slogan);
    uil.INPUT_Element_20_CleanRoom_text3d_text=content.services.map(latin).join("\n");
    return response(uil,200,{"cache-control":"no-store"});
  }
  if(p==="/assets/js/app.1780406240914.js") {
    const file=await staticAsset(request,p); if(!file.ok) return file;
    let script=await file.text();
    const loaderFixes=[
      ['let timeout=Timer.create(timedOut,AssetLoader.TIMEOUT,path);','let settled=false,timeout=Timer.create(timedOut,AssetLoader.TIMEOUT,path);'],
      ['function loaded(){timeout&&clearTimeout(timeout),increment(),_assets.length&&loadAsset()}','function loaded(){if(settled)return;settled=true;timeout&&clearTimeout(timeout),increment(),_assets.length&&loadAsset()}'],
      ['function timedOut(path){console.warn("Asset timed out",path)}','function timedOut(path){console.warn("Asset timed out",path);loaded()}']
    ];
    for(const [before,after] of loaderFixes){
      if(!script.includes(before)) return new Response("Не удалось применить исправление загрузчика: исходный код изменился.",{status:502});
      script=script.replace(before,after);
    }
    const moduleLoaderBefore="src=Assets.getPath(src);let s=document.createElement(\"link\");return s.href=src,s.rel=\"preload\",s.as=\"script\",document.head.appendChild(s),s=document.createElement(\"script\"),s.src=src,s.async=!0,document.head.appendChild(s),AssetLoader.waitForLib(\"_MODULES_\").then((_=>_this.trigger(1)))";
    const moduleLoaderAfter="src=\"/\"+src.replace(/^\\/+/, \"\");let link=document.createElement(\"link\");link.href=src;link.rel=\"preload\";link.as=\"script\";document.head.appendChild(link);let script=document.createElement(\"script\");script.src=src;script.async=!0;let settled=false,timer=setTimeout(()=>{if(settled)return;console.warn(\"Modules load timed out\",src);window._MODULES_=true;settled=true;_this.trigger(1)},10000);const finish=()=>{if(settled)return;settled=true;clearTimeout(timer);window._MODULES_=true;_this.trigger(1)};script.onload=finish;script.onerror=()=>{console.warn(\"Modules load failed\",src);finish()};document.head.appendChild(script);return script";
    if(!script.includes(moduleLoaderBefore)) return new Response("Не удалось подготовить загрузчик модулей.",{status:502});
    script=script.replace(moduleLoaderBefore,moduleLoaderAfter);
    const scrollLayoutBefore="_views.forEach((async view=>{let layout=view.__scrollElement;layout.ready&&await layout.ready(),layout.css({top:_totalHeight}),view.start=_totalHeight,layout.start=_totalHeight;let height=layout.div.getBoundingClientRect().height;view.height=height,layout.height=height,_totalHeight+=height,view.end=view.start+view.height,layout.parallax&&layout.willChange(\"transform\")}));";
    const scrollLayoutAfter="for(const view of _views){let layout=view.__scrollElement;layout.ready&&await layout.ready();layout.css({top:_totalHeight});view.start=_totalHeight;layout.start=_totalHeight;let height=layout.div.getBoundingClientRect().height;view.height=height;layout.height=height;_totalHeight+=height;view.end=view.start+view.height;layout.parallax&&layout.willChange(\"transform\")}";
    if(!script.includes(scrollLayoutBefore)) return new Response("Не удалось исправить расчёт прокрутки.",{status:502});
    script=script.replace(scrollLayoutBefore,scrollLayoutAfter);
    const c=content.contacts;
    const summary=[["MAX",c.max],["WHATSAPP",c.whatsapp],["TELEGRAM",c.telegram],["EMAIL",c.email]].filter(x=>x[1]).map(x=>x[0]).join(" · ")||"ОСТАВИТЬ ЗАЯВКУ";
    script=script.replaceAll(jsonSafe("CONTACTS COMING SOON"),jsonSafe(summary)).replaceAll(jsonSafe("MAX · WHATSAPP · TELEGRAM — CONTACTS COMING SOON"),jsonSafe(summary));
    const defaults={brand:"WEBCRAFT",slogan:"Сайты любой сложности. Дизайн, разработка и цифровые решения."};
    script=script.replaceAll(jsonSafe(defaults.brand+". "+defaults.slogan+" We design and build websites and digital products for businesses in Russia."),jsonSafe(content.brand+". "+content.slogan+" We design and build websites and digital products for businesses in Russia."));
    const replacements={"https://webcraft.invalid/max":c.max||"#contact","https://webcraft.invalid/whatsapp":c.whatsapp||"#contact","https://webcraft.invalid/telegram":c.telegram||"#contact","https://webcraft.invalid/email":c.email?"mailto:"+c.email:"#contact"};
    for(const [from,to] of Object.entries(replacements)) script=script.replaceAll(jsonSafe(from),jsonSafe(to));
    const russianUI=[
      ["Find a design study...","Найти проект по названию или услуге"],
      ["Close Image","Закрыть изображение"],
      ["Open fullscreen image","Открыть изображение на весь экран"],
      ["Contact WEBCRAFT","Связаться с WEBCRAFT"],
      ["MAX · WHATSAPP · TELEGRAM — CONTACTS COMING SOON","Оставьте заявку через форму на сайте"]
    ];
    for(const [from,to] of russianUI) script=script.replaceAll(jsonSafe(from),jsonSafe(to));
    return new Response(script,{headers:secureHeaders(new Headers({"content-type":"text/javascript; charset=utf-8","cache-control":"no-store"}))});
  }
  return null;
}
async function fetchStaticOrigin(base,target,headers) {
  try {
    return await fetch(base+target,{headers,cf:{cacheTtl:3600,cacheEverything:true},signal:AbortSignal.timeout(10000)});
  } catch {
    return null;
  }
}
async function fetchStaticFile(target,headers) {
  let upstream=await fetchStaticOrigin(CDN,target,headers);
  if(!upstream||[403,404,429].includes(upstream.status)||upstream.status>=500) {
    const fallback=await fetchStaticOrigin(RAW,target,headers);
    if(fallback) upstream=fallback;
  }
  return upstream;
}
async function staticAsset(request,path) {
  const safe=path.split("/").filter(Boolean);
  if(safe.includes("..")||safe.some(x=>x.startsWith("."))) return new Response("Forbidden",{status:403});
  let target=path==="/"||path==="/index.html"?"/index.html":path;
  if(target==="/admin"||target==="/admin/") target="/admin/index.html";
  const headers=new Headers(); if(request.headers.has("range")) headers.set("range",request.headers.get("range"));
  let upstream=await fetchStaticFile(target,headers);
  if(upstream?.status===404&&!target.includes(".")&&!target.startsWith("/assets/")&&!target.startsWith("/remote/")) {
    upstream=await fetchStaticFile("/index.html",new Headers());
  }
  if(!upstream) return new Response("Не удалось получить статический файл с CDN или GitHub. Повторите запрос позже.",{status:502,headers:{"content-type":"text/plain; charset=utf-8","cache-control":"no-store"}});
  const out=new Headers(upstream.headers); secureHeaders(out);
  out.set("cache-control",target.endsWith(".html")?"no-cache":"public, max-age=31536000, immutable");
  if(target.startsWith("/admin")) out.set("X-Robots-Tag","noindex, nofollow");
  let body=upstream.body;
  if(target==="/index.html"&&upstream.ok) {
    const html=await upstream.text();
    const marker="window._ENV_='production';";
    if(!html.includes(marker)) return new Response("Не удалось подготовить ускоренную загрузку страницы.",{status:502});
    body=html.replace(marker,marker+"window.HYDRA_ASSETS_CDN="+JSON.stringify(CDN+"/")+";");
  }
  return new Response(body,{status:upstream.status,headers:out});
}
async function uploadAsset(env,filename) {
  if(!/^[a-f0-9-]{36}\.(png|jpg|webp)$/.test(filename)) return response({error:"Forbidden"},403);
  const row=await env.DB.prepare("SELECT mime,body_b64 FROM uploads WHERE filename=?").bind(filename).first();
  if(!row) return response({error:"Resource not found"},404);
  const bytes=Uint8Array.from(atob(row.body_b64),c=>c.charCodeAt(0));
  return new Response(bytes,{headers:{"content-type":row.mime,"cache-control":"public, max-age=31536000, immutable","x-content-type-options":"nosniff"}});
}
async function assistant(request,env,url) {
  const raw=await readLimited(request,8*1024);
  if(!raw.ok) return response({error:"Запрос превышает 8 КБ"},413);
  let data; try { data=JSON.parse(raw.text); } catch { return response({error:"Некорректный JSON"},400); }
  if(!data||typeof data!=="object"||Array.isArray(data)) return response({error:"Неверный формат запроса"},400);
  const now=Date.now(); for(const [id,t] of sessions) if(now-t.updatedAt>3600000) sessions.delete(id);
  const action=url.pathname.split("/").pop();
  if(action==="createThread") {
    if(sessions.size>=1000) return response({error:"Слишком много активных сессий"},503);
    const id=crypto.randomUUID(); sessions.set(id,{query:"",project:null,updatedAt:now}); return response({id});
  }
  const t=sessions.get(data.threadId); if(!t) return response({error:"Unknown thread"},404);
  t.updatedAt=now;
  if(action==="createMessage") {
    if(typeof data.content!=="string"||data.content.length>500) return response({error:"Запрос должен содержать не более 500 символов"},400);
    t.query=data.content.trim(); return response({message:t.query});
  }
  if(action==="createRun") {
    const content=await getContent(env), query=t.query.toLowerCase();
    const terms=query.match(/[a-zа-яё0-9]+/gi)?.filter(x=>x.length>2&&!["для","или","это","как","мне","нужен","нужна","нужно","сайт","сайты","покажи","есть"].includes(x))||[];
    const ranked=content.studies.map(project=>{const fields=(project.name+" "+project.clientName+" "+project.tags+" "+project.description).toLowerCase();return {project,score:terms.reduce((n,term)=>n+(fields.includes(term)?(project.name.toLowerCase().includes(term)?5:1):0),0)};}).sort((a,b)=>b.score-a.score||a.project.priority-b.project.priority);
    t.project=ranked[0]?.project||content.studies[0]; return response({slug:t.project.slug});
  }
  if(action==="listMessage") return response({text:t.project?.description||"Посмотрите демонстрационные концепты WEBCRAFT."});
  return response({error:"Unsupported operation"},404);
}
function wsSend(ws,event,data={}) { try { ws.send(JSON.stringify({...data,_evt:event})); } catch {} }
function leave(ws) {
  const room=ws._room; if(!room) return;
  room.members.delete(ws);
  for(const m of room.members) wsSend(m,"player_disconnect",{gcID:ws._id});
  if(room.host===ws._id&&room.members.size){const next=room.members.values().next().value;room.host=next._id;wsSend(next,"become_host");}
  if(!room.members.size) rooms.delete(room.id);
  ws._room=null;
}
function websocket(request) {
  const origin=request.headers.get("origin");
  if(origin&&new URL(origin).host!==new URL(request.url).host) return new Response("Origin not allowed",{status:403});
  const pair=new WebSocketPair(), client=pair[0], server=pair[1]; server.accept();
  server._id=crypto.randomUUID(); let windowStart=Date.now(),count=0;
  server.addEventListener("message",event=>{
    if(Date.now()-windowStart>10000){windowStart=Date.now();count=0;}
    if(++count>1200){server.close(1008,"Rate limit exceeded");return;}
    if(event.data==="ping"){server.send("pong");return;}
    if(typeof event.data==="string") {
      if(new TextEncoder().encode(event.data).byteLength>64*1024){server.close(1009,"Message too large");return;}
    } else {
      const binarySize=event.data instanceof ArrayBuffer?event.data.byteLength:
        ArrayBuffer.isView(event.data)?event.data.byteLength:0;
      if(binarySize>64*1024){server.close(1009,"Message too large");return;}
      return;
    }
    try {
      if(event.data.startsWith("binary:")){if(server._room)for(const m of server._room.members)if(m.readyState===1)m.send(event.data.slice(7));return;}
      const d=JSON.parse(event.data),e=d._evt;
      if(e==="findAny"){
        const type=typeof d.type==="string"&&/^[a-zA-Z0-9_-]{1,48}$/.test(d.type)?d.type:""; if(!type){wsSend(server,"findAny_response",{id:null,success:false});return;}
        let room=!d.forceNewRoom&&[...rooms.values()].find(r=>r.type===type&&r.members.size<2);
        if(!room){if(rooms.size>=1000){wsSend(server,"findAny_response",{id:null,success:false});return;}room={id:type+"/"+crypto.randomUUID(),type,members:new Set(),host:null};rooms.set(room.id,room);}
        wsSend(server,"findAny_response",{id:room.id});return;
      }
      if(e==="join"||e==="watch"){
        if(typeof d.id!=="string"||d.id.length>160){wsSend(server,e+"_response",{success:false});return;}
        leave(server); let room=rooms.get(d.id);
        if(!room&&rooms.size>=1000){wsSend(server,e+"_response",{success:false});return;}
        if(!room){room={id:d.id,type:d.id.split("/")[0],members:new Set(),host:null};rooms.set(room.id,room);}
        if(room.members.size>=2){wsSend(server,e+"_response",{success:false});return;}
        const previous=[...room.members]; server.user=d.user||{};server._room=room;room.members.add(server);room.host=room.host||server._id;
        wsSend(server,e+"_response",{success:true,myID:server._id,host:room.host===server._id,players:[...room.members].map(m=>({id:m._id,data:m.user||{}}))});
        for(const m of previous)wsSend(m,"open_connection",{gcID:server._id,data:server.user});return;
      }
      if(e==="leave"){leave(server);wsSend(server,"leave_response",{success:true});return;}
      if(e==="update_user_data"){server.user=d.data||{};for(const m of server._room?.members||[])if(m!==server)wsSend(m,"update_user_data",{data:{gcID:server._id,data:server.user}});return;}
      if(e==="request_state"&&server._room){wsSend(server,"rebroadcast_players",{data:[...server._room.members].map(m=>({id:m._id,data:m.user||{}}))});return;}
      if(e==="roomCount"){wsSend(server,"roomCount_response",{count:rooms.get(d.roomId)?.members.size||0});return;}
      if(["pin","unpin","broadcast","server_data","start_game","end_game"].includes(e))for(const m of server._room?.members||[])wsSend(m,e,d);
    } catch { wsSend(server,"protocol_error",{message:"Invalid message"}); }
  });
  server.addEventListener("close",()=>leave(server));server.addEventListener("error",()=>leave(server));
  return new Response(null,{status:101,webSocket:client});
}
export default {
  async fetch(request,env,ctx) {
    const url=new URL(request.url), p=url.pathname;
    try {
      if(p==="/unsupported.html") return new Response("<!doctype html>\n<html lang=\"ru\">\n<head>\n  <meta charset=\"utf-8\">\n  <meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n  <meta name=\"robots\" content=\"noindex,nofollow\">\n  <meta name=\"theme-color\" content=\"#080808\">\n  <title>WEBCRAFT — требуется WebGL 2.0</title>\n  <style>\n    *{box-sizing:border-box}\n    body{margin:0;min-height:100vh;padding:28px 18px;display:grid;place-items:center;background:#080808;color:#f5f5f5;font:16px/1.6 Arial,sans-serif}\n    main{width:min(100%,660px);padding:clamp(22px,5vw,42px);border:1px solid #333;border-radius:18px;background:#111}\n    .brand{color:#d9ff65;font-size:13px;font-weight:800;letter-spacing:.2em}\n    h1{font-size:clamp(28px,6vw,42px);line-height:1.12;margin:18px 0}\n    p{color:#bbb}\n    li{margin:8px 0;color:#ccc}\n    a{color:#d9ff65}\n    .button{display:inline-flex;align-items:center;justify-content:center;min-height:48px;margin-top:12px;padding:0 20px;border-radius:8px;background:#d9ff65;color:#111;text-decoration:none;font-weight:700}\n  </style>\n</head>\n<body>\n  <main>\n    <div class=\"brand\">WEBCRAFT</div>\n    <h1>Для этой страницы нужен WebGL 2.0</h1>\n    <p>Браузер или устройство не смогли запустить графический движок сайта. Это не ошибка вашей учётной записи.</p>\n    <p>Попробуйте:</p>\n    <ul>\n      <li>открыть сайт в последней версии Google Chrome;</li>\n      <li>включить аппаратное ускорение, если настройка доступна;</li>\n      <li>обновить браузер и перезапустить его;</li>\n      <li>проверить сайт на устройстве с поддержкой WebGL 2.0.</li>\n    </ul>\n    <p>Вы можете оставить заявку, даже если графическая презентация не запускается.</p>\n    <a class=\"button\" href=\"/request/\">Оставить заявку</a>\n    <p><a href=\"/\">Попробовать открыть сайт ещё раз</a></p>\n  </main>\n</body>\n</html>\n",{headers:secureHeaders(new Headers({"content-type":"text/html; charset=utf-8","cache-control":"no-store"}))});
      if(p==="/assets/js/modules.1780406240914.js"||p==="/assets/js/es5-modules.1780406240914.js") return new Response("window._MODULES_ = true;",{headers:{"content-type":"text/javascript; charset=utf-8","cache-control":"no-store"}});
      if(p==="/") return Response.redirect(new URL("/index.html",url),302);
      if(p==="/__health") return response({ok:true,storage:"cloudflare-d1",assets:"jsdelivr-github",uploads:"cloudflare-d1"});
      if(p==="/api/leads"&&request.method==="POST") return submitLead(request,env);
      if(p.startsWith("/api/admin/")) return admin(request,env,url);
      if((p==="/request"||p==="/request/")&&request.method==="GET") return requestPage((await getContent(env)).services);
      if(p.startsWith("/api/assistant/")&&request.method==="POST") return assistant(request,env,url);
      if(p==="/ws"&&request.headers.get("upgrade")==="websocket") return websocket(request);
      if(p.startsWith("/uploads/")) return uploadAsset(env,p.slice("/uploads/".length));
      if(p==="/remote/cms/projects-dev.json"||p==="/remote/cms/projects-latest.json"||p==="/remote/cms/metadata-dev.json"||p==="/remote/cms/metadata-latest.json"||p==="/remote/cms/contact-dev.json"||p==="/remote/cms/contact-latest.json"||p==="/remote/cms/services-dev.json"||p==="/remote/cms/services-latest.json"||p==="/assets/data/uil.json"||p==="/assets/data/uil.1780406240914.json"||p==="/assets/daily/wordmark.svg"||p==="/assets/js/app.1780406240914.js") {
        const res=await dynamic(request,env,url); if(res) return res;
      }
      if(p==="/"||p==="/index.html") {
        const content=await getContent(env), base=await staticAsset(request,"/index.html");
        if(!base.ok) return base;
        let html=await base.text();
        html=html.replaceAll("WEBCRAFT",escapeHTML(content.brand)).replaceAll("Сайты любой сложности. Дизайн, разработка и цифровые решения.",escapeHTML(content.slogan));
        const hint='<div aria-label="Как пользоваться сайтом" style="position:fixed;z-index:999998;left:22px;bottom:27px;max-width:340px;padding:10px 13px;border:1px solid #ffffff26;border-radius:8px;background:#080808b8;color:#ddd;font:12px/1.5 Arial,sans-serif;pointer-events:none">Прокрутка — разделы · Перетаскивание монограммы — вращение · Нажмите проект — подробности</div>';
        const cta='<a href="/request/" aria-label="Оставить заявку" style="position:fixed;z-index:999999;right:22px;bottom:22px;display:inline-flex;align-items:center;justify-content:center;min-height:48px;padding:0 22px;border-radius:8px;background:#d9ff65;color:#111;text-decoration:none;font:700 14px Arial,sans-serif;box-shadow:0 4px 24px #0008">Оставить заявку</a>';
        html=html.replace("</body>",hint+cta+'<style>@media(max-width:600px){#webcraft-hint{left:12px;right:12px;bottom:78px;max-width:none}}</style></body>').replace('<div aria-label="Как пользоваться сайтом"','<div id="webcraft-hint" aria-label="Как пользоваться сайтом"');
        return new Response(html,{headers:secureHeaders(new Headers({"content-type":"text/html; charset=utf-8","cache-control":"no-store"}))});
      }
      return staticAsset(request,p);
    } catch(e) {
      return response({error:"Internal server error",detail:env.ENVIRONMENT==="development"?e.message:undefined},500);
    }
  }
};
