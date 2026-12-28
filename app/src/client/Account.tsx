import { useState } from "react";
import { api, type User } from "./api.ts";
import { Field, useSubmit } from "./ui.tsx";

export function Account({ user, onChange }: { user: User; onChange: (user: User) => void }) {
  const [saved, setSaved] = useState("");
  const profile = useSubmit(async (form) => {
    setSaved("");
    onChange((await api<{ user: User }>("/me", "PATCH", Object.fromEntries(form))).user);
    setSaved("Profile saved");
  });
  const password = useSubmit(async (form, element) => {
    setSaved("");
    await api("/me/password", "POST", Object.fromEntries(form));
    element.reset();
    setSaved("Password changed. Other devices were signed out.");
  });

  return (
    <>
      <header><h1>Account</h1></header>
      <p role="status">{saved}</p>
      <form className="card form" onSubmit={profile.onSubmit}>
        <h2>Profile</h2>
        <p>{user.email}</p>
        <Field label="Your name" name="name" defaultValue={user.name} required maxLength={80} />
        {profile.error && <p className="error" role="alert">{profile.error}</p>}
        <button disabled={profile.busy}>Save</button>
      </form>
      <form className="card form" onSubmit={password.onSubmit}>
        <h2>Change password</h2>
        <Field label="Current password" name="current" type="password" autoComplete="current-password" required />
        <Field label="New password" name="next" type="password" autoComplete="new-password" minLength={10} required />
        {password.error && <p className="error" role="alert">{password.error}</p>}
        <button disabled={password.busy}>Change password</button>
      </form>
    </>
  );
}
