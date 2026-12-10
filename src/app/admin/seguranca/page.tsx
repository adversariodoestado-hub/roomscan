import { AppShell } from "@/components/AppShell";
import { requireAdmin } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { blockIpAction, unblockIpAction, unlockAccountAction, updateSettingsAction } from "../actions";
import { TotpForm } from "../TotpForm";

export const metadata = { title: "Segurança · Admin" };
const when = (s: string) => new Date(s).toLocaleString("pt-BR");

export default async function AdminSecurity() {
  await requireAdmin();
  const supabase = await supabaseServer();
  const [{ data: settings }, { data: attempts }, { data: ips }, { data: locks }, { data: auditLog }] = await Promise.all([
    supabase.from("security_settings").select("*").single(),
    supabase.from("auth_attempts").select("email_masked, ip_address, success, blocked, block_reason, created_at").order("created_at", { ascending: false }).limit(40),
    supabase.from("blocked_ips").select("ip_address, reason, automatic, blocked_until").order("created_at", { ascending: false }),
    supabase.from("account_locks").select("email_hash, email_masked, reason, locked_until").order("updated_at", { ascending: false }),
    supabase.from("security_audit_log").select("user_id, module, action, severity, resource_type, resource_id, ip_address, created_at").order("created_at", { ascending: false }).limit(60),
  ]);
  const fields: [string, string][] = [
    ["max_login_attempts", "Tentativas de login por janela"],
    ["max_scans_per_hour", "Cômodos por usuário por hora"],
    ["max_uploads_per_hour_ip", "Envios por IP por hora"],
    ["daily_gpu_budget_usd", "Orçamento diário do fornecedor (US$)"],
    ["capture_retention_days", "Dias para guardar os vídeos"],
  ];
  return (
    <AppShell admin>
      <h1 className="text-2xl font-semibold">Segurança</h1>
      <div className="mt-4 grid gap-6 lg:grid-cols-2">
        <section className="card">
          <h2 className="mb-3 font-semibold">Limites</h2>
          <TotpForm action={updateSettingsAction} label="Salvar">
            {fields.map(([k, label]) => (
              <label key={k} className="flex items-center justify-between gap-3 text-sm">
                {label}
                <input name={k} type="number" step="any" defaultValue={settings?.[k] ?? ""} className="input w-28" />
              </label>
            ))}
          </TotpForm>
        </section>
        <section className="card space-y-4">
          <h2 className="font-semibold">IPs bloqueados</h2>
          <ul className="divide-y divide-line text-sm">
            {(ips ?? []).map((ip) => (
              <li key={ip.ip_address} className="py-2">
                <p><span className="font-mono">{ip.ip_address}</span> <span className="text-muted">· {ip.reason} · até {ip.blocked_until ? when(ip.blocked_until) : "sempre"}</span></p>
                <TotpForm action={unblockIpAction} label="Liberar"><input type="hidden" name="ip" value={ip.ip_address} /></TotpForm>
              </li>
            ))}
            {!ips?.length && <li className="py-2 text-muted">Nenhum.</li>}
          </ul>
          <TotpForm action={blockIpAction} label="Bloquear" danger>
            <div className="flex gap-2">
              <input name="ip" required placeholder="IP" className="input" />
              <input name="hours" type="number" min={0} defaultValue={24} className="input w-24" title="Horas (0 = sempre)" />
            </div>
          </TotpForm>
          <h2 className="font-semibold">Contas travadas</h2>
          <ul className="divide-y divide-line text-sm">
            {(locks ?? []).filter((l) => l.locked_until && new Date(l.locked_until) > new Date()).map((l) => (
              <li key={l.email_hash} className="py-2">
                <p>{l.email_masked} <span className="text-muted">· até {when(l.locked_until!)}</span></p>
                <TotpForm action={unlockAccountAction} label="Destravar"><input type="hidden" name="emailHash" value={l.email_hash} /></TotpForm>
              </li>
            ))}
          </ul>
        </section>
        <section className="card overflow-x-auto">
          <h2 className="font-semibold">Tentativas de login</h2>
          <table className="mt-2 w-full text-xs">
            <tbody className="divide-y divide-line">
              {(attempts ?? []).map((a, i) => (
                <tr key={i}>
                  <td className="py-1.5 text-muted">{when(a.created_at)}</td>
                  <td>{a.email_masked}</td>
                  <td className="font-mono">{a.ip_address}</td>
                  <td className={a.success ? "text-brand" : a.blocked ? "text-danger" : "text-muted"}>{a.success ? "entrou" : a.blocked ? `bloqueado (${a.block_reason})` : "link pedido"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <section className="card overflow-x-auto">
          <h2 className="font-semibold">Auditoria</h2>
          <p className="text-xs text-muted">Registro imutável: ninguém altera nem apaga.</p>
          <table className="mt-2 w-full text-xs">
            <tbody className="divide-y divide-line">
              {(auditLog ?? []).map((a, i) => (
                <tr key={i}>
                  <td className="py-1.5 text-muted">{when(a.created_at)}</td>
                  <td className="font-mono">{a.user_id?.slice(0, 8) ?? "-"}</td>
                  <td className={a.severity === "critical" ? "text-danger" : a.severity === "warning" ? "text-warn" : ""}>{a.module}.{a.action}</td>
                  <td className="font-mono text-muted">{a.resource_type ? `${a.resource_type}:${String(a.resource_id).slice(0, 8)}` : ""}</td>
                  <td className="font-mono text-muted">{a.ip_address}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
    </AppShell>
  );
}
