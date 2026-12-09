import { timingSafeEqual } from "node:crypto";
import { after } from "next/server";
import { fail, ok } from "@/lib/http";
import { pollJob, webhookToken } from "@/lib/jobs";
import { supabaseAdmin } from "@/lib/supabase/admin";

// O fornecedor avisa que algo mudou. Não confiamos no corpo: conferimos o token do job
// e consultamos o status direto na API dele.
export async function POST(req: Request) {
  const url = new URL(req.url);
  const jobId = url.searchParams.get("job") ?? "";
  const token = url.searchParams.get("token") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(jobId)) return fail(400, "bad job");
  const want = Buffer.from(webhookToken(jobId));
  const got = Buffer.from(token);
  if (got.length !== want.length || !timingSafeEqual(got, want)) return fail(401, "bad token");

  const db = supabaseAdmin();
  const { data: job } = await db
    .from("jobs")
    .select("id, scan_id, provider, provider_job_id, preset, state, attempts, started_at, updated_at")
    .eq("id", jobId)
    .maybeSingle();
  if (!job) return ok({ ignored: true });
  if (job.state === "processing") after(() => pollJob(job));
  return ok();
}
