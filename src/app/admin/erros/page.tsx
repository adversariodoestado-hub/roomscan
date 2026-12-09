import Link from "next/link";
import { AppShell } from "@/components/AppShell";
import { requireAdmin } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { resolveError } from "../actions";

export const metadata = { title: "Erros · Admin" };

export default async function AdminErrors({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdmin();
  const sp = await searchParams;
  const showResolved = sp.todos === "1";
  const selected = typeof sp.id === "string" ? sp.id : undefined;
  const supabase = await supabaseServer();
  let q = supabase
    .from("error_events")
    .select("id, title, source, severity, pipeline_stage, occurrences, last_seen_at, resolved, environment")
    .order("last_seen_at", { ascending: false })
    .limit(100);
  if (!showResolved) q = q.eq("resolved", false);
  const { data: errors } = await q;
  const { data: detail } = selected ? await supabase.from("error_events").select("*").eq("id", selected).maybeSingle() : { data: null };

  return (
    <AppShell admin>
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Erros</h1>
        <Link href={showResolved ? "/admin/erros" : "/admin/erros?todos=1"} className="text-sm underline">{showResolved ? "Só abertos" : "Mostrar resolvidos"}</Link>
      </div>
      <div className="mt-4 grid gap-6 lg:grid-cols-[3fr_2fr]">
        <table className="w-full text-sm">
          <thead className="text-left text-muted"><tr><th className="py-2">Erro</th><th>Origem</th><th>Vezes</th><th>Último</th></tr></thead>
          <tbody className="divide-y divide-line">
            {(errors ?? []).map((e) => (
              <tr key={e.id} className={e.id === selected ? "bg-brand-soft" : ""}>
                <td className="py-2">
                  <Link href={`/admin/erros?id=${e.id}${showResolved ? "&todos=1" : ""}`} className="hover:underline">
                    <span className={`pill mr-2 ${e.severity === "critical" ? "bg-red-50 text-danger" : e.severity === "error" ? "bg-amber-50 text-warn" : "bg-paper text-muted"}`}>{e.severity}</span>
                    {e.title}
                  </Link>
                </td>
                <td className="text-muted">{e.source}{e.pipeline_stage ? ` / ${e.pipeline_stage}` : ""}</td>
                <td>{e.occurrences}</td>
                <td className="text-muted">{new Date(e.last_seen_at).toLocaleString("pt-BR")}</td>
              </tr>
            ))}
            {!errors?.length && <tr><td className="py-3 text-muted">Nenhum erro aberto.</td></tr>}
          </tbody>
        </table>
        {detail && (
          <aside className="card space-y-2 text-sm">
            <h2 className="font-semibold">{detail.title}</h2>
            <p className="text-muted">{detail.message}</p>
            <p className="text-xs text-muted">versão {detail.release_version ?? "-"} · {detail.environment} · {detail.url ?? ""}</p>
            {detail.scan_id && <Link href={`/admin/scans/${detail.scan_id}`} className="text-brand underline">Abrir debug do scan</Link>}
            {detail.stack && <pre className="max-h-72 overflow-auto rounded bg-paper p-2 text-xs">{detail.stack}</pre>}
            <pre className="overflow-auto rounded bg-paper p-2 text-xs">{JSON.stringify(detail.metadata, null, 2)}</pre>
            {!detail.resolved && (
              <form action={resolveError}><input type="hidden" name="id" value={detail.id} /><button className="btn-ghost">Marcar como resolvido</button></form>
            )}
          </aside>
        )}
      </div>
    </AppShell>
  );
}
