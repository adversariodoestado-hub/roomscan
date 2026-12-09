import { z } from "zod";
import { getUser } from "@/lib/auth";
import { recordError } from "@/lib/errors";
import { allow } from "@/lib/guard";
import { fail, ok } from "@/lib/http";
import { clientInfo } from "@/lib/request";

const body = z.object({
  title: z.string().min(1).max(200),
  message: z.string().max(2000).optional(),
  stack: z.string().max(8000).optional(),
  url: z.string().max(500).optional(),
  stage: z.string().max(60).optional(),
  scanId: z.uuid().optional(),
});

// Erros do navegador (visualizador, câmera, upload) chegam aqui e aparecem em /admin/erros.
export async function POST(req: Request) {
  const { ip, userAgent } = await clientInfo();
  if (!(await allow(`errors:ip:${ip}`, 60, 600))) return fail(429, "slow down");
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail(400, "bad payload");
  const user = await getUser();
  const e = parsed.data;
  await recordError({
    title: e.title,
    message: e.message,
    stack: e.stack,
    url: e.url,
    pipelineStage: e.stage,
    scanId: e.scanId,
    source: "web",
    userId: user?.id ?? null,
    userAgent,
  });
  return ok();
}
