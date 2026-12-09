import "server-only";
import { signedModelUrls } from "@/lib/models";
import { supabaseAdmin } from "@/lib/supabase/admin";

// Tour público: lido pelo servidor (visitantes não têm acesso às tabelas) e só se is_public.
export async function loadPublicTour(slug: string, countView: boolean) {
  if (!/^[a-z0-9-]{4,64}$/.test(slug)) return null;
  const db = supabaseAdmin();
  const { data: tour } = await db
    .from("tours")
    .select("id, project_id, slug, is_public, agent_name, agent_contact, views, projects(title, address, price_label, details)")
    .eq("slug", slug)
    .maybeSingle();
  if (!tour?.is_public) return null;
  const { data: scans } = await db.from("scans").select("id, room_name").eq("project_id", tour.project_id).eq("status", "pronto").order("created_at");
  const urls = await signedModelUrls((scans ?? []).map((s) => s.id), 3 * 3600);
  if (countView) await db.from("tours").update({ views: tour.views + 1 }).eq("id", tour.id);
  const project = tour.projects as unknown as { title: string; address: string | null; price_label: string | null; details: string | null };
  return {
    project,
    agentName: tour.agent_name,
    agentContact: tour.agent_contact,
    rooms: (scans ?? []).filter((s) => urls.has(s.id)).map((s) => ({ id: s.id, name: s.room_name, url: urls.get(s.id)! })),
  };
}
