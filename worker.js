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
    const limited = async key => env.LIMITER ? !(await env.LIMITER.limit({ key: key + (request.headers.get("CF-Connecting-IP") || "local") })).success : false;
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
        try { result = await env.AI.run(env.AI_MODEL || "@cf/meta/llama-3.1-8b-instruct-fast", input); }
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
        return json({ success: true, id, token, url: `${url.origin}/s/${id}`, status: "pending_approval" });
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
  if (!env.ADMIN_PASSWORD) return new Response("Admin is off. Add the ADMIN_PASSWORD secret in Cloudflare.", { status: 503 });
  const given = request.headers.get("Authorization");
  const expected = "Basic " + btoa("admin:" + env.ADMIN_PASSWORD);
  if (given !== expected) {
    if (given && await limited("admin")) return new Response("Too many attempts. Wait a minute.", { status: 429 });
    return new Response("Login required", { status: 401, headers: { "WWW-Authenticate": 'Basic realm="NOVENT Admin"' } });
  }
  if (request.method === "POST") {
    if (request.headers.get("Origin") !== url.origin) return new Response("Not allowed", { status: 403 });
    const form = await request.formData();
    const id = form.get("id");
    const q = { read: "UPDATE messages SET read=1 WHERE id=?", delete: "DELETE FROM messages WHERE id=?", publish: "UPDATE sites SET live=1, updated=? WHERE id=?", unpublish: "UPDATE sites SET live=0 WHERE id=?" }[form.get("do")];
    if (q) { if (form.get("do") === "publish") await db().query(q, now(), id); else await db().query(q, id); }
    return Response.redirect(url.origin + "/admin/dashboard", 303);
  }
  if (url.pathname !== "/admin/dashboard") return Response.redirect(url.origin + "/admin/dashboard", 302);
  const messages = await db().query("SELECT * FROM messages ORDER BY id DESC LIMIT 200");
  const sites = await db().query("SELECT id,live,updated FROM sites ORDER BY updated DESC LIMIT 200");
  const button = (action, id) => `<form method="post"><input type="hidden" name="id" value="${esc(id)}"><button name="do" value="${action}">${action}</button></form>`;
  return new Response(`<!DOCTYPE html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>NOVENT Admin</title>
<style>body{background:#050510;color:#eee;font-family:Arial;max-width:800px;margin:auto;padding:20px;overflow-wrap:anywhere}article{border:1px solid #49336e;border-radius:10px;padding:16px;margin:12px 0}a{color:#bca0ff}form{display:inline}button{background:#7025e9;color:#fff;border:0;border-radius:6px;padding:9px 14px;margin:4px}</style>
<h1>NOVENT Admin</h1><p>Messages: ${messages.length} · Websites: ${sites.length} · Published: ${sites.filter(s => s.live).length}</p><h2>Contact messages</h2>
${messages.map(m => `<article><b>${m.read ? "" : "NEW · "}${esc(m.name)}</b> · <a href="mailto:${esc(m.email)}">${esc(m.email)}</a><p>${esc(m.business)} · ${esc(m.service)} · ${esc(m.created.slice(0, 10))}</p><p>${esc(m.message)}</p>${button("read", m.id)}${button("delete", m.id)}</article>`).join("") || "<p>No messages yet.</p>"}
<h2>Websites</h2>${sites.map(s => `<article>${s.live ? `<a href="/s/${s.id}">/s/${s.id}</a> · live ${button("unpublish", s.id)}` : `${s.id} · awaiting approval ${button("publish", s.id)}`}</article>`).join("") || "<p>None yet.</p>"}`,
    { headers: { "Content-Type": "text/html;charset=utf-8", "Cache-Control": "no-store", "X-Frame-Options": "DENY" } });
}
