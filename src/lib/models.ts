import "server-only";
import type { ModelView } from "@/lib/reconstruction/types";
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

// Ponto de vista inicial de cada modelo (quando o reconstrutor informou).
export async function modelViews(scanIds: string[]) {
  const out = new Map<string, ModelView>();
  if (!scanIds.length) return out;
  const { data } = await supabaseAdmin().from("scan_assets").select("scan_id, view").eq("kind", "splat").in("scan_id", scanIds);
  for (const a of data ?? []) if (a.view) out.set(a.scan_id, a.view as ModelView);
  return out;
}
