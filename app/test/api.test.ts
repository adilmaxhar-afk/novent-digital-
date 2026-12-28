// Runs against a live dev server: npm run db:local && npm run dev, then npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import { renderPage } from "../src/shared/render.ts";

const base = process.env.BASE_URL ?? "http://localhost:8787";

function client() {
  let cookie = "";
  return async (path: string, method = "GET", body?: unknown, origin = base) => {
    const res = await fetch(`${base}/api${path}`, {
      method,
      headers: { origin, cookie, "content-type": "application/json" },
      body: body ? JSON.stringify(body) : undefined
    });
    const set = res.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0]!;
    return { status: res.status, setCookie: set, data: (await res.json()) as any }; // eslint-disable-line @typescript-eslint/no-explicit-any
  };
}

const unique = () => `u${Date.now()}${Math.random().toString(16).slice(2)}@example.com`;
const project = { businessName: "Test Motors", category: "Car dealership", description: "Premium cars in California.", primary: "#7025e9", pages: ["About", "Contact"] };

test("accounts, saving, ownership and validation", async () => {
  const alice = client(), bob = client(), anon = client();
  const email = unique(), password = "correct-horse-battery";

  assert.equal((await anon("/projects")).status, 401);
  const signup = await alice("/auth/signup", "POST", { name: "Alice", email, password });
  assert.equal(signup.status, 201);
  assert.match(signup.setCookie!, /HttpOnly/i);
  assert.equal((await anon("/auth/signup", "POST", { name: "A", email, password })).status, 409);
  assert.equal((await anon("/auth/signup", "POST", { name: "A", email: unique(), password: "short" })).status, 400);
  assert.equal((await anon("/auth/login", "POST", { email, password: "wrong-password" })).status, 401);
  await bob("/auth/signup", "POST", { name: "Bob", email: unique(), password });

  assert.equal((await alice("/projects", "POST", project, "https://evil.example")).status, 403);
  const { data: { id } } = await alice("/projects", "POST", project);
  const loaded = (await alice(`/projects/${id}`)).data.project;
  assert.equal(loaded.site.pages.length, 3);

  // Another user can neither see nor change it.
  assert.equal((await bob(`/projects/${id}`)).status, 404);
  assert.equal((await bob(`/projects/${id}`, "PATCH", { version: 1, name: "Hacked" })).status, 404);
  assert.equal((await bob(`/projects/${id}/duplicate`, "POST")).status, 404);
  assert.equal((await bob(`/projects/${id}`, "DELETE")).status, 404);
  assert.equal((await bob("/projects")).data.projects.length, 0);

  loaded.site.pages[0].sections[0].heading = "New heading";
  assert.equal((await alice(`/projects/${id}`, "PATCH", { version: 1, site: loaded.site })).status, 200);
  assert.equal((await alice(`/projects/${id}`, "PATCH", { version: 1, name: "Stale" })).status, 409);
  assert.equal((await alice(`/projects/${id}`)).data.project.site.pages[0].sections[0].heading, "New heading");

  loaded.site.pages[0].sections[0].buttonLink = "javascript:alert(1)";
  assert.equal((await alice(`/projects/${id}`, "PATCH", { version: 2, site: loaded.site })).status, 400);

  assert.equal((await alice(`/projects/${id}/duplicate`, "POST")).status, 201);
  assert.equal((await alice(`/projects/${id}`, "DELETE")).status, 200);
  assert.equal((await alice("/projects")).data.projects.length, 1);

  await alice("/auth/logout", "POST");
  assert.equal((await alice("/me")).status, 401);
  assert.equal((await alice("/auth/login", "POST", { email, password })).status, 200);
});

test("repeated wrong passwords are limited", async () => {
  const anon = client();
  const email = unique();
  const statuses = [];
  for (let i = 0; i < 9; i++) statuses.push((await anon("/auth/login", "POST", { email, password: "x" })).status);
  assert.equal(statuses.at(-1), 429);
});

test("rendered pages escape user text", () => {
  const html = renderPage(
    { businessName: "<script>x</script>", design: { primary: "#000000", background: "#ffffff", text: "#000000", font: "sans" }, pages: [] },
    { id: "p", title: "Home", slug: "", sections: [{ id: "s", type: "about", heading: '"><img src=x>', body: "ok" }] }
  );
  assert.ok(!html.includes("<script>") && !html.includes("<img"));
});
