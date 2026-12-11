import "server-only";
import { createHmac } from "node:crypto";
import { env } from "@/lib/env";
import { recordError } from "@/lib/errors";
import { provider, ProviderError } from "@/lib/reconstruction";
import { supabaseAdmin } from "@/lib/supabase/admin";

// Orquestra a reconstrução: envia o vídeo ao fornecedor, acompanha o progresso e importa o modelo.
// Roda só no servidor, com service role. Chamado por /api/scans/[id]/start, pelo cron e pelo webhook.

const MAX_ATTEMPTS = 3;
const POLL_EVERY_MS = 30_000;
const STALL_AFTER_MS = 60 * 60_000;

type Db = ReturnType<typeof supabaseAdmin>;

type JobRow = {
  id: string;
  scan_id: string;
  provider: string;
  provider_job_id: string | null;
  preset: string | null;
  state: string;
  attempts: number;
  started_at: string | null;
  updated_at: string;
};

type ScanRow = { id: string; owner_id: string; room_name: string; status: string };

export function webhookToken(jobId: string) {
  return createHmac("sha256", env().RECONSTRUCTION_WEBHOOK_SECRET).update(`job:${jobId}`).digest("hex");
}

async function event(db: Db, jobId: string, message: string, level: "info" | "warning" | "error" = "info", data: Record<string, unknown> = {}) {
  await db.from("job_events").insert({ job_id: jobId, level, message, data });
}

async function setScan(db: Db, scanId: string, patch: Record<string, unknown>) {
  await db.from("scans").update(patch).eq("id", scanId);
}

// Cria o job e cobra o crédito. Retorna "no_credit" se não há saldo.
export async function enqueueScan(scanId: string, ownerId: string): Promise<"queued" | "no_credit" | "already"> {
  const db = supabaseAdmin();
  const { data: existing } = await db.from("jobs").select("id").eq("scan_id", scanId).not("state", "in", "(failed,cancelled)").limit(1);
  if (existing && existing.length) return "already";

  const { data: charged, error } = await db.rpc("charge_scan_credit", { _user_id: ownerId, _scan_id: scanId });
  if (error) throw error;
  if (!charged) return "no_credit";

  const e = env();
  const { data: job, error: jobErr } = await db
    .from("jobs")
    .insert({ scan_id: scanId, provider: e.RECONSTRUCTION_PROVIDER, preset: e.RECONSTRUCTION_PRESET, state: "queued" })
    .select("id")
    .single();
  if (jobErr) throw jobErr;
  await event(db, job.id, "Job criado e crédito reservado");
  await setScan(db, scanId, { status: "na_fila", stage: "Na fila", progress: 0, error_message: null });
  return "queued";
}

async function failJob(db: Db, job: JobRow, scan: ScanRow, message: string, stage: string) {
  await db.from("jobs").update({ state: "failed", last_error: message, finished_at: new Date().toISOString() }).eq("id", job.id);
  await event(db, job.id, `Falhou: ${message}`, "error", { stage });
  await setScan(db, scan.id, { status: "falhou", stage, error_message: "Não conseguimos montar o modelo. O crédito foi devolvido." });
  await db.rpc("refund_scan_credit", { _scan_id: scan.id });
  await recordError({
    title: `Reconstrução falhou na etapa ${stage}`,
    message,
    source: "worker",
    severity: "error",
    pipelineStage: stage,
    userId: scan.owner_id,
    scanId: scan.id,
    metadata: { job_id: job.id, provider: job.provider, provider_job_id: job.provider_job_id },
  });
}

async function retryOrFail(db: Db, job: JobRow, scan: ScanRow, err: unknown, stage: string) {
  const message = err instanceof Error ? err.message : String(err);
  const retryable = err instanceof ProviderError ? err.retryable : true;
  const attempts = job.attempts + 1;
  if (!retryable || attempts >= MAX_ATTEMPTS) {
    await db.from("jobs").update({ attempts }).eq("id", job.id);
    await failJob(db, { ...job, attempts }, scan, message, stage);
    return;
  }
  const backoff = 60_000 * 2 ** (attempts - 1);
  await db
    .from("jobs")
    .update({ attempts, last_error: message, next_poll_at: new Date(Date.now() + backoff).toISOString(), state: job.provider_job_id ? "processing" : "queued" })
    .eq("id", job.id);
  await event(db, job.id, `Erro temporário, nova tentativa em ${Math.round(backoff / 60000)} min: ${message}`, "warning", { stage });
}

