import { DurableObject } from "cloudflare:workers";
export class Store extends DurableObject {
 constructor(ctx,env){super(ctx,env);this.sql=ctx.storage.sql;this.sql.exec("CREATE TABLE IF NOT EXISTS sites(id TEXT PRIMARY KEY,token TEXT,html TEXT,live INTEGER DEFAULT 0,updated TEXT,owner_email TEXT DEFAULT '',title TEXT DEFAULT 'Untitled project',slug TEXT,custom_domain TEXT DEFAULT '')");this.sql.exec("CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY,name TEXT,email TEXT,business TEXT,service TEXT,message TEXT,read INTEGER DEFAULT 0,created TEXT)");for(const q of ["ALTER TABLE sites ADD COLUMN owner_email TEXT DEFAULT ''","ALTER TABLE sites ADD COLUMN title TEXT DEFAULT 'Untitled project'","ALTER TABLE sites ADD COLUMN slug TEXT","ALTER TABLE sites ADD COLUMN custom_domain TEXT DEFAULT ''"])try{this.sql.exec(q)}catch{}}
 query(q,...a){return this.sql.exec(q,...a).toArray()}
}
const json=(v,s=200)=>Response.json(v,{status:s}),fail=(e,s=400)=>json({success:false,error:e},s),esc=v=>String(v==null?"":v).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])),now=()=>new Date().toISOString(),txt=(b,k,n)=>typeof b[k]==="string"?b[k].trim().slice(0,n):"";
export default {async fetch(req,env){
 const url=new URL(req.url),p=url.pathname,post=req.method==="POST",db=()=>env.STORE.get(env.STORE.idFromName("novent-main")),limit=async k=>!(await env.LIMITER.limit({key:k+":"+(req.headers.get("CF-Connecting-IP")||"unknown")})).success;
 try{
 if(post&&req.headers.get("Origin")&&req.headers.get("Origin")!==url.origin)return fail("Request origin not allowed.",403);
 if(p.startsWith("/admin"))return admin(req,env,url,db,limit);
 if(p.startsWith("/novant/")||p.startsWith("/s/")){const key=decodeURIComponent(p.startsWith("/novant/")?p.slice(8):p.slice(3)),[s]=await db().query("SELECT html FROM sites WHERE (slug=? OR id=?) AND live=1",key,key);return s?new Response(s.html,{headers:{"Content-Type":"text/html;charset=utf-8","Content-Security-Policy":"sandbox allow-scripts allow-forms allow-popups","Cache-Control":"no-store"}}):new Response("This NOVENT project is not published yet.",{status:404})}
 if(!p.startsWith("/api/"))return env.ASSETS.fetch(req);
 if(!post)return fail("POST requests only.",405);if(await limit(p))return fail("Too many requests. Try again shortly.",429);
 const b=await req.json().catch(()=>({}));
 if(p==="/api/generate"){
 const prompt=txt(b,"prompt",5000);
 if(!prompt)return fail("Describe the website you want.");
 const apiKey=env.GEMINI_API_KEY;
 if(!apiKey)return fail("Gemini is not configured on this Worker. Add GEMINI_API_KEY as a Secret in this Worker’s Settings → Variables and Secrets.",503);
 const model=String(env.GEMINI_MODEL||"gemini-3.5-flash-lite").trim();
 const system="You are NOVENT AI, an expert web design agency and senior front-end engineer. Create a complete, polished, distinctive, production-quality website from the user's brief. Return ONLY a complete HTML document beginning with <!doctype html> and ending with </html>; no Markdown fences or explanation. DESIGN: create a strong visual identity tailored to the business, deliberate colour palette, premium typography, generous spacing, refined cards, subtle motion, strong hero, clear hierarchy, excellent responsive mobile layout and accessible contrast. CONTENT: write realistic, specific copy; include all relevant pages/sections requested, useful navigation, calls to action, services/products, about, contact and footer as appropriate. NAVIGATION: build this as one self-contained multi-section website; every internal link MUST use hash anchors to IDs that exist in the document (for example #home, #about, #services, #contact). Never use relative URLs such as /services, /about, /contact or links to the NOVENT host. Add working mobile menu behavior and smooth scrolling. FUNCTIONALITY: implement interactions in vanilla JavaScript; no dead buttons, no fake payment/booking integrations, no external JS frameworks or CSS libraries. Contact forms must clearly say they are a demo form and show a local success message without claiming to send data. IMAGES: use attractive image placeholders made with CSS gradients and layouts, or safe images from images.unsplash.com with descriptive photo query parameters; do not invent local asset paths. TECHNICAL: include all CSS and JS inline, semantic HTML, responsive breakpoints, keyboard-friendly controls, SEO title and description. Avoid lorem ipsum and generic template filler. Return the full document only.";
 let response;
 try{
  response=await fetch("https://generativelanguage.googleapis.com/v1beta/models/"+encodeURIComponent(model)+":generateContent",{
   method:"POST",
   headers:{"Content-Type":"application/json","x-goog-api-key":apiKey},
   body:JSON.stringify({
    systemInstruction:{parts:[{text:system}]},
    contents:[{role:"user",parts:[{text:"Create this website brief as a complete website. Business brief:\n"+prompt}]}],
    generationConfig:{temperature:0.65,topP:0.9,maxOutputTokens:16384}
   }),
   signal:AbortSignal.timeout(90000)
  });
 }catch(e){
  console.error("Gemini network/timeout error",String(e));
  return fail("NOVENT AI could not reach Gemini. Please try again in a moment.",503);
 }
 const payload=await response.json().catch(()=>null);
 if(!response.ok){
  const googleMessage=payload?.error?.message||"Gemini request failed.";
  console.error("Gemini API error",response.status,googleMessage);
  if(response.status===400||response.status===401)return fail("Gemini rejected the request or API key. Check that the Cloudflare secret contains a valid Gemini API key.",502);
  if(response.status===403)return fail("Gemini access was denied. Check the API key's project restrictions and Gemini API access.",502);
  if(response.status===404)return fail("The configured Gemini model was not found. Check GEMINI_MODEL in Worker variables.",502);
  if(response.status===429)return fail("Gemini's request or usage limit has been reached. Check your Google AI Studio usage and try again later.",429);
  return fail("Gemini is temporarily unavailable. Please try again later.",503);
 }
 const parts=payload?.candidates?.[0]?.content?.parts||[];
 let raw=parts.map(part=>typeof part.text==="string"?part.text:"").join("\n").trim();
 const stripFences=(value)=>value.replace(/^```(?:html)?\s*/i,"").replace(/\s*```$/,"").trim();
 let website=stripFences(raw);
 if(!/<html\b/i.test(website)||!/<\/html>/i.test(website)){
  const finishReason=payload?.candidates?.[0]?.finishReason||"UNKNOWN";
  console.warn("Gemini output incomplete; attempting continuation",finishReason);
  try{
   const continuation=await fetch("https://generativelanguage.googleapis.com/v1beta/models/"+encodeURIComponent(model)+":generateContent",{
    method:"POST",
    headers:{"Content-Type":"application/json","x-goog-api-key":apiKey},
    body:JSON.stringify({
     contents:[
      {role:"user",parts:[{text:"Create a complete, concise, polished, responsive single-file HTML website for this brief: "+prompt}]},
      {role:"model",parts:[{text:raw}]},
      {role:"user",parts:[{text:"Continue exactly from where you stopped. Output only the remaining HTML source, no Markdown fences or explanation. Finish all open tags, include the closing body and html tags. Do not restart the document."}]}
     ],
     generationConfig:{temperature:0.45,maxOutputTokens:16384}
    }),
    signal:AbortSignal.timeout(90000)
   });
   const continued=await continuation.json().catch(()=>null);
   if(continuation.ok){
    const extra=(continued?.candidates?.[0]?.content?.parts||[]).map(part=>typeof part.text==="string"?part.text:"").join("\n").trim();
    raw=raw+"\n"+extra;
    website=stripFences(raw);
   }else console.error("Gemini continuation failed",continuation.status,continued?.error?.message||"");
  }catch(e){console.error("Gemini continuation request failed",String(e));}
 }
 if(!/<html\b/i.test(website)||!/<\/html>/i.test(website)){
  console.error("Gemini returned incomplete HTML after continuation",payload?.candidates?.[0]?.finishReason||"UNKNOWN");
  return fail("Gemini stopped before finishing the website. Try generating again.",502);
 }
 const fixLinks=(html)=>html.replace(/href="(?!https?:|mailto:|tel:|#|javascript:|data:)([^"]+)"/gi,(_m,target)=>{const clean=target.trim().replace(/^\.\//,"").replace(/^\//,"").replace(/\.html?$/i,"").replace(/\/$/,"");const slug=clean.split("/").filter(Boolean).pop()||"home";return 'href="#'+slug+'"';}).replace(/href='(?!https?:|mailto:|tel:|#|javascript:|data:)([^']+)'/gi,(_m,target)=>{const clean=target.trim().replace(/^\.\//,"").replace(/^\//,"").replace(/\.html?$/i,"").replace(/\/$/,"");const slug=clean.split("/").filter(Boolean).pop()||"home";return "href='#"+slug+"'";}).replace(/target="_top"/gi,'target="_self"').replace(/target='_top'/gi,"target='_self'");
 return json({success:true,website:fixLinks(website),provider:"Gemini",model});
 }
 if(p==="/api/image"){
 const prompt=txt(b,"prompt",1200);if(!prompt)return fail("Describe the image you want.");
 try{const r=await env.AI.run("@cf/black-forest-labs/flux-2-klein-4b",{prompt:"Premium website hero/editorial image, high quality, no text, no watermark. "+prompt,width:1024,height:768});const raw=r&&(r.image||r.data);if(!raw)return fail("Image model returned no image.",502);let base64;if(typeof raw==="string")base64=raw;else{const bytes=raw instanceof Uint8Array?raw:new Uint8Array(raw);let bin="";for(let i=0;i<bytes.length;i+=32768)bin+=String.fromCharCode(...bytes.subarray(i,i+32768));base64=btoa(bin)}return json({success:true,image:"data:image/png;base64,"+base64})}catch(e){console.error("FLUX image error",e);return fail("AI image generation is unavailable. Check that FLUX is enabled for this account.",503)}
 }
 if(p==="/api/publish"){
 const html=txt(b,"html",3000000),email=txt(b,"email",200).toLowerCase(),title=txt(b,"title",100)||"Untitled project",publish=b.publish===true;
 const slug=txt(b,"publishName",60).toLowerCase().replace(/[^a-z0-9-]+/g,"-").replace(/^-+|-+$/g,"").replace(/-{2,}/g,"-");
 const domain=txt(b,"customDomain",253).toLowerCase().replace(/^https?:\/\//,"").replace(/\/$/,"");
 if(!email||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return fail("Enter a valid email address.");
 if(domain&&!/^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain))return fail("Enter a valid custom domain, such as www.example.com.");
 let id=b.id,token=b.token;
 if(id){const [s]=await db().query("SELECT token FROM sites WHERE id=?",String(id));if(!s||s.token!==token)return fail("Project verification failed. Save it again.",403);if(!html)return fail("There is no website content to save.");}
 else{if(!html||!/<html/i.test(html))return fail("Generate a website before saving.");id=crypto.randomUUID().replace(/-/g,"").slice(0,12);token=crypto.randomUUID();}
 if(publish){if(!slug)return fail("Choose a name for your published website.");const [taken]=await db().query("SELECT id FROM sites WHERE slug=? AND id<>?",slug,id);if(taken)return fail("That website name is already taken. Choose another.");}
 if(b.id)await db().query("UPDATE sites SET html=?,owner_email=?,title=?,live=CASE WHEN ?=1 THEN 1 ELSE live END,slug=CASE WHEN ?=1 THEN ? ELSE slug END,custom_domain=?,updated=? WHERE id=?",html,email,title,publish?1:0,publish?1:0,slug,domain,now(),id);
 else await db().query("INSERT INTO sites(id,token,html,live,updated,owner_email,title,slug,custom_domain) VALUES(?,?,?,?,?,?,?,?,?)",id,token,html,publish?1:0,now(),email,title,publish?slug:null,domain);
 return json({success:true,id,token,slug:publish?slug:null,url:publish?url.origin+"/novant/"+slug:null,status:publish?"published":"saved",customDomain:domain,customDomainStatus:domain?"needs_dns_and_domain_route":"none"});
 }
 if(p==="/api/project"){
 const id=txt(b,"id",40),token=txt(b,"token",100);if(!id||!token)return fail("Project details are missing.");
 const [s]=await db().query("SELECT id,token,html,title,owner_email,slug,custom_domain FROM sites WHERE id=?",id);
 if(!s||s.token!==token)return fail("Project not found or access expired.",404);
 return json({success:true,id:s.id,html:s.html,title:s.title,email:s.owner_email,slug:s.slug||"",customDomain:s.custom_domain||""});
 }
 if(p==="/api/contact"){const a=["name","email","business","service","message"].map(k=>txt(b,k,k==="message"?4000:200));if(!a[0]||!/^\S+@\S+\.\S+$/.test(a[1])||!a[4])return fail("Enter your name, a valid email and a message.");await db().query("INSERT INTO messages(name,email,business,service,message,created) VALUES(?,?,?,?,?,?)",...a,now());return json({success:true})}
 return fail("API route not found.",404);
 }catch(e){console.error("NOVENT request error",e);return fail("Something went wrong. Please try again.",500)}
}};
async function admin(req,env,url,db,limit){
 const secret=env.ADMIN_PASSWORD,cookie="novent_admin";if(!secret)return new Response("Admin setup required. Add ADMIN_PASSWORD as a Worker secret.",{status:503});
 const sign=async v=>{const k=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]),s=await crypto.subtle.sign("HMAC",k,new TextEncoder().encode(v));return btoa(String.fromCharCode(...new Uint8Array(s))).replace(/=/g,"").replace(/\+/g,"-").replace(/\//g,"_")};
 const logged=async()=>{const c=(req.headers.get("Cookie")||"").split(";").map(x=>x.trim()).find(x=>x.startsWith(cookie+"="));if(!c)return false;const a=c.slice(cookie.length+1).split(".");if(a.length!==2||await sign(a[0])!==a[1])return false;try{const x=JSON.parse(atob(a[0]));return x.user==="admin"&&x.exp>Date.now()}catch{return false}};
 const page=(title,body)=>new Response("<!doctype html><html><head><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'><meta name=robots content='noindex,nofollow'><title>"+esc(title)+" · NOVENT</title><style>*{box-sizing:border-box}body{margin:0;background:#080b15;color:#f4f5ff;font:14px Arial}a{color:#b9a4ff;text-decoration:none}button,.btn{background:linear-gradient(110deg,#8058ff,#5934c9);color:white;border:0;border-radius:10px;padding:11px 15px;font-weight:bold;cursor:pointer;font-size:13px}.secondary{background:#171d31;border:1px solid #303b59}.danger{background:#321b2b;border:1px solid #65334c}.wrap{max-width:1400px;margin:auto;padding:24px}.muted{color:#929bb2}.top{display:flex;justify-content:space-between;align-items:center;gap:14px;border-bottom:1px solid #222b42;padding:10px 0 22px}.brand{font-size:21px;font-weight:900;letter-spacing:2px}.brand span{color:#a995ff}.links,.actions{display:flex;gap:8px;flex-wrap:wrap}.head{display:flex;justify-content:space-between;align-items:end;gap:14px;margin:30px 0 20px}.head h1{margin:0 0 8px;font-size:32px}.stats{display:grid;grid-template-columns:repeat(4,1fr);gap:13px;margin:22px 0}.card{background:linear-gradient(145deg,#121a2c,#101625);border:1px solid #27334c;border-radius:16px;padding:18px}.num{font-size:32px;font-weight:850;margin-top:9px}.label{font-size:11px;color:#9ba7c0;letter-spacing:1px}.cols,.editor{display:grid;grid-template-columns:1fr 1fr;gap:16px}.sectionhead{display:flex;justify-content:space-between;align-items:center}.item{padding:15px 0;border-top:1px solid #253049}.pill{display:inline-block;border:1px solid #594a83;border-radius:25px;padding:5px 9px;font-size:11px;color:#cbbaff}.live{color:#83e0b1;border-color:#28664c}.draft{color:#e9c98b;border-color:#63502d}.search{max-width:370px}input,textarea{width:100%;background:#090f1d;color:white;border:1px solid #35415c;border-radius:10px;padding:12px;font:inherit}textarea{min-height:60vh;font:12px monospace;line-height:1.5}.preview{width:100%;height:72vh;background:white;border:1px solid #35415c;border-radius:10px}.login{max-width:420px;margin:12vh auto;padding:32px}.login label{display:block;margin:16px 0 7px}.login button{width:100%;margin-top:20px;padding:14px}.empty{padding:25px;text-align:center;color:#929bb2}.message{white-space:pre-wrap;line-height:1.6}.note{padding:13px;background:#1a1b36;border:1px solid #41406c;border-radius:10px;margin:15px 0}@media(max-width:850px){.cols,.editor{grid-template-columns:1fr}.stats{grid-template-columns:repeat(2,1fr)}.preview{height:55vh}}@media(max-width:520px){.wrap{padding:15px}.head{align-items:flex-start;flex-direction:column}.search{max-width:none}.top{align-items:flex-start}}</style></head><body>"+body+"</body></html>",{headers:{"Content-Type":"text/html;charset=utf-8","Cache-Control":"no-store","X-Frame-Options":"DENY","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"}});
 const nav='<header class="top"><div><div class="brand">NOVENT <span>STUDIO</span></div><small class="muted">Private project control</small></div><div class="links"><a class="btn secondary" href="/admin/dashboard">Dashboard</a><a class="btn secondary" href="/" target="_blank">Open website ↗</a><a class="btn danger" href="/admin/logout">Sign out</a></div></header>';
 if(url.pathname==="/admin/logout")return new Response(null,{status:303,headers:{"Location":"/","Set-Cookie":cookie+"=; Path=/admin; HttpOnly; Secure; SameSite=Strict; Max-Age=0"}});
 if(url.pathname==="/admin/login"&&req.method==="POST"){if(await limit("admin-login"))return page("Sign in",'<main class="login card">Too many login attempts. Wait and try again.</main>');const f=await req.formData();if(String(f.get("username")||"")!=="admin"||String(f.get("password")||"")!==secret)return page("Sign in",'<main class="login card"><h1>Sign-in failed</h1><a href="/">Return to NOVENT</a></main>');const v=btoa(JSON.stringify({user:"admin",exp:Date.now()+28800000})),token=v+"."+await sign(v);return new Response(null,{status:303,headers:{"Location":"/admin/dashboard","Set-Cookie":cookie+"="+token+"; Path=/admin; HttpOnly; Secure; SameSite=Strict; Max-Age=28800"}})}
 if(!await logged()){if(url.pathname!=="/admin/login")return Response.redirect(url.origin+"/admin/login",302);return page("Administrator sign in",'<main class="login card"><div class="brand">NOVENT <span>STUDIO</span></div><h1 style="margin:30px 0 8px">Administrator access</h1><p class="muted">Sign in to manage saved projects and customer enquiries.</p><form method="post" action="/admin/login"><label>Username</label><input name="username" value="admin" autocomplete="username" required><label>Password</label><input type="password" name="password" autocomplete="current-password" required><button>Enter dashboard →</button></form><p class="muted">Private administrator session · expires after 8 hours</p></main>')}
 if(req.method==="POST"){if(req.headers.get("Origin")!==url.origin)return new Response("Not allowed",{status:403});const f=await req.formData(),a=String(f.get("do")||""),id=String(f.get("id")||"");if(a==="read"||a==="unread")await db().query("UPDATE messages SET read=? WHERE id=?",a==="read"?1:0,id);if(a==="delete-message")await db().query("DELETE FROM messages WHERE id=?",id);if(a==="publish"||a==="unpublish")await db().query("UPDATE sites SET live=?,updated=? WHERE id=?",a==="publish"?1:0,now(),id);if(a==="save"){const h=String(f.get("html")||"");if(h.length>3000000)return new Response("Project too large.",{status:413});await db().query("UPDATE sites SET html=?,title=?,updated=? WHERE id=?",h,String(f.get("title")||"Untitled project").slice(0,100),now(),id)}if(a==="delete-project")await db().query("DELETE FROM sites WHERE id=?",id);return Response.redirect(url.origin+String(f.get("back")||"/admin/dashboard"),303)}
 if(url.pathname.startsWith("/admin/project/")){const id=url.pathname.slice(14),[s]=await db().query("SELECT * FROM sites WHERE id=?",id);if(!s)return page("Not found",'<div class="wrap">'+nav+'<h1>Project not found</h1></div>');return page("Project editor",'<div class="wrap">'+nav+'<div class="head"><div><h1>Project editor</h1><p class="muted">'+esc(s.id)+' · '+esc(s.owner_email||"No customer email")+'</p></div><span class="pill '+(s.live?"live":"draft")+'">'+(s.live?"Published":"Draft")+'</span></div><div class="note">Public link: <a target="_blank" href="/novant/'+esc(s.id)+'">'+esc(url.origin+'/novant/'+s.id)+'</a></div><form method="post"><input type="hidden" name="id" value="'+esc(id)+'"><input type="hidden" name="back" value="/admin/project/'+encodeURIComponent(id)+'"><div class="editor"><section><label>Project name</label><input name="title" value="'+esc(s.title)+'"><label style="display:block;margin:14px 0 7px">Website HTML</label><textarea id="src" name="html">'+esc(s.html)+'</textarea><div class="actions" style="margin-top:12px"><button name="do" value="save">Save changes</button><button class="secondary" name="do" value="'+(s.live?"unpublish":"publish")+'">'+(s.live?"Unpublish":"Publish project")+'</button></div></section><section><div class="sectionhead"><h2>Preview</h2><button type="button" class="secondary" onclick="document.getElementById(\'view\').srcdoc=document.getElementById(\'src\').value">Refresh</button></div><iframe class="preview" id="view" sandbox="allow-scripts allow-forms allow-popups"></iframe></section></div></form></div><script>document.getElementById("view").srcdoc=document.getElementById("src").value</script>')}
 const messages=await db().query("SELECT * FROM messages ORDER BY id DESC LIMIT 250"),sites=await db().query("SELECT id,title,owner_email,live,updated FROM sites ORDER BY updated DESC LIMIT 250"),unread=messages.filter(x=>!x.read).length,emails=[...new Set([...messages.map(x=>x.email),...sites.map(x=>x.owner_email)].filter(Boolean).map(x=>String(x).toLowerCase()))],q=(url.searchParams.get("q")||"").toLowerCase(),ps=sites.filter(x=>[x.title,x.id,x.owner_email].join(" ").toLowerCase().includes(q)),ms=messages.filter(x=>[x.name,x.email,x.business,x.service,x.message].join(" ").toLowerCase().includes(q));
 const act=(a,id,label,cls="secondary",back="/admin/dashboard")=>'<form method="post" style="display:inline"><input type="hidden" name="id" value="'+esc(id)+'"><input type="hidden" name="back" value="'+esc(back)+'"><button class="'+cls+'" name="do" value="'+a+'">'+label+'</button></form>';
 const projects=ps.map(s=>'<div class="item"><b>'+esc(s.title||"Untitled project")+'</b> <span class="pill '+(s.live?"live":"draft")+'">'+(s.live?"Published":"Draft")+'</span><p class="muted">'+esc(s.owner_email||"No customer email")+' · '+esc(s.id)+'</p><div class="actions"><a class="btn secondary" href="/admin/project/'+encodeURIComponent(s.id)+'">Edit project</a>'+(s.live?'<a class="btn secondary" target="_blank" href="/novant/'+encodeURIComponent(s.id)+'">View live ↗</a>':"")+act(s.live?"unpublish":"publish",s.id,s.live?"Unpublish":"Publish project")+act("delete-project",s.id,"Delete","danger")+'</div></div>').join("")||'<div class="empty">No projects found.</div>';
 const inbox=ms.map(m=>'<div class="item"><b>'+esc(m.name)+'</b> '+(m.read?"":'<span class="pill draft">NEW</span>')+'<p><a href="mailto:'+esc(m.email)+'">'+esc(m.email)+'</a></p><p class="muted">'+esc(m.business)+' · '+esc(m.service)+' · '+esc(m.created)+'</p><p class="message">'+esc(m.message)+'</p><div class="actions">'+act(m.read?"unread":"read",m.id,m.read?"Mark unread":"Mark read")+act("delete-message",m.id,"Delete","danger")+'</div></div>').join("")||'<div class="empty">No enquiries found.</div>';
 return page("Dashboard",'<div class="wrap">'+nav+'<div class="head"><div><h1>Workspace overview</h1><p class="muted">Your projects, publishing controls and customer enquiries.</p></div><form method="get"><input class="search" name="q" value="'+esc(q)+'" placeholder="Search projects or enquiries"></form></div><div class="stats"><div class="card"><div class="label">TOTAL PROJECTS</div><div class="num">'+sites.length+'</div></div><div class="card"><div class="label">PUBLISHED</div><div class="num">'+sites.filter(x=>x.live).length+'</div></div><div class="card"><div class="label">CUSTOMER EMAILS</div><div class="num">'+emails.length+'</div></div><div class="card"><div class="label">UNREAD ENQUIRIES</div><div class="num">'+unread+'</div></div></div><div class="cols"><section class="card"><div class="sectionhead"><h2>Your projects</h2><span class="pill">'+sites.length+' total</span></div>'+projects+'</section><section class="card"><div class="sectionhead"><h2>Customer enquiries</h2><span class="pill">'+unread+' unread</span></div>'+inbox+'</section></div><section class="card" style="margin-top:16px"><h2>Customer records</h2><p class="muted">Only email addresses submitted through project and contact forms. NOVENT does not access customer inboxes or passwords.</p>'+emails.map(e=>'<a style="display:inline-block;margin:8px 14px 8px 0" href="mailto:'+esc(e)+'">'+esc(e)+'</a>').join("")+'</section></div>');
}