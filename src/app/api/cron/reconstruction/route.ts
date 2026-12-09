import { timingSafeEqual } from "node:crypto";
import { env } from "@/lib/env";
import { recordError } from "@/lib/errors";
import { fail, ok } from "@/lib/http";
import { tick } from "@/lib/jobs";

export const maxDuration = 300;

function authorized(req: Request) {
  const got = Buffer.from(req.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${env().CRON_SECRET}`);
  return got.length === want.length && timingSafeEqual(got, want);
}

// Chamado a cada minuto pelo agendador (Vercel Cron ou outro), com o segredo no cabeçalho.
export async function GET(req: Request) {
  if (!authorized(req)) return fail(401, "unauthorized");
  try {
    return ok(await tick(10));
  } catch (e) {
    const err = e as Error;
    await recordError({ title: "Cron de reconstrução falhou", message: err.message, stack: err.stack, source: "worker", severity: "critical" });
    return fail(500, "tick failed");
  }
}
