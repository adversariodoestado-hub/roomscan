import { timingSafeEqual } from "node:crypto";
import { env } from "@/lib/env";
import { fail, ok } from "@/lib/http";
import { supabaseAdmin } from "@/lib/supabase/admin";

function authorized(req: Request) {
  const got = Buffer.from(req.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${env().CRON_SECRET}`);
  return got.length === want.length && timingSafeEqual(got, want);
}

// Diário: apaga vídeos de cômodos já concluídos depois do prazo de retenção (o modelo 3D fica)
// e limpa contadores de rate limit antigos.
export async function GET(req: Request) {
  if (!authorized(req)) return fail(401, "unauthorized");
  const db = supabaseAdmin();
  const { data: s } = await db.from("security_settings").select("capture_retention_days").single();
  const before = new Date(Date.now() - (s?.capture_retention_days ?? 30) * 86400_000).toISOString();
  const { data: old } = await db
    .from("scan_assets")
    .select("id, path, scans!inner(status)")
    .eq("kind", "video")
    .lte("created_at", before)
    .in("scans.status", ["pronto", "falhou"])
    .limit(500);
  if (old?.length) {
    await db.storage.from("captures").remove(old.map((a) => a.path));
    await db.from("scan_assets").delete().in("id", old.map((a) => a.id));
  }
  await db.from("rate_limits").delete().lte("window_start", new Date(Date.now() - 2 * 86400_000).toISOString());
  return ok({ videosRemoved: old?.length ?? 0 });
}
