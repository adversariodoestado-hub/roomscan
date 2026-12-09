import { AppShell } from "@/components/AppShell";
import { requireUser } from "@/lib/auth";
import { brl, PACKS } from "@/lib/billing";
import { supabaseServer } from "@/lib/supabase/server";
import { BuyButton } from "./BuyButton";

export const metadata = { title: "Créditos" };

const REASON: Record<string, string> = { purchase: "Compra", scan: "Cômodo montado", refund: "Devolução", admin_grant: "Cortesia", signup_bonus: "Bônus" };

export default async function CobrancaPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const supabase = await supabaseServer();
  const [{ data: balance }, { data: ledger }] = await Promise.all([
    supabase.rpc("credit_balance", { _user_id: user.id }),
    supabase.from("credit_ledger").select("id, delta, reason, note, created_at").order("created_at", { ascending: false }).limit(50),
  ]);
  return (
    <AppShell>
      <h1 className="text-2xl font-semibold">Créditos</h1>
      <p className="text-sm text-muted">Saldo: {balance ?? 0} crédito(s). 1 crédito = 1 cômodo montado. Se der erro, o crédito volta.</p>
      {sp.ok && <p className="mt-4 rounded-lg bg-brand-soft p-3 text-sm text-brand">Pagamento recebido. Os créditos aparecem em alguns segundos.</p>}
      <div className="mt-6 grid gap-4 md:grid-cols-3">
        {PACKS.map((p) => (
          <div key={p.id} className="card">
            <p className="font-semibold">{p.label}</p>
            <p className="mt-1 text-2xl font-semibold">{brl(p.priceCents)}</p>
            <p className="text-sm text-muted">{brl(p.priceCents / p.credits)} por cômodo</p>
            <BuyButton pack={p.id} />
          </div>
        ))}
      </div>
      <h2 className="mt-8 font-semibold">Histórico</h2>
      <table className="mt-2 w-full text-sm">
        <tbody className="divide-y divide-line">
          {(ledger ?? []).map((l) => (
            <tr key={l.id}>
              <td className="py-2 text-muted">{new Date(l.created_at).toLocaleString("pt-BR")}</td>
              <td className="py-2">{REASON[l.reason] ?? l.reason}{l.note ? ` · ${l.note}` : ""}</td>
              <td className={`py-2 text-right font-medium ${l.delta > 0 ? "text-brand" : ""}`}>{l.delta > 0 ? `+${l.delta}` : l.delta}</td>
            </tr>
          ))}
          {!ledger?.length && <tr><td className="py-2 text-muted">Nada por aqui ainda.</td></tr>}
        </tbody>
      </table>
    </AppShell>
  );
}
