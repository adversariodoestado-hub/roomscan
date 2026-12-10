import "server-only";
import { sha256 } from "@/lib/hash";
import { supabaseAdmin } from "@/lib/supabase/admin";

export type ErrorReport = {
  title: string;
  message?: string;
  stack?: string;
  source: "web" | "server" | "worker" | "webhook";
  severity?: "warning" | "error" | "critical";
  pipelineStage?: string;
  userId?: string | null;
  scanId?: string | null;
  url?: string;
  userAgent?: string;
  metadata?: Record<string, unknown>;
};

// Mesma origem + título + primeira linha útil da pilha = mesmo erro.
export function fingerprintOf(r: Pick<ErrorReport, "source" | "title" | "stack" | "pipelineStage">) {
  const frame = (r.stack ?? "").split("\n").map((l) => l.trim()).find((l) => l.startsWith("at ")) ?? "";
  const normalizedTitle = r.title.replace(/[0-9a-f]{8}-[0-9a-f-]{27,}/gi, "<id>").replace(/\d+/g, "<n>");
  return sha256([r.source, r.pipelineStage ?? "", normalizedTitle, frame].join("|")).slice(0, 40);
}

export async function recordError(r: ErrorReport) {
  try {
    await supabaseAdmin().rpc("record_error_event", {
      _fingerprint: fingerprintOf(r),
      _title: r.title,
      _message: r.message ?? null,
      _stack: r.stack ?? null,
      _source: r.source,
      _severity: r.severity ?? "error",
      _pipeline_stage: r.pipelineStage ?? null,
      _user_id: r.userId ?? null,
      _scan_id: r.scanId ?? null,
      _url: r.url ?? null,
      _user_agent: r.userAgent ?? null,
      _release: process.env.RELEASE_VERSION ?? "dev",
      _environment: process.env.NODE_ENV === "production" ? "production" : "development",
      _metadata: r.metadata ?? {},
    });
  } catch (e) {
    // Registrar erro nunca pode derrubar a requisição.
    console.error("[recordError] falhou", e);
  }
}
