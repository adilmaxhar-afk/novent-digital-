import type { Page, Section, Site } from "./site.ts";

const escapes: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (c) => escapes[c]!);

const fonts = { sans: "system-ui, sans-serif", serif: "Georgia, serif", mono: "ui-monospace, monospace" };

function renderSection(section: Section): string {
  const e = escapeHtml;
  switch (section.type) {
    case "hero":
      return `<section class="hero"><h1>${e(section.heading)}</h1><p>${e(section.body)}</p>${
        section.buttonLabel ? `<a class="button" href="${e(section.buttonLink)}">${e(section.buttonLabel)}</a>` : ""
      }</section>`;
    case "features":
      return `<section><h2>${e(section.heading)}</h2><div class="grid">${section.items
        .map((item) => `<article><h3>${e(item.title)}</h3><p>${e(item.body)}</p></article>`)
        .join("")}</div></section>`;
    case "about":
      return `<section><h2>${e(section.heading)}</h2><p>${e(section.body)}</p></section>`;
    case "contact":
      return `<section id="contact"><h2>${e(section.heading)}</h2><p>${e(section.body)}</p>${
        section.email ? `<a href="mailto:${e(section.email)}">${e(section.email)}</a>` : ""
      }</section>`;
    case "footer":
      return `<footer>${e(section.body)}</footer>`;
  }
}

/** Turns one page into a standalone HTML document. All user text is escaped. */
export function renderPage(site: Site, page: Page): string {
  const { design } = site;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(`${page.title} | ${site.businessName}`)}</title>
<style>
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:${fonts[design.font]};background:${design.background};color:${design.text};line-height:1.7;overflow-wrap:anywhere}
nav{display:flex;flex-wrap:wrap;gap:20px;justify-content:space-between;padding:22px 7%;border-bottom:1px solid #8883}
nav div{display:flex;flex-wrap:wrap;gap:20px}
section{padding:72px 7%}
h1{font-size:clamp(36px,7vw,68px);line-height:1.1;margin-bottom:20px}
h2{font-size:clamp(26px,4vw,40px);margin-bottom:18px}
p{max-width:65ch;white-space:pre-line}
a{color:${design.primary}}
.hero{padding-block:110px;background:linear-gradient(135deg,${design.primary}22,transparent)}
.button{display:inline-block;margin-top:28px;padding:13px 24px;border-radius:8px;background:${design.primary};color:#fff;text-decoration:none}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:20px}
article{border:1px solid #8884;border-radius:12px;padding:24px}
footer{padding:30px 7%;border-top:1px solid #8883;font-size:14px}
</style></head><body>
<nav><strong>${escapeHtml(site.businessName)}</strong><div>${site.pages.map((p) => `<span>${escapeHtml(p.title)}</span>`).join("")}</div></nav>
${page.sections.map(renderSection).join("\n")}
</body></html>`;
}
