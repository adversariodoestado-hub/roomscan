"use client";
import { useActionState } from "react";
import { sendMagicLink, type LoginState } from "./actions";

export function LoginForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState<LoginState, FormData>(sendMagicLink, {});
  return (
    <form action={action} className="mt-5 space-y-3">
      <input type="hidden" name="next" value={next} />
      <label className="label" htmlFor="email">E-mail</label>
      <input id="email" name="email" type="email" required autoComplete="email" className="input" placeholder="voce@imobiliaria.com.br" />
      <button className="btn-primary w-full" disabled={pending}>{pending ? "Enviando..." : "Receber link de acesso"}</button>
      {state.error && <p className="text-sm text-danger">{state.error}</p>}
      {state.message && <p className="rounded-lg bg-brand-soft p-3 text-sm text-brand">{state.message}</p>}
    </form>
  );
}
