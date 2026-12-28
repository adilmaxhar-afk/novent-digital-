import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { createMiddleware } from "hono/factory";
import { z } from "zod";
import { newProjectSchema, siteSchema, starterSite } from "../shared/site.ts";
import { hashPassword, randomToken, sha256, verifyPassword } from "./auth.ts";

type User = { id: string; email: string; name: string };
type Env = { Bindings: { DB: D1Database }; Variables: { user: User } };

const SESSION_SECONDS = 60 * 60 * 24 * 30;
const email = z.string().trim().toLowerCase().pipe(z.email("Enter a valid email").max(200));
const password = z.string().min(10, "Password must be at least 10 characters").max(200);
const name = z.string().trim().min(1, "Enter your name").max(80);

const app = new Hono<Env>().basePath("/api");

class BadRequest extends Error {}

async function body<T>(c: Context<Env>, schema: z.ZodType<T>): Promise<T> {
  const parsed = schema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) throw new BadRequest(parsed.error.issues[0]?.message ?? "Invalid request");
  return parsed.data;
}

app.onError((error, c) => {
  if (error instanceof BadRequest) return c.json({ error: error.message }, 400);
  console.error(error);
  return c.json({ error: "Something went wrong. Please try again." }, 500);
});

app.use("*", bodyLimit({ maxSize: 512 * 1024, onError: (c) => c.json({ error: "Request is too large" }, 413) }));

// Cross-site request forgery guard: state changes must come from this origin.
app.use("*", async (c, next) => {
  if (!["GET", "HEAD"].includes(c.req.method) && c.req.header("origin") !== new URL(c.req.url).origin) {
    return c.json({ error: "Request blocked" }, 403);
  }
  await next();
  c.header("Cache-Control", "no-store");
});

async function tooManyAttempts(c: Context<Env>, key: string, limit: number) {
  const now = Math.floor(Date.now() / 1000);
  await c.env.DB.prepare("DELETE FROM auth_attempts WHERE at < ?").bind(now - 900).run();
  // Record first, then count, so parallel requests cannot all slip under the limit.
  await c.env.DB.prepare("INSERT INTO auth_attempts (key, at) VALUES (?, ?)").bind(key, now).run();
  const row = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM auth_attempts WHERE key = ?").bind(key).first<{ n: number }>();
  return (row?.n ?? 0) > limit;
}
const ip = (c: Context<Env>) => c.req.header("cf-connecting-ip") ?? "local";

async function startSession(c: Context<Env>, userId: string) {
  const token = randomToken();
  await c.env.DB.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)")
    .bind(await sha256(token), userId, Math.floor(Date.now() / 1000) + SESSION_SECONDS)
    .run();
  setCookie(c, "session", token, {
    httpOnly: true, sameSite: "Lax", path: "/", maxAge: SESSION_SECONDS,
    secure: new URL(c.req.url).protocol === "https:"
  });
}

app.post("/auth/signup", async (c) => {
  const input = await body(c, z.object({ name, email, password }));
  if (await tooManyAttempts(c, `signup:${ip(c)}`, 10)) return c.json({ error: "Too many attempts. Try again in 15 minutes." }, 429);
  const user = { id: crypto.randomUUID(), email: input.email, name: input.name };
  const result = await c.env.DB.prepare(
    "INSERT OR IGNORE INTO users (id, email, name, password_hash, created_at) VALUES (?, ?, ?, ?, ?)"
  ).bind(user.id, user.email, user.name, await hashPassword(input.password), new Date().toISOString()).run();
  if (!result.meta.changes) return c.json({ error: "An account with this email already exists" }, 409);
  await startSession(c, user.id);
  return c.json({ user }, 201);
});

app.post("/auth/login", async (c) => {
  const input = await body(c, z.object({ email, password: z.string().max(200) }));
  if (await tooManyAttempts(c, `login:${ip(c)}:${input.email}`, 8)) return c.json({ error: "Too many attempts. Try again in 15 minutes." }, 429);
  const row = await c.env.DB.prepare("SELECT id, email, name, password_hash FROM users WHERE email = ?")
    .bind(input.email).first<User & { password_hash: string }>();
  if (!row || !(await verifyPassword(input.password, row.password_hash))) {
    return c.json({ error: "Wrong email or password" }, 401);
  }
  await startSession(c, row.id);
  return c.json({ user: { id: row.id, email: row.email, name: row.name } });
});

app.post("/auth/logout", async (c) => {
  const token = getCookie(c, "session");
  if (token) await c.env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(await sha256(token)).run();
  deleteCookie(c, "session", { path: "/" });
  return c.json({ ok: true });
});

