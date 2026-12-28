import { useEffect, useState } from "react";
import { renderPage } from "../shared/render.ts";
import type { Site } from "../shared/site.ts";
import { api } from "./api.ts";

const widths = { Desktop: "100%", Tablet: "768px", Mobile: "390px" };

export function Preview({ id }: { id: string }) {
  const [project, setProject] = useState<{ name: string; site: Site }>();
  const [error, setError] = useState("");
  const [pageIndex, setPageIndex] = useState(0);
  const [device, setDevice] = useState<keyof typeof widths>("Desktop");

  useEffect(() => {
    api<{ project: { name: string; site: Site } }>(`/projects/${id}`).then(
      (d) => setProject(d.project),
      (e: Error) => setError(e.message)
    );
  }, [id]);

  if (error) return <p className="error" role="alert">{error}</p>;
  if (!project) return <p>Loading…</p>;
  const page = project.site.pages[pageIndex] ?? project.site.pages[0]!;

  return (
    <>
      <header><h1>{project.name}</h1><a href="#/websites">Back to My Websites</a></header>
      <div className="actions" role="group" aria-label="Page">
        {project.site.pages.map((p, i) => (
          <button key={p.id} className={p === page ? "" : "quiet"} aria-pressed={p === page} onClick={() => setPageIndex(i)}>{p.title}</button>
        ))}
      </div>
      <div className="actions" role="group" aria-label="Screen size">
        {(Object.keys(widths) as (keyof typeof widths)[]).map((d) => (
          <button key={d} className={d === device ? "" : "quiet"} aria-pressed={d === device} onClick={() => setDevice(d)}>{d}</button>
        ))}
      </div>
      {/* Empty sandbox: previewed pages cannot run scripts or reach this app. */}
      <iframe className="preview" title="Website preview" sandbox="" style={{ width: widths[device] }} srcDoc={renderPage(project.site, page)} />
    </>
  );
}
