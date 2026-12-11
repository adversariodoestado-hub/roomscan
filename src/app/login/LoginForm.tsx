"use client";
import { useActionState } from "react";
import { sendMagicLink, verifyCode, type LoginState } from "./actions";

export function LoginForm({ next }: { next: string }) {
  const [sent, sendAction, sending] = useActionState<LoginState, FormData>(sendMagicLink, {});
  const [checked, verifyAction, verifying] = useActionState<LoginState, FormData>(verifyCode, {});
  const email = checked.email ?? sent.email;

  if (email) {
    return (
      <form action={verifyAction} className="mt-5 space-y-3">
        <input type="hidden" name="next" value={sent.next ?? next} />
        <input type="hidden" name="email" value={email} />
        {sent.message && <p className="rounded-lg bg-brand-soft p-3 text-sm text-brand">{sent.message}</p>}
        <label className="label" htmlFor="code">Código do e-mail</label>
        <input id="code" name="code" inputMode="numeric" autoComplete="one-time-code" required maxLength={10} className="input text-center text-lg tracking-[0.4em]" placeholder="000000" />
        <button className="btn-primary w-full" disabled={verifying}>{verifying ? "Conferindo..." : "Entrar"}</button>
        {checked.error && <p className="text-sm text-danger">{checked.error}</p>}
        <a href={`/login?next=${encodeURIComponent(next)}`} className="block text-center text-sm text-muted underline">Usar outro e-mail ou pedir de novo</a>
      </form>
    );
  }

  return (
    <form action={sendAction} className="mt-5 space-y-3">
      <input type="hidden" name="next" value={next} />
      <label className="label" htmlFor="email">E-mail</label>
      <input id="email" name="email" type="email" required autoComplete="email" className="input" placeholder="voce@imobiliaria.com.br" />
      <button className="btn-primary w-full" disabled={sending}>{sending ? "Enviando..." : "Receber código de acesso"}</button>
      {sent.error && <p className="text-sm text-danger">{sent.error}</p>}
    </form>
  );
}
