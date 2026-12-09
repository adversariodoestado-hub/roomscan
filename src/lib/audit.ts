import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { clientInfo } from "@/lib/request";

type AuditInput = {
  userId: string | null;
  module: string;
  action: string;
  severity?: "info" | "warning" | "critical";
  resourceType?: string;
  resourceId?: string;
  previous?: unknown;
  next?: unknown;
  metadata?: Record<string, unknown>;
};

// Gravado pelo servidor, com IP e navegador. A tabela não aceita UPDATE nem DELETE.
export async function audit(input: AuditInput) {
  const { ip, userAgent } = await clientInfo().catch(() => ({ ip: null, userAgent: null }));
  await supabaseAdmin().from("security_audit_log").insert({
    user_id: input.userId,
    module: input.module,
    action: input.action,
    severity: input.severity ?? "info",
    resource_type: input.resourceType ?? null,
    resource_id: input.resourceId ?? null,
    previous_value: input.previous ?? null,
    new_value: input.next ?? null,
    ip_address: ip,
    user_agent: userAgent,
    metadata: input.metadata ?? {},
  });
}
