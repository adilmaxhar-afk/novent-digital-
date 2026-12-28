import { categories, optionalPages } from "../shared/site.ts";
import { api } from "./api.ts";
import { Field, useSubmit } from "./ui.tsx";

export function Create() {
  const { busy, error, onSubmit } = useSubmit(async (form) => {
    const { id } = await api<{ id: string }>("/projects", "POST", {
      ...Object.fromEntries(form),
      pages: form.getAll("pages")
    });
    location.hash = `#/preview/${id}`;
  });

  return (
    <>
      <header><h1>Create Website</h1></header>
      <form className="card form" onSubmit={onSubmit}>
        <p>This builds a starter draft from your details. AI generation is not connected yet.</p>
        <Field label="Business name" name="businessName" required maxLength={100} />
        <label className="field"><span>Business category</span>
          <select name="category">{categories.map((c) => <option key={c}>{c}</option>)}</select>
        </label>
        <label className="field"><span>Website description</span>
          <textarea name="description" rows={4} required minLength={10} maxLength={600} />
        </label>
        <Field label="Brand colour" name="primary" type="color" defaultValue="#7025e9" />
        <fieldset>
          <legend>Extra pages (Home is always included)</legend>
          {optionalPages.map((p) => (
            <label key={p}><input type="checkbox" name="pages" value={p} defaultChecked /> {p}</label>
          ))}
        </fieldset>
        {error && <p className="error" role="alert">{error}</p>}
        <button disabled={busy}>{busy ? "Creating…" : "Create draft"}</button>
      </form>
    </>
  );
}
