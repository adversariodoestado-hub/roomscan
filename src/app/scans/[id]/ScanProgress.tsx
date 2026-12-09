"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";

type State = { status: string; stage: string | null; progress: number; error_message: string | null };

export function ScanProgress({ scanId, initial }: { scanId: string; initial: State }) {
  const router = useRouter();
  const [s, setS] = useState(initial);

  useEffect(() => {
    if (s.status === "pronto" || s.status === "falhou") return;
    const supabase = supabaseBrowser();
    const id = setInterval(async () => {
      const { data } = await supabase.from("scans").select("status, stage, progress, error_message").eq("id", scanId).single();
      if (!data) return;
      setS(data);
      if (data.status === "pronto") router.refresh();
    }, 5000);
    return () => clearInterval(id);
  }, [scanId, s.status, router]);

  if (s.status === "falhou") {
    return (
      <div className="card max-w-lg">
        <p className="font-medium text-danger">Não deu certo desta vez.</p>
        <p className="mt-1 text-sm text-muted">{s.error_message ?? "Não conseguimos montar o modelo."}</p>
        <p className="mt-3 text-sm text-muted">Dicas: grave com boa luz, ande devagar e cubra todas as paredes. O crédito foi devolvido.</p>
        <Link href="/novo" className="btn-primary mt-4">Gravar de novo</Link>
      </div>
    );
  }
  return (
    <div className="card max-w-lg">
      <p className="font-medium">{s.stage ?? "Na fila"}</p>
      <div className="mt-3 h-2 rounded-full bg-paper"><div className="h-2 rounded-full bg-brand transition-all" style={{ width: `${Math.max(3, s.progress)}%` }} /></div>
      <p className="mt-3 text-sm text-muted">Leva cerca de 15 minutos. Você pode fechar esta página: o cômodo aparece pronto no painel.</p>
    </div>
  );
}

export function StartButton({ scanId, path, contentType }: { scanId: string; path: string; contentType: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function go() {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/scans/${scanId}/start`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ path, contentType }) });
    const body = await res.json().catch(() => ({}));
    setBusy(false);
    if (res.status === 402) return setError("Sem créditos. Compre um pacote em Créditos.");
    if (!res.ok) return setError(body.error ?? "Não foi possível iniciar.");
    router.refresh();
  }
  return (
    <div className="mt-4">
      <button className="btn-primary" disabled={busy} onClick={go}>{busy ? "Iniciando..." : "Montar o 3D (1 crédito)"}</button>
      {error && <p className="mt-2 text-sm text-danger">{error} <Link href="/cobranca" className="underline">Comprar</Link></p>}
    </div>
  );
}
