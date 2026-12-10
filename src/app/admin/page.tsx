import Link from "next/link";
import { AppShell, StatusPill } from "@/components/AppShell";
import { requireAdmin } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { acknowledgeAlert } from "./actions";

export const metadata = { title: "Admin" };

type Overview = Record<string, number>;
const TILES: [string, string, (v: number) => string][] = [
  ["new_users", "Novos usuários (24h)", String],
  ["scans_created", "Cômodos criados (24h)", String],
  ["scans_ready", "Prontos (24h)", String],
  ["scans_failed", "Falharam (24h)", String],
  ["queue", "Na fila agora", String],
  ["open_errors", "Erros abertos", String],
  ["failed_logins", "Logins recusados (24h)", String],
  ["open_alerts", "Alertas abertos", String],
  ["cost_usd", "Custo fornecedor (24h)", (v) => `US$ ${Number(v).toFixed(2)}`],
  ["credits_sold", "Créditos vendidos (24h)", String],
];

export default async function AdminHome() {
  await requireAdmin();
  const supabase = await supabaseServer();
  const [{ data: overview, error }, { data: alerts }, { data: failed }] = await Promise.all([
    supabase.rpc("admin_overview"),
    supabase.from("alert_events").select("id, title, severity, created_at, event_key").eq("acknowledged", false).order("created_at", { ascending: false }).limit(20),
    supabase.from("scans").select("id, room_name, status, stage, updated_at").in("status", ["falhou", "processando", "na_fila"]).order("updated_at", { ascending: false }).limit(15),
  ]);
  const o = (overview ?? {}) as Overview;
  return (
    <AppShell admin>
      <h1 className="text-2xl font-semibold">Visão geral</h1>
      {error && <p className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-danger">{error.message}</p>}
      <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-5">
        {TILES.map(([k, label, fmt]) => (
          <div key={k} className="card p-4">
            <p className="text-xs text-muted">{label}</p>
            <p className={`mt-1 text-2xl font-semibold ${(k === "scans_failed" || k === "open_alerts") && o[k] > 0 ? "text-danger" : ""}`}>{fmt(o[k] ?? 0)}</p>
          </div>
        ))}
      </div>

      <div className="mt-6 grid gap-6 md:grid-cols-2">
        <section className="card">
          <h2 className="font-semibold">Alertas</h2>
          <ul className="mt-2 divide-y divide-line text-sm">
            {(alerts ?? []).map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-3 py-2">
                <span><span className={`pill mr-2 ${a.severity === "critical" ? "bg-red-50 text-danger" : "bg-amber-50 text-warn"}`}>{a.severity}</span>{a.title}</span>
                <form action={acknowledgeAlert}><input type="hidden" name="id" value={a.id} /><button className="text-xs text-muted underline">ciente</button></form>
              </li>
            ))}
            {!alerts?.length && <li className="py-2 text-muted">Nenhum alerta aberto.</li>}
          </ul>
        </section>
        <section className="card">
          <h2 className="font-semibold">Scans em andamento ou com falha</h2>
          <ul className="mt-2 divide-y divide-line text-sm">
            {(failed ?? []).map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-3 py-2">
                <Link href={`/admin/scans/${s.id}`} className="hover:underline">{s.room_name} <span className="text-muted">· {s.stage}</span></Link>
                <StatusPill status={s.status} />
              </li>
            ))}
            {!failed?.length && <li className="py-2 text-muted">Nada pendente.</li>}
          </ul>
        </section>
      </div>
    </AppShell>
  );
}
