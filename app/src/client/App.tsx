import { useCallback, useEffect, useState } from "react";
import { api, ApiError, type User } from "./api.ts";
import { Account } from "./Account.tsx";
import { Auth } from "./Auth.tsx";
import { Create } from "./Create.tsx";
import { Preview } from "./Preview.tsx";
import { Websites } from "./Websites.tsx";
import { Brand } from "./ui.tsx";

const nav = [["overview", "Overview"], ["websites", "My Websites"], ["create", "Create Website"], ["account", "Account"]] as const;

export function App() {
  const [user, setUser] = useState<User | null>();
  const [error, setError] = useState("");
  const [route, setRoute] = useState(location.hash);
  const [menuOpen, setMenuOpen] = useState(false);

  const loadUser = useCallback(() => {
    api<{ user: User }>("/me").then(
      (d) => { setError(""); setUser(d.user); },
      (e: ApiError) => (e.status === 401 ? setUser(null) : setError(e.message))
    );
  }, []);
  useEffect(loadUser, [loadUser]);
  useEffect(() => {
    const onChange = () => { setRoute(location.hash); setMenuOpen(false); };
    addEventListener("hashchange", onChange);
    return () => removeEventListener("hashchange", onChange);
  }, []);

  if (error) return <main className="centre"><p role="alert">{error}</p><button onClick={loadUser}>Retry</button></main>;
  if (user === undefined) return <main className="centre">Loading…</main>;
  if (!user) return <Auth onSignedIn={(u) => { location.hash = "#/overview"; setUser(u); }} />;

  const [, page = "overview", id] = route.split("/");

  async function signOut() {
    try {
      await api("/auth/logout", "POST");
      setUser(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <div className="shell">
      <aside>
        <Brand />
        <button className="menu" aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}>Menu</button>
        <nav className={menuOpen ? "open" : ""}>
          {nav.map(([key, label]) => (
            <a key={key} href={`#/${key}`} aria-current={page === key ? "page" : undefined}>{label}</a>
          ))}
          <button className="quiet" onClick={signOut}>Sign out</button>
        </nav>
      </aside>
      <main>
        {page === "create" ? <Create />
          : page === "account" ? <Account user={user} onChange={setUser} />
          : page === "preview" && id ? <Preview key={id} id={id} />
          : <Websites overview={page !== "websites"} />}
      </main>
    </div>
  );
}
