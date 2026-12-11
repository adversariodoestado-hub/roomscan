import { ProviderError, type ModelView, type ReconstructionProvider, type ProviderStatus } from "./types";

// Splat3D: https://docs.splat-3d.com/quickstart
// Fluxo: POST /v1/scenes -> PUT no upload_url -> POST /v1/scenes/{id}/process -> GET /v1/scenes/{id} -> GET /download
// Custo (docs, dez/2026): fast 10 créditos, standard 20, quality 40, ultra 70; 1 crédito = US$ 0,10 no pacote de 100.
const PRESET_CREDITS: Record<string, number> = { fast: 10, standard: 20, quality: 40, ultra: 70 };

type Fetch = typeof fetch;

export function splat3d(opts: { apiKey: string; baseUrl: string; fetchImpl?: Fetch }): ReconstructionProvider {
  const f = opts.fetchImpl ?? fetch;
  const base = opts.baseUrl.replace(/\/$/, "");

  async function call(path: string, init: RequestInit = {}) {
    const res = await f(`${base}${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${opts.apiKey}`, ...(init.body ? { "Content-Type": "application/json" } : {}), ...init.headers },
    });
    if (!res.ok) {
      let code: string | null = null;
      let message = `Splat3D respondeu ${res.status}`;
      try {
        const j = (await res.json()) as { error?: { code?: string; message?: string } };
        code = j.error?.code ?? null;
        if (j.error?.message) message += `: ${j.error.message}`;
      } catch {
        /* corpo sem JSON */
      }
      // 429 e 5xx valem nova tentativa; 4xx de validação não.
      const retryable = res.status === 429 || res.status >= 500;
      throw new ProviderError(message, res.status, retryable, code);
    }
    return res;
  }

  return {
    name: "splat3d",

    async createJob(input) {
      const res = await call("/v1/scenes", {
        method: "POST",
        body: JSON.stringify({
          title: input.title.slice(0, 200),
          content_type: input.contentType,
          file_size: input.fileSize,
          preset: input.preset,
          ...(input.webhookUrl ? { webhook_url: input.webhookUrl } : {}),
        }),
      });
      const j = (await res.json()) as { data?: { scene_id?: string; id?: string; upload_url?: string } };
      const id = j.data?.scene_id ?? j.data?.id;
      const uploadUrl = j.data?.upload_url;
      if (!id || !uploadUrl) throw new ProviderError("Splat3D não devolveu scene_id/upload_url", res.status, false);
      return { providerJobId: id, uploadUrl };
    },

    async start(id) {
      await call(`/v1/scenes/${encodeURIComponent(id)}/process`, { method: "POST", body: "{}" });
    },

    async status(id): Promise<ProviderStatus> {
      const res = await call(`/v1/scenes/${encodeURIComponent(id)}`);
      const j = (await res.json()) as { data?: Record<string, unknown> } & Record<string, unknown>;
      const d = (j.data ?? j) as Record<string, unknown>;
      const s = String(d.status ?? "");
      const state: ProviderStatus["state"] =
        s === "complete" ? "done" : s === "failed" ? "failed" : s === "cancelled" ? "cancelled" : "processing";
      const pct = typeof d.processing_pct === "number" ? d.processing_pct : null;
      return {
        state,
        stage: typeof d.processing_stage === "string" ? d.processing_stage : s || null,
        pct: pct === null ? null : Math.max(0, Math.min(100, Math.round(pct))),
        etaSeconds: typeof d.eta_seconds === "number" ? d.eta_seconds : null,
        error: typeof d.processing_error === "string" ? d.processing_error : null,
        view: parseView(d.camera_hint ?? d.cameraHint),
        raw: d,
      };
    },

    async download(id) {
      const res = await call(`/v1/scenes/${encodeURIComponent(id)}/download?format=spz`);
      if (!res.body) throw new ProviderError("Download sem corpo", res.status, true);
      const len = res.headers.get("content-length");
      return { body: res.body, format: (res.headers.get("x-splat-format") ?? "spz").toLowerCase(), bytes: len ? Number(len) : null };
    },

    costUsd(preset) {
      return (PRESET_CREDITS[preset] ?? PRESET_CREDITS.standard) * 0.1;
    },
  };
}

const vec3 = (v: unknown): [number, number, number] | null =>
  Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === "number" && Number.isFinite(n)) ? [v[0], v[1], v[2]] : null;

// camera_hint do Splat3D: { median_position, look_at, bounding_radius, splat_rotation }.
export function parseView(h: unknown): ModelView | null {
  if (!h || typeof h !== "object") return null;
  const o = h as Record<string, unknown>;
  const position = vec3(o.median_position);
  const lookAt = vec3(o.look_at);
  if (!position || !lookAt) return null;
  const rot = vec3(o.splat_rotation);
  if (rot && rot.some((n) => Math.abs(n) > 1e-6)) return null; // rotação extra ainda não suportada
  return { position, lookAt, radius: typeof o.bounding_radius === "number" ? o.bounding_radius : null };
}
