"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth";
import { retryScan } from "@/lib/jobs";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { supabaseServer } from "@/lib/supabase/server";

export type AdminResult = { ok?: string; error?: string };

// Ações sensíveis pedem o código do autenticador de novo (como o admin-debug do NutriSoftPED).
async function confirmTotp(code: unknown) {
  const parsed = z.string().regex(/^\d{6}$/).safeParse(code);
  if (!parsed.success) return false;
  const supabase = await supabaseServer();
  const { data } = await supabase.auth.mfa.listFactors();
  const factor = data?.totp?.find((f) => f.status === "verified");
  if (!factor) return false;
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code: parsed.data });
  return !error;
}

async function guarded(form: FormData, action: string, run: (adminId: string) => Promise<{ resourceType: string; resourceId: string; next?: unknown; message: string }>): Promise<AdminResult> {
  const admin = await requireAdmin();
  if (!(await confirmTotp(form.get("code")))) {
    await audit({ userId: admin.id, module: "admin", action: `${action}_denied`, severity: "warning", metadata: { reason: "totp_invalid" } });
    return { error: "Código do autenticador inválido." };
  }
  try {
    const r = await run(admin.id);
    await audit({ userId: admin.id, module: "admin", action, severity: "warning", resourceType: r.resourceType, resourceId: r.resourceId, next: r.next });
    revalidatePath("/admin", "layout");
    return { ok: r.message };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function retryScanAction(_: AdminResult, form: FormData) {
  return guarded(form, "scan_retry", async () => {
    const scanId = z.uuid().parse(form.get("scanId"));
    const result = await retryScan(scanId);
    return { resourceType: "scan", resourceId: scanId, next: { result }, message: result === "queued" ? "Scan recolocado na fila." : `Resultado: ${result}` };
  });
}

export async function grantCreditsAction(_: AdminResult, form: FormData) {
  return guarded(form, "credits_grant", async (adminId) => {
    const userId = z.uuid().parse(form.get("userId"));
    const amount = z.coerce.number().int().min(1).max(50).parse(form.get("amount"));
    const note = z.string().trim().min(3).max(200).parse(form.get("note"));
    const { error } = await supabaseAdmin().from("credit_ledger").insert({ user_id: userId, delta: amount, reason: "admin_grant", note: `${note} (por ${adminId.slice(0, 8)})` });
    if (error) throw new Error("Não foi possível lançar os créditos.");
    return { resourceType: "user", resourceId: userId, next: { amount, note }, message: `${amount} crédito(s) lançado(s).` };
  });
}

export async function unblockIpAction(_: AdminResult, form: FormData) {
  return guarded(form, "ip_unblock", async () => {
    const ip = z.string().max(64).parse(form.get("ip"));
    await supabaseAdmin().from("blocked_ips").delete().eq("ip_address", ip);
    return { resourceType: "ip", resourceId: ip, message: "IP liberado." };
  });
}

export async function blockIpAction(_: AdminResult, form: FormData) {
  return guarded(form, "ip_block", async (adminId) => {
    const ip = z.union([z.ipv4(), z.ipv6()]).parse(String(form.get("ip") ?? "").trim());
    const hours = z.coerce.number().int().min(0).max(24 * 365).parse(form.get("hours") ?? 24);
    await supabaseAdmin().from("blocked_ips").upsert(
      { ip_address: ip, reason: "manual", automatic: false, created_by: adminId, blocked_until: hours ? new Date(Date.now() + hours * 3600_000).toISOString() : null },
      { onConflict: "ip_address" },
    );
    return { resourceType: "ip", resourceId: ip, next: { hours }, message: "IP bloqueado." };
  });
}

export async function unlockAccountAction(_: AdminResult, form: FormData) {
  return guarded(form, "account_unlock", async () => {
    const hash = z.string().regex(/^[0-9a-f]{64}$/).parse(form.get("emailHash"));
    await supabaseAdmin().from("account_locks").delete().eq("email_hash", hash);
    return { resourceType: "account_lock", resourceId: hash.slice(0, 12), message: "Conta destravada." };
  });
}

export async function updateSettingsAction(_: AdminResult, form: FormData) {
  return guarded(form, "settings_update", async () => {
    const n = (k: string, min: number, max: number) => z.coerce.number().min(min).max(max).parse(form.get(k));
    const next = {
      max_login_attempts: n("max_login_attempts", 3, 50),
      max_scans_per_hour: n("max_scans_per_hour", 1, 500),
      max_uploads_per_hour_ip: n("max_uploads_per_hour_ip", 1, 1000),
      daily_gpu_budget_usd: n("daily_gpu_budget_usd", 0, 100000),
      capture_retention_days: n("capture_retention_days", 1, 365),
    };
    const db = supabaseAdmin();
    const { data: prev } = await db.from("security_settings").select("*").single();
    await db.from("security_settings").update(next).eq("singleton", true);
    return { resourceType: "security_settings", resourceId: String(prev?.id ?? ""), next, message: "Configurações salvas." };
  });
}

// Ações leves (sem código): só marcam leitura. Mesmo assim vão para a auditoria.
export async function resolveError(form: FormData) {
  const admin = await requireAdmin();
  const id = z.uuid().parse(form.get("id"));
  const supabase = await supabaseServer();
  await supabase.from("error_events").update({ resolved: true, resolved_at: new Date().toISOString(), resolved_by: admin.id }).eq("id", id);
  await audit({ userId: admin.id, module: "admin", action: "error_resolve", resourceType: "error_event", resourceId: id });
  revalidatePath("/admin/erros");
}

export async function acknowledgeAlert(form: FormData) {
  const admin = await requireAdmin();
  const id = z.uuid().parse(form.get("id"));
  const supabase = await supabaseServer();
  await supabase.from("alert_events").update({ acknowledged: true, acknowledged_at: new Date().toISOString(), acknowledged_by: admin.id }).eq("id", id);
  await audit({ userId: admin.id, module: "admin", action: "alert_ack", resourceType: "alert_event", resourceId: id });
  revalidatePath("/admin");
}
