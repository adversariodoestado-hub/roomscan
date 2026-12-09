import { z } from "zod";
import { audit } from "@/lib/audit";
import { getUser } from "@/lib/auth";
import { allow, isIpBlocked, settings } from "@/lib/guard";
import { fail, ok } from "@/lib/http";
import { clientInfo } from "@/lib/request";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { supabaseServer } from "@/lib/supabase/server";

const body = z.object({
  roomName: z.string().trim().min(1).max(80),
  projectId: z.uuid().nullable().optional(),
  source: z.enum(["video", "upload_video"]),
  contentType: z.enum(["video/mp4", "video/quicktime", "video/webm"]),
});

const EXT: Record<string, string> = { "video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm" };

// Cria o scan (status "enviando") e devolve o caminho onde o navegador deve subir o vídeo.
export async function POST(req: Request) {
  const user = await getUser();
  if (!user) return fail(401, "Faça login de novo.");
  const { ip } = await clientInfo();
  if (await isIpBlocked(ip)) return fail(403, "Acesso bloqueado.");
  const s = await settings();
  if (!(await allow(`scan:user:${user.id}`, s.max_scans_per_hour, 3600)) || !(await allow(`scan:ip:${ip}`, s.max_uploads_per_hour_ip, 3600))) {
    return fail(429, "Muitos cômodos em pouco tempo. Tente de novo em alguns minutos.");
  }

  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail(400, "Dados inválidos.");
  const { roomName, projectId, source, contentType } = parsed.data;

  if (projectId) {
    // Lê com a sessão do usuário: o RLS garante que o imóvel é dele.
    const { data: project } = await (await supabaseServer()).from("projects").select("id").eq("id", projectId).maybeSingle();
    if (!project) return fail(404, "Imóvel não encontrado.");
  }

  const db = supabaseAdmin();
  const { data: scan, error } = await db
    .from("scans")
    .insert({ owner_id: user.id, project_id: projectId ?? null, room_name: roomName, source, status: "enviando", stage: "Enviando o vídeo" })
    .select("id")
    .single();
  if (error) return fail(500, "Não foi possível criar o cômodo.");

  await audit({ userId: user.id, module: "scans", action: "create", resourceType: "scan", resourceId: scan.id, metadata: { source } });
  return ok({ scanId: scan.id, bucket: "captures", path: `${user.id}/${scan.id}/video.${EXT[contentType]}` });
}
