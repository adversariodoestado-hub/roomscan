"use client";
import { useEffect } from "react";

// Manda erros não tratados do navegador para /api/errors (aparecem no painel admin).
export function reportError(title: string, extra: { message?: string; stack?: string; stage?: string; scanId?: string } = {}) {
  try {
    const body = JSON.stringify({ title: title.slice(0, 200), url: location.pathname, ...extra, message: extra.message?.slice(0, 2000), stack: extra.stack?.slice(0, 8000) });
    if (navigator.sendBeacon) navigator.sendBeacon("/api/errors", new Blob([body], { type: "application/json" }));
    else void fetch("/api/errors", { method: "POST", headers: { "content-type": "application/json" }, body, keepalive: true });
  } catch {}
}

export function ErrorReporter() {
  useEffect(() => {
    let sent = 0;
    const onError = (e: ErrorEvent) => {
      if (sent++ > 20) return;
      reportError(e.message || "Erro no navegador", { stack: e.error?.stack });
    };
    const onRejection = (e: PromiseRejectionEvent) => {
      if (sent++ > 20) return;
      const r = e.reason as Error | undefined;
      reportError(r?.message || "Promise rejeitada", { stack: r?.stack });
    };
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);
  return null;
}
