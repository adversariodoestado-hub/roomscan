"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";

export function MfaSetup() {
  const router = useRouter();
  const [factorId, setFactorId] = useState<string | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const supabase = supabaseBrowser();
    (async () => {
      const { data } = await supabase.auth.mfa.listFactors();
      const verified = data?.totp?.find((f) => f.status === "verified");
      if (verified) return setFactorId(verified.id);
      // Remove cadastros pela metade antes de começar outro.
      for (const f of data?.all ?? []) if (f.status !== "verified") await supabase.auth.mfa.unenroll({ factorId: f.id });
      const { data: enrolled, error } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: `RoomScan ${new Date().toISOString().slice(0, 10)}` });
      if (error || !enrolled) return setError("Não foi possível iniciar o cadastro do autenticador.");
      setFactorId(enrolled.id);
      setQr(enrolled.totp.qr_code);
      setSecret(enrolled.totp.secret);
    })();
  }, []);

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    if (!factorId) return;
    setBusy(true);
    setError(null);
    const { error } = await supabaseBrowser().auth.mfa.challengeAndVerify({ factorId, code });
    setBusy(false);
    if (error) return setError("Código inválido. Confira o horário do celular e tente de novo.");
    router.replace("/admin");
    router.refresh();
  }

  return (
    <form onSubmit={verify} className="mt-5 space-y-3">
      {qr && (
        <div className="space-y-2 text-sm">
          <p>1. Escaneie com o Google Authenticator, 1Password ou similar.</p>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={qr} alt="QR code do autenticador" className="mx-auto h-44 w-44" />
          {secret && <p className="break-all text-center font-mono text-xs text-muted">{secret}</p>}
          <p>2. Digite o código de 6 dígitos.</p>
        </div>
      )}
      <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" className="input text-center font-mono text-lg tracking-widest" placeholder="000000" />
      <button className="btn-primary w-full" disabled={busy || code.length !== 6 || !factorId}>{busy ? "Verificando..." : "Entrar no admin"}</button>
      {error && <p className="text-sm text-danger">{error}</p>}
    </form>
  );
}
