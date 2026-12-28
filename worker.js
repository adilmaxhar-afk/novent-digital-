import { DurableObject } from "cloudflare:workers";

// Permanent database (SQLite). Created automatically on deploy.
export class Store extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS sites(id TEXT PRIMARY KEY, token TEXT, html TEXT, live INTEGER, updated TEXT);
      CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY, name TEXT, email TEXT, business TEXT, service TEXT, message TEXT, read INTEGER DEFAULT 0, created TEXT)`);
  }
  query(q, ...args) { return this.sql.exec(q, ...args).toArray(); }
}

const json = (data, status = 200) => Response.json(data, { status });
const fail = (error, status = 400) => json({ success: false, error }, status);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const now = () => new Date().toISOString();

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    const post = request.method === "POST";
    const db = () => env.STORE.get(env.STORE.idFromName("main"));
    const limited = async key => !(await env.LIMITER.limit({ key: key + (request.headers.get("CF-Connecting-IP") || "local") })).success;
    try {
      // Block other sites (including published ones) from calling actions
      if (post && request.headers.get("Origin") && request.headers.get("Origin") !== url.origin) return fail("Not allowed.", 403);

      if (path.startsWith("/admin")) return await admin(request, env, url, db, limited);

      if (path.startsWith("/s/")) {
        const [site] = await db().query("SELECT html FROM sites WHERE id=? AND live=1", path.slice(3));
        if (!site) return new Response("Website not found.", { status: 404 });
        // "sandbox" isolates customer pages from your site and its logins
        return new Response(site.html, { headers: { "Content-Type": "text/html;charset=utf-8", "Content-Security-Policy": "sandbox allow-scripts allow-forms allow-popups", "Cache-Control": "no-store" } });
      }

      if (!path.startsWith("/api/")) return env.ASSETS.fetch(request);
      if (!post) return fail("POST requests only", 405);
      if (await limited(path)) return fail("Too many requests. Wait a minute and try again.", 429);
      const body = await request.json().catch(() => ({}));
      const text = (k, max) => typeof body[k] === "string" ? body[k].trim().slice(0, max) : "";

      if (path === "/api/generate") {
        const prompt = text("prompt", 4000);
        if (!prompt) return fail("Please enter a website description.");
        const input = {
          max_tokens: 6000,
          messages: [
            { role: "system", content: "You are NOVENT AI. Generate a complete, professional, responsive website in one HTML file with inline CSS and JavaScript. Keep the code compact so it finishes. Return only the HTML, ending with </html>." },
            { role: "user", content: "Build this website: " + prompt }
          ]
        };
        let result;
        try { result = await env.AI.run(env.AI_MODEL || "@cf/meta/llama-3.3-70b-instruct-fp8-fast", input); }
        catch (e) { console.error(e); result = await env.AI.run("@cf/meta/llama-3.3-70b-instruct-fp8-fast", input); }
        const html = String(result?.response || "").match(/(<!doctype html|<html)[\s\S]*<\/html>/i)?.[0];
        if (!html) return fail("The AI did not finish the website. Try again with a shorter description.", 502);
        return json({ success: true, website: html });
      }

      if (path === "/api/publish") {
        const html = text("html", 300000);
        let { id, token } = body;
        if (id) {
          const [site] = await db().query("SELECT token FROM sites WHERE id=?", String(id));
          if (!site || site.token !== token) return fail("You cannot change this website.", 403);
          if (body.unpublish) await db().query("UPDATE sites SET live=0, updated=? WHERE id=?", now(), id);
          else if (html) await db().query("UPDATE sites SET html=?, live=0, updated=? WHERE id=?", html, now(), id);
          else return fail("There is no website to publish.");
        } else {
          if (!html) return fail("There is no website to publish.");
          id = crypto.randomUUID().slice(0, 13); token = crypto.randomUUID();
          await db().query("INSERT INTO sites VALUES(?,?,?,0,?)", id, token, html, now());
        }
        return json({ success: true, id, token, url: `${url.origin}/s/${id}` });
      }

      if (path === "/api/contact") {
        const f = ["name", "email", "business", "service", "message"].map(k => text(k, k === "message" ? 4000 : 200));
        if (!f[0] || !/^\S+@\S+\.\S+$/.test(f[1]) || !f[4]) return fail("Please fill in your name, a valid email and a message.");
        await db().query("INSERT INTO messages(name,email,business,service,message,created) VALUES(?,?,?,?,?,?)", ...f, now());
        return json({ success: true });
      }
      return fail("Not found", 404);
    } catch (error) {
      console.error("NOVENT ERROR:", error);
      return fail("Something went wrong. Please try again.", 500);
    }
  }
};


async function admin(request, env, url, db, limited) {
  const secret=env.ADMIN_PASSWORD, cookie="novent_admin";
  if(!secret) return new Response("Admin setup required. Configure ADMIN_PASSWORD in Cloudflare Worker secrets.",{status:503});
  const enc=new TextEncoder();
  const sign=async value=>{
    const key=await crypto.subtle.importKey("raw",enc.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
    const sig=await crypto.subtle.sign("HMAC",key,enc.encode(value));
    return btoa(String.fromCharCode(...new Uint8Array(sig))).replace(/=/g,"").replace(/\\+/g,"-").replace(/\\//g,"_");
  };
  const session=async()=>{const raw=(request.headers.get("Cookie")||"").split(";").map(x=>x.trim()).find(x=>x.startsWith(cookie+"="));if(!raw)return false;const parts=raw.slice(cookie.length+1).split(".");if(parts.length!==2||await sign(parts[0])!==parts[1])return false;try{const p=JSON.parse(atob(parts[0]));return p.u==="admin"&&p.exp>Date.now()}catch{return false}};
  const shell=(title,body)=>new Response('<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+title+' | NOVENT</title><style>*{box-sizing:border-box}body{margin:0;background:#070713;color:#f5f3ff;font:15px Arial,sans-serif}a{color:#c5a8ff;text-decoration:none}button{background:#7839ed;color:white;border:0;border-radius:8px;padding:11px 15px;cursor:pointer;font-weight:bold}.secondary{background:#211a35;border:1px solid #4b3b68}.shell{max-width:1150px;margin:auto;padding:24px 18px}.top{display:flex;justify-content:space-between;align-items:center;gap:12px;border-bottom:1px solid #29213e;padding:18px 0}.brand{font-size:20px;font-weight:800;letter-spacing:2px}.muted{color:#a9a3bc}.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:14px;margin:22px 0}.card,article{background:#100e20;border:1px solid #2a2440;border-radius:12px;padding:17px;margin:12px 0}.metric{font-size:30px;font-weight:800;margin-top:8px}.layout{display:grid;grid-template-columns:1fr 1fr;gap:16px}input,textarea{width:100%;background:#0a0917;color:white;border:1px solid #403653;border-radius:8px;padding:12px;font:inherit}textarea{min-height:220px;font:12px monospace}.actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}.login{max-width:410px;margin:12vh auto;padding:30px}.login label{display:block;margin:15px 0 7px}.pill{background:#211a35;color:#c9b7f5;border-radius:20px;padding:5px 9px;font-size:12px}@media(max-width:750px){.grid,.layout{grid-template-columns:1fr}.top{align-items:flex-start;flex-direction:column}}</style></head><body>'+body+'</body></html>',{headers:{"Content-Type":"text/html;charset=utf-8","Cache-Control":"no-store","X-Frame-Options":"DENY","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"}});
  if(url.pathname==="/admin/logout")return new Response(null,{status:303,headers:{"Location":"/admin/login","Set-Cookie":cookie+"=; Path=/admin; HttpOnly; Secure; SameSite=Strict; Max-Age=0"}});
  const ok=await session();
  if(url.pathname==="/admin/login"&&request.method==="POST"){
    if(await limited("admin-login"))return shell("Login","<main class='login card'><h1>Too many attempts</h1><a href='/admin/login'>Back</a></main>");
    const form=await request.formData(),u=String(form.get("username")||""),p=String(form.get("password")||"");
    if(u!=="admin"||p!==secret)return shell("Login","<main class='login card'><h1>Sign in failed</h1><p class='muted'>Incorrect username or password.</p><a href='/admin/login'>Try again</a></main>");
    const payload=btoa(JSON.stringify({u:"admin",exp:Date.now()+28800000})),token=payload+"."+await sign(payload);
    return new Response(null,{status:303,headers:{"Location":"/admin/dashboard","Set-Cookie":cookie+"="+token+"; Path=/admin; HttpOnly; Secure; SameSite=Strict; Max-Age=28800"}});
  }
  if(!ok){if(url.pathname!=="/admin/login")return Response.redirect(url.origin+"/admin/login",302);return shell("Admin login","<main class='login card'><div class='brand'>NOVENT <span style='color:#a77aff'>ADMIN</span></div><h1 style='margin-top:30px'>Welcome back.</h1><p class='muted'>Sign in to your private workspace.</p><form method='post' action='/admin/login'><label>Username</label><input name='username' value='admin' autocomplete='username' required><label>Password</label><input type='password' name='password' autocomplete='current-password' required><button style='width:100%;margin-top:20px'>Sign in securely →</button></form></main>")}
  if(request.method==="POST"){
    if(request.headers.get("Origin")!==url.origin)return new Response("Not allowed",{status:403});
    const form=await request.formData(),act=String(form.get("do")||""),id=String(form.get("id")||"");
    if(act==="read")await db().query("UPDATE messages SET read=1 WHERE id=?",id);
    if(act==="delete")await db().query("DELETE FROM messages WHERE id=?",id);
    if(act==="publish")await db().query("UPDATE sites SET live=1,updated=? WHERE id=?",now(),id);
    if(act==="unpublish")await db().query("UPDATE sites SET live=0,updated=? WHERE id=?",now(),id);
    if(act==="save"){const html=String(form.get("html")||"");if(html.length>300000)return new Response("Website too large",{status:413});await db().query("UPDATE sites SET html=?,updated=? WHERE id=?",html,now(),id)}
    return Response.redirect(url.origin+"/admin/dashboard",303);
  }
  const messages=await db().query("SELECT * FROM messages ORDER BY id DESC LIMIT 200");
  const sites=await db().query("SELECT id,html,live,updated FROM sites ORDER BY updated DESC LIMIT 200");
  const action=(act,id,label)=>"<form method='post' style='display:inline'><input type='hidden' name='id' value='"+esc(id)+"'><button class='secondary' name='do' value='"+act+"'>"+label+"</button></form>";
  const siteHtml=sites.map(s=>"<article><b>Website "+esc(s.id)+"</b> · <span class='pill'>"+(s.live?"Published":"Draft / pending")+"</span><p class='muted'>"+esc(s.updated||"")+"</p>"+(s.live?"<p><a target='_blank' rel='noopener' href='/s/"+encodeURIComponent(s.id)+"'>Open live website ↗</a></p>":"")+"<details><summary>Edit website source</summary><form method='post'><input type='hidden' name='id' value='"+esc(s.id)+"'><textarea name='html'>"+esc(s.html)+"</textarea><div class='actions'><button name='do' value='save'>Save</button><button class='secondary' name='do' value='"+(s.live?"unpublish":"publish")+"'>"+(s.live?"Unpublish":"Approve & publish")+"</button></div></form></details><div class='actions'>"+(s.live?action("unpublish",s.id,"Unpublish"):action("publish",s.id,"Approve & publish"))+"</div></article>").join("")||"<p class='muted'>No websites yet.</p>";
  const msgHtml=messages.map(m=>"<article><b>"+(m.read?"":"NEW · ")+esc(m.name)+"</b><p><a href='mailto:"+esc(m.email)+"'>"+esc(m.email)+"</a></p><p class='muted'>"+esc(m.business)+" · "+esc(m.service)+" · "+esc(m.created)+"</p><p style='white-space:pre-wrap'>"+esc(m.message)+"</p><div class='actions'>"+(m.read?"":action("read",m.id,"Mark read"))+action("delete",m.id,"Delete")+"</div></article>").join("")||"<p class='muted'>No enquiries yet.</p>";
  return shell("Dashboard","<div class='shell'><header class='top'><div class='brand'>NOVENT <span style='color:#a77aff'>CONTROL</span><div class='muted' style='font-size:12px;font-weight:400;letter-spacing:0'>Private administration workspace</div></div><a href='/admin/logout'>Sign out</a></header><h1>Overview</h1><p class='muted'>Manage enquiries and customer website submissions.</p><div class='grid'><div class='card'>Enquiries<div class='metric'>"+messages.length+"</div></div><div class='card'>Websites<div class='metric'>"+sites.length+"</div></div><div class='card'>Published<div class='metric'>"+sites.filter(s=>s.live).length+"</div></div></div><div class='layout'><section><h2>Website management</h2>"+siteHtml+"</section><section><h2>Contact inbox</h2>"+msgHtml+"</section></div><article><h2>NOVENT CLIPS</h2><p class='muted'>Private workspace is planned. Video analysis and clip rendering are not connected yet.</p><span class='pill'>In development</span></article></div>");
}
