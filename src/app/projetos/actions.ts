"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { requireUser } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { supabaseServer } from "@/lib/supabase/server";

const projectSchema = z.object({
  title: z.string().trim().min(1).max(160),
  address: z.string().trim().max(300).optional(),
  priceLabel: z.string().trim().max(60).optional(),
  details: z.string().trim().max(300).optional(),
});

export async function createProject(input: z.input<typeof projectSchema>) {
  const user = await requireUser();
  const p = projectSchema.parse(input);
  const supabase = await supabaseServer();
  const { data, error } = await supabase
    .from("projects")
    .insert({ owner_id: user.id, title: p.title, address: p.address || null, price_label: p.priceLabel || null, details: p.details || null })
    .select("id")
    .single();
  if (error) throw new Error("Não foi possível criar o imóvel.");
  revalidatePath("/painel");
  return data.id as string;
}

export async function deleteScan(scanId: string) {
  const user = await requireUser();
  const id = z.uuid().parse(scanId);
  const supabase = await supabaseServer();
  // RLS: só enxerga (e apaga) se for do usuário.
  const { data: assets } = await supabase.from("scan_assets").select("bucket, path").eq("scan_id", id);
  const { data: deleted, error } = await supabase.from("scans").delete().eq("id", id).select("id");
  if (error || !deleted?.length) throw new Error("Não foi possível apagar.");
  const db = supabaseAdmin();
  for (const bucket of ["captures", "models"]) {
    const paths = (assets ?? []).filter((a) => a.bucket === bucket).map((a) => a.path);
    if (paths.length) await db.storage.from(bucket).remove(paths);
  }
  await audit({ userId: user.id, module: "scans", action: "delete", resourceType: "scan", resourceId: scanId });
  revalidatePath("/painel");
}

const slugify = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);

export async function saveTour(form: FormData) {
  const user = await requireUser();
  const projectId = z.uuid().parse(form.get("projectId"));
  const isPublic = form.get("isPublic") === "on";
  const agentName = z.string().trim().max(80).parse(form.get("agentName") ?? "");
  const agentContact = z.string().trim().max(120).parse(form.get("agentContact") ?? "");
  const supabase = await supabaseServer();
  const { data: project } = await supabase.from("projects").select("id, title").eq("id", projectId).single();
  if (!project) throw new Error("Imóvel não encontrado.");
  const { data: existing } = await supabase.from("tours").select("id, slug").eq("project_id", projectId).maybeSingle();
  if (existing) {
    await supabase.from("tours").update({ is_public: isPublic, agent_name: agentName || null, agent_contact: agentContact || null }).eq("id", existing.id);
  } else {
    const rand = crypto.randomUUID().slice(0, 6);
    const slug = `${slugify(project.title) || "imovel"}-${rand}`;
    await supabase.from("tours").insert({ owner_id: user.id, project_id: projectId, slug, is_public: isPublic, agent_name: agentName || null, agent_contact: agentContact || null });
  }
  await audit({ userId: user.id, module: "tours", action: isPublic ? "publish" : "unpublish", resourceType: "project", resourceId: projectId });
  revalidatePath(`/projetos/${projectId}`);
}
