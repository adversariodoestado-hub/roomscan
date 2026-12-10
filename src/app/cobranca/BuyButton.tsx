"use client";
import { useState } from "react";

export function BuyButton({ pack }: { pack: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function buy() {
    setBusy(true);
    setError(null);
    const res = await fetch("/api/checkout", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ pack }) });
    const body = await res.json().catch(() => ({}));
    if (res.ok && body.url) return (window.location.href = body.url);
    setBusy(false);
    setError(body.error ?? "Não foi possível abrir o pagamento.");
  }
  return (
    <>
      <button className="btn-primary mt-4 w-full" onClick={buy} disabled={busy}>{busy ? "Abrindo..." : "Comprar"}</button>
      {error && <p className="mt-2 text-sm text-danger">{error}</p>}
    </>
  );
}