// Etapa 1: cria a cena no fornecedor, transfere o vídeo direto do Storage e inicia o processamento.
export async function submitJob(job: JobRow) {
  const db = supabaseAdmin();
  const { data: scan } = await db.from("scans").select("id, owner_id, room_name, status").eq("id", job.scan_id).single<ScanRow>();
  if (!scan) return;
  const { data: claimed } = await db.from("jobs").update({ state: "submitting" }).eq("id", job.id).eq("state", "queued").select("id");
  if (!claimed?.length) return; // outra execução já pegou

  try {
    const { data: asset } = await db.from("scan_assets").select("bucket, path, bytes, format").eq("scan_id", scan.id).eq("kind", "video").single();
    if (!asset) throw new ProviderError("Vídeo do scan não encontrado no Storage", null, false);

    const p = provider();
    const contentType = asset.format || "video/mp4";
    const created = await p.createJob({
      title: `${scan.room_name} (${scan.id.slice(0, 8)})`,
      contentType,
      fileSize: asset.bytes ?? 0,
      preset: job.preset ?? env().RECONSTRUCTION_PRESET,
      webhookUrl: `${env().APP_URL}/api/webhooks/reconstruction?job=${job.id}&token=${webhookToken(job.id)}`,
    });
    await db.from("jobs").update({ provider_job_id: created.providerJobId }).eq("id", job.id);
    await event(db, job.id, "Cena criada no fornecedor", "info", { provider_job_id: created.providerJobId });
    await setScan(db, scan.id, { status: "processando", stage: "Enviando o vídeo", progress: 5 });

    const { data: signed } = await db.storage.from(asset.bucket).createSignedUrl(asset.path, 600);
    if (!signed?.signedUrl) throw new Error("Não foi possível ler o vídeo no Storage");
    const src = await fetch(signed.signedUrl);
    if (!src.ok || !src.body) throw new Error(`Leitura do vídeo falhou: ${src.status}`);
    const put = await fetch(created.uploadUrl, {
      method: "PUT",
      headers: { "Content-Type": contentType, ...(asset.bytes ? { "Content-Length": String(asset.bytes) } : {}) },
      body: src.body,
      // Node exige duplex para corpo em stream.
      duplex: "half",
    } as RequestInit & { duplex: "half" });
    if (!put.ok) throw new ProviderError(`Upload para o fornecedor falhou: ${put.status}`, put.status, put.status >= 500);
    await event(db, job.id, "Vídeo transferido");

    await p.start(created.providerJobId);
    const now = new Date().toISOString();
    await db
      .from("jobs")
      .update({ state: "processing", started_at: now, next_poll_at: new Date(Date.now() + POLL_EVERY_MS).toISOString(), cost_usd: p.costUsd(job.preset ?? "standard") })
      .eq("id", job.id);
    await event(db, job.id, "Processamento iniciado");
    await setScan(db, scan.id, { stage: "Montando o 3D", progress: 10 });
  } catch (err) {
    await retryOrFail(db, job, scan, err, "envio");
  }
}

// Etapa 2: consulta o fornecedor. Quando termina, importa o modelo para o nosso Storage.
export async function pollJob(job: JobRow) {
  const db = supabaseAdmin();
  const { data: scan } = await db.from("scans").select("id, owner_id, room_name, status").eq("id", job.scan_id).single<ScanRow>();
  if (!scan || !job.provider_job_id) return;
  const p = provider();
  try {
    const st = await p.status(job.provider_job_id);
    if (st.state === "processing") {
      const progress = st.pct === null ? undefined : Math.max(10, Math.min(95, Math.round(10 + st.pct * 0.85)));
      await db
        .from("jobs")
        .update({ provider_stage: st.stage, next_poll_at: new Date(Date.now() + POLL_EVERY_MS).toISOString(), metadata: { eta_seconds: st.etaSeconds } })
        .eq("id", job.id);
      await setScan(db, scan.id, { stage: "Montando o 3D", ...(progress !== undefined ? { progress } : {}) });
      return;
    }
    if (st.state === "failed" || st.state === "cancelled") {
      await failJob(db, job, scan, st.error ?? `Fornecedor marcou como ${st.state}`, st.stage ?? "reconstrução");
      return;
    }

    const { data: claimed } = await db.from("jobs").update({ state: "importing" }).eq("id", job.id).eq("state", "processing").select("id");
    if (!claimed?.length) return;
    await setScan(db, scan.id, { stage: "Preparando o visualizador", progress: 96 });
    const model = await p.download(job.provider_job_id);
    const ext = model.format === "sog" ? "sog" : model.format === "ply" ? "ply" : "spz";
    const path = `${scan.owner_id}/${scan.id}/model.${ext}`;
    const bytes = new Uint8Array(await new Response(model.body).arrayBuffer());
    const { error: upErr } = await db.storage.from("models").upload(path, bytes, { contentType: "application/octet-stream", upsert: true });
    if (upErr) throw upErr;
    await db.from("scan_assets").upsert({ scan_id: scan.id, kind: "splat", bucket: "models", path, bytes: bytes.byteLength, format: ext, view: st.view }, { onConflict: "scan_id,kind" });
    await db.from("jobs").update({ state: "done", finished_at: new Date().toISOString(), provider_stage: "complete" }).eq("id", job.id);
    await event(db, job.id, "Modelo importado", "info", { bytes: bytes.byteLength, format: ext });
    await setScan(db, scan.id, { status: "pronto", stage: "Pronto", progress: 100 });
  } catch (err) {
    if (job.state === "importing" || (err instanceof ProviderError && !err.retryable)) {
      await db.from("jobs").update({ state: "processing" }).eq("id", job.id).eq("state", "importing");
    }
    await retryOrFail(db, { ...job, state: "processing" }, scan, err, "acompanhamento");
  }
}

