import Link from "next/link";
import { AppShell, StatusPill } from "@/components/AppShell";
import { adminState, requireUser } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";

export const metadata = { title: "Meus imóveis" };

export default async function PainelPage() {
  const user = await requireUser();
  const supabase = await supabaseServer();
  const [{ data: projects }, { data: scans }, { data: balance }, admin] = await Promise.all([
    supabase.from("projects").select("id, title, address, created_at").order("created_at", { ascending: false }),
    supabase.from("scans").select("id, room_name, status, progress, project_id, created_at").order("created_at", { ascending: false }).limit(200),
    supabase.rpc("credit_balance", { _user_id: user.id }),
    adminState(),
  ]);
  const byProject = new Map<string | null, typeof scans>();
  for (const s of scans ?? []) byProject.set(s.project_id, [...(byProject.get(s.project_id) ?? []), s]);
  const loose = byProject.get(null) ?? [];

  return (
    <AppShell isAdmin={admin !== "not_admin"}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Meus imóveis</h1>
          <p className="text-sm text-muted">{balance ?? 0} crédito(s) · <Link href="/cobranca" className="underline">comprar</Link></p>
        </div>
        <Link href="/novo" className="btn-primary">+ Novo cômodo</Link>
      </div>

      {!projects?.length && !loose.length && (
        <div className="card mt-6 text-center">
          <p className="font-medium">Nenhum imóvel ainda.</p>
          <p className="mt-1 text-sm text-muted">Grave o primeiro cômodo para ver o 3D.</p>
          <Link href="/novo" className="btn-primary mt-4">Gravar o primeiro cômodo</Link>
        </div>
      )}

      <div className="mt-6 grid gap-4 md:grid-cols-2">
        {projects?.map((p) => (
          <div key={p.id} className="card">
            <div className="flex items-start justify-between gap-3">
              <div>
                <Link href={`/projetos/${p.id}`} className="font-semibold hover:underline">{p.title}</Link>
                {p.address && <p className="text-sm text-muted">{p.address}</p>}
              </div>
              <Link href={`/novo?projeto=${p.id}`} className="text-sm text-brand">+ cômodo</Link>
            </div>
            <ul className="mt-3 divide-y divide-line text-sm">
              {(byProject.get(p.id) ?? []).map((s) => (
                <li key={s.id} className="flex items-center justify-between py-2">
                  <Link href={`/scans/${s.id}`} className="hover:underline">{s.room_name}</Link>
                  <StatusPill status={s.status} />
                </li>
              ))}
              {!(byProject.get(p.id) ?? []).length && <li className="py-2 text-muted">Sem cômodos.</li>}
            </ul>
          </div>
        ))}
      </div>
    </AppShell>
  );
}
