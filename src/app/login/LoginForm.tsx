"use client";
import { useActionState, useState } from "react";
import { sendMagicLink, verifyCode, type LoginState } from "./actions";

export function LoginForm({ next }: { next: string }) {
  const [sent, sendAction, sending] = useActionState<LoginState, FormData>(sendMagicLink, {});
  const [checked, verifyAction, verifying] = useActionState<LoginState, FormData>(verifyCode, {});
  const [typedEmail, setTypedEmail] = useState("");
  const [hasCode, setHasCode] = useState(false);
  const email = checked.email ?? sent.email ?? (hasCode && typedEmail ? typedEmail.trim().toLowerCase() : undefined);

  if (email) {
    return (
      <form action={verifyAction} className="mt-5 space-y-3">
        <input type="hidden" name="next" value={sent.next ?? next} />
        <input type="hidden" name="email" value={email} />
        {sent.message && <p className="rounded-lg bg-brand-soft p-3 text-sm text-brand">{sent.message}</p>}
        {sent.error && !checked.error && <p className="text-sm text-danger">{sent.error}</p>}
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
      <input id="email" name="email" type="email" required autoComplete="email" className="input" placeholder="voce@imobiliaria.com.br" value={typedEmail} onChange={(e) => setTypedEmail(e.target.value)} />
      <button className="btn-primary w-full" disabled={sending}>{sending ? "Enviando..." : "Receber código de acesso"}</button>
      {sent.error && <p className="text-sm text-danger">{sent.error}</p>}
      <button
        type="button"
        className="block w-full text-center text-sm text-muted underline disabled:opacity-50"
        disabled={!/^\S+@\S+\.\S+$/.test(typedEmail.trim())}
        onClick={() => setHasCode(true)}
      >
        Já tenho um código
      </button>
    </form>
  );
}
