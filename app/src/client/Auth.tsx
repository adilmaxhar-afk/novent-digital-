import { useState } from "react";
import { api, type User } from "./api.ts";
import { Brand, Field, useSubmit } from "./ui.tsx";

export function Auth({ onSignedIn }: { onSignedIn: (user: User) => void }) {
  const [signup, setSignup] = useState(false);
  const { busy, error, onSubmit } = useSubmit(async (form) => {
    const { user } = await api<{ user: User }>(`/auth/${signup ? "signup" : "login"}`, "POST", Object.fromEntries(form));
    onSignedIn(user);
  });

  return (
    <main className="centre">
      <Brand />
      <form className="card narrow" onSubmit={onSubmit}>
        <h1>{signup ? "Create your account" : "Sign in"}</h1>
        {signup && <Field label="Your name" name="name" autoComplete="name" required maxLength={80} />}
        <Field label="Email" name="email" type="email" autoComplete="email" required />
        <Field label="Password" name="password" type="password" required minLength={signup ? 10 : undefined}
          autoComplete={signup ? "new-password" : "current-password"} />
        {error && <p className="error" role="alert">{error}</p>}
        <button disabled={busy}>{busy ? "Please wait…" : signup ? "Sign up" : "Sign in"}</button>
        <button type="button" className="quiet" onClick={() => setSignup(!signup)}>
          {signup ? "I already have an account" : "Create an account"}
        </button>
      </form>
    </main>
  );
}
