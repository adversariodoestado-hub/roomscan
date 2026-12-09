import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";

// URL temporária do modelo 3D. Só chame depois de conferir que quem pede pode ver o scan.
export async function signedModelUrls(scanIds: string[], seconds = 3600) {
  if (!scanIds.length) return new Map<string, string>();
  const db = supabaseAdmin();
  const { data: assets } = await db.from("scan_assets").select("scan_id, path").eq("kind", "splat").in("scan_id", scanIds);
  const out = new Map<string, string>();
  if (!assets?.length) return out;
  const { data } = await db.storage.from("models").createSignedUrls(assets.map((a) => a.path), seconds);
  for (const a of assets) {
    const s = data?.find((d) => d.path === a.path)?.signedUrl;
    if (s) out.set(a.scan_id, s);
  }
  return out;
}
