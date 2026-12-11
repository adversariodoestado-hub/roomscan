import { describe, expect, it, vi } from "vitest";
import { packById, PACKS } from "@/lib/billing";
import { maskEmail, verifyHmacSha256 } from "@/lib/hash";
import { splat3d } from "@/lib/reconstruction/splat3d";
import { ProviderError } from "@/lib/reconstruction/types";
import { createHmac } from "node:crypto";

vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin: () => ({}) }));
const { fingerprintOf } = await import("@/lib/errors");

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("Splat3D adapter", () => {
  it("cria cena, inicia e lê status", async () => {
    const calls: [string, RequestInit][] = [];
    const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      calls.push([String(url), init ?? {}]);
      const u = String(url);
      if (u.endsWith("/v1/scenes")) return json(201, { data: { scene_id: "sc_1", upload_url: "https://up/1" } });
      if (u.endsWith("/process")) return json(200, { data: {} });
      return json(200, { data: { status: "processing", processing_stage: "training", processing_pct: 42.6, eta_seconds: 300 } });
    }) as unknown as typeof fetch;
    const p = splat3d({ apiKey: "k", baseUrl: "https://api.test/", fetchImpl });
    const created = await p.createJob({ title: "Sala", contentType: "video/mp4", fileSize: 10, preset: "standard", webhookUrl: "https://app/x" });
    expect(created).toEqual({ providerJobId: "sc_1", uploadUrl: "https://up/1" });
    expect(JSON.parse(String(calls[0][1].body))).toMatchObject({ content_type: "video/mp4", preset: "standard", webhook_url: "https://app/x" });
    expect((calls[0][1].headers as Record<string, string>).Authorization).toBe("Bearer k");
    await p.start("sc_1");
    const st = await p.status("sc_1");
    expect(st).toMatchObject({ state: "processing", stage: "training", pct: 43, etaSeconds: 300 });
  });

  it("mapeia concluído e falha", async () => {
    let body: unknown = { data: { status: "complete" } };
    const fetchImpl = (async () => json(200, body)) as unknown as typeof fetch;
    const p = splat3d({ apiKey: "k", baseUrl: "https://api.test", fetchImpl });
    expect((await p.status("a")).state).toBe("done");
    body = { data: { status: "failed", processing_error: "poucas imagens" } };
    expect(await p.status("a")).toMatchObject({ state: "failed", error: "poucas imagens" });
  });

  it("429 e 5xx podem repetir; 400 não", async () => {
    for (const [status, retryable] of [[429, true], [503, true], [400, false]] as const) {
      const fetchImpl = (async () => json(status, { error: { code: "x", message: "m" } })) as unknown as typeof fetch;
      const err = await splat3d({ apiKey: "k", baseUrl: "https://a", fetchImpl }).start("s").catch((e) => e);
      expect(err).toBeInstanceOf(ProviderError);
      expect(err.retryable).toBe(retryable);
    }
  });

  it("custo por preset em dólar", () => {
    const p = splat3d({ apiKey: "k", baseUrl: "https://a" });
    expect(p.costUsd("fast")).toBe(1);
    expect(p.costUsd("standard")).toBe(2);
  });
});

describe("hash e erros", () => {
  it("mascara e-mail", () => expect(maskEmail("rafael@x.com")).toBe("ra***@x.com"));
  it("confere HMAC em tempo constante", () => {
    const sig = createHmac("sha256", "s").update("body").digest("hex");
    expect(verifyHmacSha256("body", "s", sig)).toBe(true);
    expect(verifyHmacSha256("body", "s", `sha256=${sig}`)).toBe(true);
    expect(verifyHmacSha256("body2", "s", sig)).toBe(false);
    expect(verifyHmacSha256("body", "s", null)).toBe(false);
  });
  it("agrupa o mesmo erro com ids e números diferentes", () => {
    const a = fingerprintOf({ source: "worker", title: "Scan 3f2b1c4d-1111-2222-3333-444455556666 falhou após 3 tentativas" });
    const b = fingerprintOf({ source: "worker", title: "Scan 9a8b7c6d-1111-2222-3333-444455556666 falhou após 5 tentativas" });
    const c = fingerprintOf({ source: "web", title: "Scan 9a8b7c6d-1111-2222-3333-444455556666 falhou após 5 tentativas" });
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });
});

describe("pacotes", () => {
  it("preço por cômodo nunca passa de R$20", () => {
    for (const p of PACKS) expect(p.priceCents / p.credits).toBeLessThanOrEqual(2000);
    expect(packById("zzz")).toBeUndefined();
  });
});

describe("parseView (camera_hint do Splat3D)", () => {
  it("lê posição, alvo e raio", async () => {
    const { parseView } = await import("@/lib/reconstruction/splat3d");
    expect(parseView({ median_position: [1, 2, 3], look_at: [4, 5, 6], bounding_radius: 5.6, splat_rotation: [0, 0, 0] })).toEqual({ position: [1, 2, 3], lookAt: [4, 5, 6], radius: 5.6 });
  });
  it("ignora dica incompleta ou com rotação extra", async () => {
    const { parseView } = await import("@/lib/reconstruction/splat3d");
    expect(parseView(null)).toBeNull();
    expect(parseView({ median_position: [1, 2], look_at: [4, 5, 6] })).toBeNull();
    expect(parseView({ median_position: [1, 2, 3], look_at: [4, 5, 6], splat_rotation: [0, 1.57, 0] })).toBeNull();
  });
});