// Chamado pelo cron a cada minuto.
export async function tick(limit = 10) {
  const db = supabaseAdmin();
  const now = new Date().toISOString();
  const { data: due } = await db
    .from("jobs")
    .select("id, scan_id, provider, provider_job_id, preset, state, attempts, started_at, updated_at")
    .in("state", ["queued", "processing"])
    .lte("next_poll_at", now)
    .order("next_poll_at")
    .limit(limit)
    .returns<JobRow[]>();
  for (const job of due ?? []) {
    if (job.state === "queued") await submitJob(job);
    else await pollJob(job);
  }
  await evaluateAlerts(db);
  return { processed: due?.length ?? 0 };
}

async function raiseAlert(db: Db, key: string, title: string, observed: number, threshold: number, detail?: string) {
  const { data: rule } = await db.from("alert_rules").select("id, enabled, severity, window_minutes").eq("event_key", key).single();
  if (!rule?.enabled) return;
  // Não repete o mesmo alerta aberto dentro da janela.
  const since = new Date(Date.now() - rule.window_minutes * 60_000).toISOString();
  const { data: open } = await db.from("alert_events").select("id").eq("event_key", key).eq("acknowledged", false).gte("created_at", since).limit(1);
  if (open?.length) return;
  await db.from("alert_events").insert({ rule_id: rule.id, event_key: key, severity: rule.severity, title, detail, observed_value: observed, threshold });
}

async function evaluateAlerts(db: Db) {
  const { data: rules } = await db.from("alert_rules").select("event_key, threshold, window_minutes, enabled");
  const byKey = new Map((rules ?? []).map((r) => [r.event_key, r]));

  const pf = byKey.get("pipeline_failures");
  if (pf?.enabled) {
    const since = new Date(Date.now() - pf.window_minutes * 60_000).toISOString();
    const { count } = await db.from("jobs").select("id", { count: "exact", head: true }).eq("state", "failed").gte("finished_at", since);
    if ((count ?? 0) >= pf.threshold) await raiseAlert(db, "pipeline_failures", `${count} jobs falharam na última janela`, count ?? 0, pf.threshold);
  }

  const qs = byKey.get("queue_stalled");
  if (qs?.enabled) {
    const before = new Date(Date.now() - STALL_AFTER_MS).toISOString();
    const { count } = await db.from("jobs").select("id", { count: "exact", head: true }).in("state", ["processing", "importing", "submitting"]).lte("updated_at", before);
    if ((count ?? 0) >= qs.threshold) await raiseAlert(db, "queue_stalled", `${count} jobs sem atualização há mais de 1 hora`, count ?? 0, qs.threshold);
  }

  const gb = byKey.get("gpu_budget");
  if (gb?.enabled) {
    const { data: settings } = await db.from("security_settings").select("daily_gpu_budget_usd").single();
    const dayStart = new Date();
    dayStart.setUTCHours(0, 0, 0, 0);
    const { data: costs } = await db.from("jobs").select("cost_usd").gte("created_at", dayStart.toISOString());
    const spent = (costs ?? []).reduce((s, r) => s + Number(r.cost_usd ?? 0), 0);
    const budget = Number(settings?.daily_gpu_budget_usd ?? 0);
    if (budget > 0 && spent > budget) await raiseAlert(db, "gpu_budget", `Gasto de reconstrução hoje: US$ ${spent.toFixed(2)}`, spent, budget);
  }

  const he = byKey.get("high_error_rate");
  if (he?.enabled) {
    const since = new Date(Date.now() - he.window_minutes * 60_000).toISOString();
    const { data: errs } = await db.from("error_events").select("occurrences").gte("last_seen_at", since);
    const total = (errs ?? []).reduce((s, r) => s + (r.occurrences ?? 0), 0);
    if (total >= he.threshold) await raiseAlert(db, "high_error_rate", `${total} erros na última janela`, total, he.threshold);
  }
}

// Admin: reprocessa um scan que falhou (crédito cobrado de novo só se tinha sido devolvido).
export async function retryScan(scanId: string) {
  const db = supabaseAdmin();
  const { data: scan } = await db.from("scans").select("id, owner_id").eq("id", scanId).single();
  if (!scan) throw new Error("Scan não encontrado");
  await db.from("jobs").update({ state: "cancelled" }).eq("scan_id", scanId).in("state", ["queued", "processing", "submitting", "importing"]);
  return enqueueScan(scanId, scan.owner_id);
}
