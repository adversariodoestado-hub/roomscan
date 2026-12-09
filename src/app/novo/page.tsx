import { AppShell } from "@/components/AppShell";
import { requireUser } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { NewScanFlow } from "./NewScanFlow";

export const metadata = { title: "Novo cômodo" };

export default async function NovoPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const supabase = await supabaseServer();
  const [{ data: projects }, { data: balance }] = await Promise.all([
    supabase.from("projects").select("id, title").order("created_at", { ascending: false }),
    supabase.rpc("credit_balance", { _user_id: user.id }),
  ]);
  return (
    <AppShell>
      <h1 className="text-2xl font-semibold">Novo cômodo</h1>
      <p className="mt-1 text-sm text-muted">Cada cômodo montado usa 1 crédito. Você tem {balance ?? 0}.</p>
      <NewScanFlow
        projects={projects ?? []}
        defaultProjectId={typeof sp.projeto === "string" ? sp.projeto : undefined}
        supabaseUrl={process.env.NEXT_PUBLIC_SUPABASE_URL!}
      />
    </AppShell>
  );
}
