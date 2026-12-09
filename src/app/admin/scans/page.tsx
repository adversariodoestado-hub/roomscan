import Link from "next/link";
import { AppShell, StatusPill } from "@/components/AppShell";
import { requireAdmin } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";

export const metadata = { title: "Scans · Admin" };

export default async function AdminScans({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdmin();
  const sp = await searchParams;
  const status = typeof sp.status === "string" ? sp.status : undefined;
  const supabase = await supabaseServer();
  let q = supabase.from("scans").select("id, owner_id, room_name, status, stage, progress, created_at").order("created_at", { ascending: false }).limit(100);
  if (status) q = q.eq("status", status);
  const { data: scans } = await q;
  return (
    <AppShell admin>
      <h1 className="text-2xl font-semibold">Scans</h1>
      <div className="mt-3 flex flex-wrap gap-2 text-sm">
        {["", "na_fila", "processando", "pronto", "falhou", "enviando"].map((s) => (
          <Link key={s} href={s ? `/admin/scans?status=${s}` : "/admin/scans"} className={`pill ${status === s || (!status && !s) ? "bg-ink text-white" : "border border-line bg-white"}`}>{s || "todos"}</Link>
        ))}
      </div>
      <table className="mt-4 w-full text-sm">
        <thead className="text-left text-muted"><tr><th className="py-2">Cômodo</th><th>Status</th><th>Etapa</th><th>Usuário</th><th>Criado</th></tr></thead>
        <tbody className="divide-y divide-line">
          {(scans ?? []).map((s) => (
            <tr key={s.id}>
              <td className="py-2"><Link href={`/admin/scans/${s.id}`} className="hover:underline">{s.room_name}</Link></td>
              <td><StatusPill status={s.status} /></td>
              <td className="text-muted">{s.stage} {s.progress ? `(${s.progress}%)` : ""}</td>
              <td className="font-mono text-xs text-muted">{s.owner_id.slice(0, 8)}</td>
              <td className="text-muted">{new Date(s.created_at).toLocaleString("pt-BR")}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </AppShell>
  );
}