const requireUser = createMiddleware<Env>(async (c, next) => {
  const token = getCookie(c, "session");
  const user = token && (await c.env.DB.prepare(
    "SELECT u.id, u.email, u.name FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?"
  ).bind(await sha256(token), Math.floor(Date.now() / 1000)).first<User>());
  if (!user) return c.json({ error: "Please sign in" }, 401);
  c.set("user", user);
  await next();
});

app.use("/me/*", requireUser);
app.use("/me", requireUser);
app.use("/projects/*", requireUser);
app.use("/projects", requireUser);

app.get("/me", (c) => c.json({ user: c.get("user") }));

app.patch("/me", async (c) => {
  const input = await body(c, z.object({ name }));
  await c.env.DB.prepare("UPDATE users SET name = ? WHERE id = ?").bind(input.name, c.get("user").id).run();
  return c.json({ user: { ...c.get("user"), name: input.name } });
});

app.post("/me/password", async (c) => {
  const input = await body(c, z.object({ current: z.string().max(200), next: password }));
  const userId = c.get("user").id;
  if (await tooManyAttempts(c, `password:${userId}`, 8)) return c.json({ error: "Too many attempts. Try again in 15 minutes." }, 429);
  const row = await c.env.DB.prepare("SELECT password_hash FROM users WHERE id = ?").bind(userId).first<{ password_hash: string }>();
  if (!row || !(await verifyPassword(input.current, row.password_hash))) return c.json({ error: "Current password is wrong" }, 400);
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE users SET password_hash = ? WHERE id = ?").bind(await hashPassword(input.next), userId),
    c.env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(userId)
  ]);
  await startSession(c, userId);
  return c.json({ ok: true });
});

// Every project query below is scoped by user_id, so other users' ids return 404.
const columns = "id, name, status, published_url AS publishedUrl, version, updated_at AS updatedAt";
const notFound = { error: "Website not found" };

app.get("/projects", async (c) => {
  const { results } = await c.env.DB.prepare(`SELECT ${columns} FROM projects WHERE user_id = ? ORDER BY updated_at DESC`)
    .bind(c.get("user").id).all();
  return c.json({ projects: results });
});

async function insertProject(c: Context<Env>, projectName: string, site: string) {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  await c.env.DB.prepare("INSERT INTO projects (id, user_id, name, site, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(id, c.get("user").id, projectName, site, now, now).run();
  return c.json({ id }, 201);
}

app.post("/projects", async (c) => {
  const input = await body(c, newProjectSchema);
  return insertProject(c, input.businessName, JSON.stringify(starterSite(input, () => crypto.randomUUID())));
});

const findProject = (c: Context<Env>) =>
  c.env.DB.prepare(`SELECT ${columns}, site FROM projects WHERE id = ? AND user_id = ?`)
    .bind(c.req.param("id"), c.get("user").id)
    .first<{ name: string; version: number; site: string }>();

app.get("/projects/:id", async (c) => {
  const row = await findProject(c);
  if (!row) return c.json(notFound, 404);
  return c.json({ project: { ...row, site: JSON.parse(row.site) } });
});

app.patch("/projects/:id", async (c) => {
  const input = await body(c, z.object({
    version: z.number().int(),
    name: z.string().trim().min(1, "Enter a name").max(100).optional(),
    site: siteSchema.optional()
  }));
  const row = await findProject(c);
  if (!row) return c.json(notFound, 404);
  const result = await c.env.DB.prepare(
    "UPDATE projects SET name = ?, site = ?, version = version + 1, updated_at = ? WHERE id = ? AND user_id = ? AND version = ?"
  ).bind(
    input.name ?? row.name, input.site ? JSON.stringify(input.site) : row.site,
    new Date().toISOString(), c.req.param("id"), c.get("user").id, input.version
  ).run();
  if (!result.meta.changes) return c.json({ error: "This website changed elsewhere. Reload and try again." }, 409);
  return c.json({ version: input.version + 1 });
});

app.post("/projects/:id/duplicate", async (c) => {
  const row = await findProject(c);
  if (!row) return c.json(notFound, 404);
  return insertProject(c, `${row.name} (copy)`.slice(0, 100), row.site);
});

app.delete("/projects/:id", async (c) => {
  const result = await c.env.DB.prepare("DELETE FROM projects WHERE id = ? AND user_id = ?")
    .bind(c.req.param("id"), c.get("user").id).run();
  return result.meta.changes ? c.json({ ok: true }) : c.json(notFound, 404);
});

app.all("*", (c) => c.json({ error: "Not found" }, 404));

export default app;
