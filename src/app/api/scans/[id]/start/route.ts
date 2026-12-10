import { after } from "next/server";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { getUser } from "@/lib/auth";
import { fail, ok } from "@/lib/http";
import { enqueueScan, tick } from "@/lib/jobs";
import { supabaseAdmin } from "@/lib/supabase/admin";

const body = z.object({
  path: z.string().max(300),
  contentType: z.string().max(60),
  quality: z
    .object({ durationSeconds: z.number().min(0).max(3600), coverage: z.number().min(0).max(1).optional(), warnings: z.array(z.string().max(120)).max(10).optional() })
    .optional(),
});

// O navegador terminou de subir o vídeo. Conferimos o arquivo, cobramos 1 crédito e colocamos na fila.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getUser();
  if (!user) return fail(401, "Faça login de novo.");
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail(400, "Dados inválidos.");
  const { path, contentType, quality } = parsed.data;

  const db = supabaseAdmin();
  const { data: scan } = await db.from("scans").select("id, owner_id, status").eq("id", id).maybeSingle();
  if (!scan || scan.owner_id !== user.id) return fail(404, "Cômodo não encontrado.");

  // O caminho tem que ser a pasta do próprio usuário e deste scan.
  const folder = `${user.id}/${id}/`;
  if (!path.startsWith(folder) || path.includes("..")) return fail(400, "Caminho inválido.");
  const name = path.slice(folder.length);
  const { data: files } = await db.storage.from("captures").list(folder.slice(0, -1), { search: name });
  const file = files?.find((f) => f.name === name);
  if (!file) return fail(400, "O vídeo ainda não chegou. Tente de novo.");
  const bytes = Number(file.metadata?.size ?? 0);

  await db.from("scan_assets").upsert({ scan_id: id, kind: "video", bucket: "captures", path, bytes, format: contentType }, { onConflict: "scan_id,kind" });
  if (quality) await db.from("scans").update({ capture_quality: quality }).eq("id", id);

  const result = await enqueueScan(id, user.id);
  if (result === "no_credit") {
    await db.from("scans").update({ stage: "Sem créditos" }).eq("id", id);
    return fail(402, "Você não tem créditos. Compre um pacote para montar este cômodo.", { code: "no_credit" });
  }
  await audit({ userId: user.id, module: "scans", action: "start", resourceType: "scan", resourceId: id, metadata: { bytes, result } });
  // Já tenta enviar ao fornecedor depois da resposta; o cron cobre se não der tempo.
  if (result === "queued") after(() => tick(3));
  return ok({ result });
}
