import Link from "next/link";
import { notFound } from "next/navigation";
import { AppShell, StatusPill } from "@/components/AppShell";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { grantCreditsAction, retryScanAction } from "../../actions";
import { TotpForm } from "../../TotpForm";

export const metadata = { title: "Debug do scan · Admin" };

// Tela de debug: tudo o que aconteceu com um cômodo, do envio ao modelo pronto.
export default async function AdminScanDebug({ params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await supabaseServer();
  const { data: scan } = await supabase.from("scans").select("*").eq("id", id).maybeSingle();
  if (!scan) notFound();
  const [{ data: assets }, { data: jobs }, { data: errors }, { data: ledger }, { data: balance }] = await Promise.all([
    supabase.from("scan_assets").select("kind, bucket, path, bytes, format, created_at").eq("scan_id", id),
    supabase.from("jobs").select("*").eq("scan_id", id).order("created_at", { ascending: false }),
    supabase.from("error_events").select("id, title, message, occurrences, last_seen_at, resolved, pipeline_stage").eq("scan_id", id).order("last_seen_at", { ascending: false }),
    supabase.from("credit_ledger").select("delta, reason, created_at").eq("scan_id", id),
    supabase.rpc("credit_balance", { _user_id: scan.owner_id }),
  ]);
  const jobIds = (jobs ?? []).map((j) => j.id);
  const { data: events } = jobIds.length
    ? await supabase.from("job_events").select("job_id, level, message, data, created_at").in("job_id", jobIds).order("created_at")
    : { data: [] };
  await audit({ userId: admin.id, module: "admin", action: "scan_debug_view", resourceType: "scan", resourceId: id });

  return (
    <AppShell admin>
      <Link href="/admin/scans" className="text-sm text-muted">← Scans</Link>
      <div className="mt-2 flex items-center gap-3">
        <h1 className="text-2xl font-semibold">{scan.room_name}</h1>
        <StatusPill status={scan.status} />
      </div>
      <p className="font-mono text-xs text-muted">scan {scan.id} · usuário {scan.owner_id} · saldo {balance ?? 0}</p>

      <div className="mt-6 grid gap-6 lg:grid-cols-[2fr_1fr]">
        <div className="space-y-6">
          <section className="card">
            <h2 className="font-semibold">Linha do tempo</h2>
            <ol className="mt-3 space-y-2 text-sm">
              {(events ?? []).map((e, i) => (
                <li key={i} className="flex gap-3">
                  <span className="w-36 shrink-0 font-mono text-xs text-muted">{new Date(e.created_at).toLocaleString("pt-BR")}</span>
                  <span className={e.level === "error" ? "text-danger" : e.level === "warning" ? "text-warn" : ""}>
                    {e.message}
                    {Object.keys(e.data ?? {}).length > 0 && <code className="ml-2 text-xs text-muted">{JSON.stringify(e.data)}</code>}
                  </span>
                </li>
              ))}
              {!events?.length && <li className="text-muted">Sem eventos.</li>}
            </ol>
          </section>
          <section className="card overflow-x-auto">
            <h2 className="font-semibold">Jobs</h2>
            <table className="mt-2 w-full text-xs">
              <thead className="text-left text-muted"><tr><th>estado</th><th>fornecedor</th><th>id externo</th><th>tentativas</th><th>custo</th><th>último erro</th></tr></thead>
              <tbody className="divide-y divide-line">
                {(jobs ?? []).map((j) => (
                  <tr key={j.id}><td className="py-1.5">{j.state}</td><td>{j.provider} / {j.preset}</td><td className="font-mono">{j.provider_job_id ?? "-"}</td><td>{j.attempts}</td><td>{j.cost_usd ? `US$ ${j.cost_usd}` : "-"}</td><td className="text-danger">{j.last_error ?? ""}</td></tr>
                ))}
              </tbody>
            </table>
          </section>
          <section className="card">
            <h2 className="font-semibold">Erros ligados a este scan</h2>
            <ul className="mt-2 space-y-1 text-sm">
              {(errors ?? []).map((e) => (
                <li key={e.id}><Link href={`/admin/erros?id=${e.id}`} className="hover:underline">{e.title}</Link> <span className="text-muted">×{e.occurrences} · {e.pipeline_stage ?? "-"}{e.resolved ? " · resolvido" : ""}</span></li>
              ))}
              {!errors?.length && <li className="text-muted">Nenhum.</li>}
            </ul>
          </section>
        </div>
        <div className="space-y-6">
          <section className="card text-sm">
            <h2 className="font-semibold">Captura</h2>
            <pre className="mt-2 overflow-x-auto rounded bg-paper p-2 text-xs">{JSON.stringify(scan.capture_quality, null, 2)}</pre>
            <h3 className="mt-3 font-medium">Arquivos</h3>
            <ul className="mt-1 space-y-1 text-xs">
              {(assets ?? []).map((a) => <li key={a.kind}><b>{a.kind}</b> {a.format} · {a.bytes ? `${(a.bytes / 1e6).toFixed(1)} MB` : "?"}</li>)}
            </ul>
            <h3 className="mt-3 font-medium">Créditos do scan</h3>
            <ul className="mt-1 text-xs">{(ledger ?? []).map((l, i) => <li key={i}>{l.reason} {l.delta}</li>)}</ul>
          </section>
          <section className="card">
            <h2 className="mb-2 font-semibold">Reprocessar</h2>
            <TotpForm action={retryScanAction} label="Reprocessar">
              <input type="hidden" name="scanId" value={id} />
              <p className="text-xs text-muted">Cancela o job atual e cria outro. Cobra 1 crédito se o anterior foi devolvido.</p>
            </TotpForm>
          </section>
          <section className="card">
            <h2 className="mb-2 font-semibold">Dar créditos ao usuário</h2>
            <TotpForm action={grantCreditsAction} label="Lançar">
              <input type="hidden" name="userId" value={scan.owner_id} />
              <input name="amount" type="number" min={1} max={50} defaultValue={1} className="input" />
              <input name="note" required minLength={3} maxLength={200} placeholder="Motivo" className="input" />
            </TotpForm>
          </section>
        </div>
      </div>
    </AppShell>
  );
}
