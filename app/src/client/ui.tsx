import { useState, type FormEvent, type InputHTMLAttributes } from "react";

export function Field({ label, ...props }: { label: string } & InputHTMLAttributes<HTMLInputElement>) {
  return <label className="field"><span>{label}</span><input {...props} /></label>;
}

export const Brand = () => (
  <div className="brand">NOVENT <b>AI</b><small>by NOVENT DIGITAL</small></div>
);

/** Shared submit handling: busy state and a visible error message. */
export function useSubmit(action: (form: FormData, element: HTMLFormElement) => Promise<void>) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const element = event.currentTarget;
    setBusy(true);
    setError("");
    try {
      await action(new FormData(element), element);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, onSubmit };
}
