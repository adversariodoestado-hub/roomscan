"use client";
import { useActionState } from "react";
import type { AdminResult } from "./actions";

// Formulário de ação sensível: os campos vêm de fora e o código do autenticador é pedido aqui.
export function TotpForm({
  action, children, label, danger = false,
}: { action: (s: AdminResult, f: FormData) => Promise<AdminResult>; children?: React.ReactNode; label: string; danger?: boolean }) {
  const [state, run, pending] = useActionState(action, {});
  return (
    <form action={run} className="space-y-2">
      {children}
      <div className="flex gap-2">
        <input name="code" inputMode="numeric" pattern="\d{6}" maxLength={6} required placeholder="Código 2FA" className="input w-32 font-mono" autoComplete="one-time-code" />
        <button className={danger ? "btn-danger" : "btn-primary"} disabled={pending}>{pending ? "..." : label}</button>
      </div>
      {state.error && <p className="text-sm text-danger">{state.error}</p>}
      {state.ok && <p className="text-sm text-brand">{state.ok}</p>}
    </form>
  );
}
