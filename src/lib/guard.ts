import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";

// Limite de chamadas por janela (contador no banco, vale entre instâncias).
export async function allow(bucket: string, limit: number, windowSeconds: number) {
  const { data, error } = await supabaseAdmin().rpc("rate_limit_hit", { _bucket: bucket, _limit: limit, _window_seconds: windowSeconds });
  if (error) {
    console.error("[rate_limit] falhou", error.message);
    return true; // falha aberta para não derrubar o app; o erro aparece no log
  }
  return data === true;
}

export async function isIpBlocked(ip: string) {
  if (!ip || ip === "unknown") return false;
  const { data } = await supabaseAdmin().from("blocked_ips").select("blocked_until").eq("ip_address", ip).maybeSingle();
  if (!data) return false;
  return !data.blocked_until || new Date(data.blocked_until) > new Date();
}

export async function settings() {
  const { data, error } = await supabaseAdmin().from("security_settings").select("*").single();
  if (error || !data) throw new Error(`Não consegui ler security_settings: ${error?.message ?? "linha ausente"}`);
  return data as {
    max_login_attempts: number;
    login_window_minutes: number;
    account_lock_minutes: number;
    ip_block_minutes: number;
    max_scans_per_hour: number;
    max_uploads_per_hour_ip: number;
    daily_gpu_budget_usd: number;
  };
}
