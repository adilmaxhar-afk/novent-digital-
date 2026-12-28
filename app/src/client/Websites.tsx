import { useCallback, useEffect, useState } from "react";
import { api, type ProjectSummary } from "./api.ts";

export function Websites({ overview }: { overview: boolean }) {
  const [projects, setProjects] = useState<ProjectSummary[]>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    () => api<{ projects: ProjectSummary[] }>("/projects").then((d) => setProjects(d.projects), (e: Error) => setError(e.message)),
    []
  );
  useEffect(() => { void load(); }, [load]);

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await action();
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function rename(p: ProjectSummary) {
    const name = prompt("New name", p.name)?.trim();
    if (name) void run(() => api(`/projects/${p.id}`, "PATCH", { name, version: p.version }));
  }

  function remove(p: ProjectSummary) {
    if (confirm(`Delete "${p.name}"? This can't be undone.`)) void run(() => api(`/projects/${p.id}`, "DELETE"));
  }

  const published = projects?.filter((p) => p.status === "published").length ?? 0;
  const shown = overview ? projects?.slice(0, 5) : projects;

  return (
    <>
      <header>
        <h1>{overview ? "Overview" : "My Websites"}</h1>
        <a className="button" href="#/create">Create New Website</a>
      </header>
      {error && <p className="error" role="alert">{error}</p>}
      {!projects ? !error && <p>Loading…</p> : (
        <>
          {overview && (
            <dl className="stats">
              <div className="card"><dt>Total websites</dt><dd>{projects.length}</dd></div>
              <div className="card"><dt>Published</dt><dd>{published}</dd></div>
              <div className="card"><dt>Drafts</dt><dd>{projects.length - published}</dd></div>
            </dl>
          )}
          {overview && <h2>Recently edited</h2>}
          {!shown?.length && <p className="card">No websites yet. Create your first one.</p>}
          <ul className="list">
            {shown?.map((p) => (
              <li className="card" key={p.id}>
                <div>
                  <h3>{p.name}</h3>
                  <p>{p.status === "published" ? "Published" : "Draft"} · Edited {new Date(p.updatedAt).toLocaleString()}</p>
                </div>
                <div className="actions">
                  <a className="button" href={`#/preview/${p.id}`}>Preview</a>
                  <button className="quiet" disabled={busy} onClick={() => rename(p)}>Rename</button>
                  <button className="quiet" disabled={busy} onClick={() => run(() => api(`/projects/${p.id}/duplicate`, "POST"))}>Duplicate</button>
                  <button className="quiet danger" disabled={busy} onClick={() => remove(p)}>Delete</button>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
