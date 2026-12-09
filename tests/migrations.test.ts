import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

const root = path.resolve(__dirname, "..");
const migrationsDir = path.join(root, "supabase/migrations");

const ALICE = "00000000-0000-4000-8000-00000000000a";
const BOB = "00000000-0000-4000-8000-00000000000b";
const ADMIN = "00000000-0000-4000-8000-0000000000ad";

let db: PGlite;

async function as<T>(claims: Record<string, unknown> | null, role: string, fn: () => Promise<T>): Promise<T> {
  await db.exec("RESET ROLE");
  await db.query("SELECT set_config('request.jwt.claims', $1, false)", [claims ? JSON.stringify(claims) : ""]);
  await db.exec(`SET ROLE ${role}`);
  try {
    return await fn();
  } finally {
    await db.exec("RESET ROLE");
    await db.query("SELECT set_config('request.jwt.claims', '', false)");
  }
}
const user = (id: string, aal = "aal1") => ({ sub: id, role: "authenticated", aal });

beforeAll(async () => {
  db = new PGlite();
  await db.exec(readFileSync(path.join(__dirname, "supabase-stub.sql"), "utf8"));
  for (const file of readdirSync(migrationsDir).sort()) {
    await db.exec(readFileSync(path.join(migrationsDir, file), "utf8"));
  }
  await db.query("INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES ($1,'a@x.com','{\"kind\":\"corretor\",\"full_name\":\"Alice\"}'),($2,'b@x.com','{}'),($3,'ad@x.com','{}')", [ALICE, BOB, ADMIN]);
  await db.query("INSERT INTO public.user_roles (user_id, role) VALUES ($1, 'admin')", [ADMIN]);
});

describe("migrações", () => {
  it("cria perfil e papel user para cada conta nova, nunca admin", async () => {
    const roles = await db.query<{ role: string }>("SELECT role::text FROM public.user_roles WHERE user_id = $1", [ALICE]);
    expect(roles.rows.map((r) => r.role)).toEqual(["user"]);
    const p = await db.query<{ full_name: string; kind: string }>("SELECT full_name, kind FROM public.profiles WHERE id = $1", [ALICE]);
    expect(p.rows[0]).toEqual({ full_name: "Alice", kind: "corretor" });
  });

  it("toda tabela pública tem RLS ligada", async () => {
    const r = await db.query<{ relname: string }>(
      "SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind = 'r' AND NOT c.relrowsecurity",
    );
    expect(r.rows).toEqual([]);
  });

  it("anon não lê nenhuma tabela", async () => {
    await expect(as(null, "anon", () => db.query("SELECT * FROM public.scans"))).rejects.toThrow(/permission denied/);
    await expect(as(null, "anon", () => db.query("SELECT * FROM public.tours"))).rejects.toThrow(/permission denied/);
  });
});

describe("RLS de scans e créditos", () => {
  let scanA: string;
  beforeAll(async () => {
    const r = await db.query<{ id: string }>("INSERT INTO public.scans (owner_id, room_name, source) VALUES ($1, 'Sala', 'video') RETURNING id", [ALICE]);
    scanA = r.rows[0].id;
  });

  it("dono vê o próprio scan e outro usuário não vê", async () => {
    const mine = await as(user(ALICE), "authenticated", () => db.query("SELECT id FROM public.scans"));
    expect(mine.rows).toHaveLength(1);
    const other = await as(user(BOB), "authenticated", () => db.query("SELECT id FROM public.scans"));
    expect(other.rows).toHaveLength(0);
  });

  it("usuário não consegue mudar o status do próprio scan", async () => {
    await expect(
      as(user(ALICE), "authenticated", () => db.query("UPDATE public.scans SET status = 'pronto' WHERE id = $1", [scanA])),
    ).rejects.toThrow(/permission denied/);
  });

  it("usuário não cria scan direto nem se dá crédito", async () => {
    await expect(
      as(user(ALICE), "authenticated", () => db.query("INSERT INTO public.scans (owner_id, room_name, source) VALUES ($1,'x','video')", [ALICE])),
    ).rejects.toThrow(/permission denied/);
    await expect(
      as(user(ALICE), "authenticated", () => db.query("INSERT INTO public.credit_ledger (user_id, delta, reason) VALUES ($1, 100, 'purchase')", [ALICE])),
    ).rejects.toThrow(/permission denied/);
  });

  it("usuário não executa as funções de cobrança", async () => {
    await expect(
      as(user(ALICE), "authenticated", () => db.query("SELECT public.charge_scan_credit($1, $2)", [ALICE, scanA])),
    ).rejects.toThrow(/permission denied/);
  });

  it("cobra 1 crédito uma vez só e devolve uma vez só", async () => {
    const noBalance = await db.query<{ ok: boolean }>("SELECT public.charge_scan_credit($1, $2) AS ok", [ALICE, scanA]);
    expect(noBalance.rows[0].ok).toBe(false);
    await db.query("INSERT INTO public.credit_ledger (user_id, delta, reason, external_ref) VALUES ($1, 3, 'purchase', 'cs_test_1')", [ALICE]);
    await expect(
      db.query("INSERT INTO public.credit_ledger (user_id, delta, reason, external_ref) VALUES ($1, 3, 'purchase', 'cs_test_1')", [ALICE]),
    ).rejects.toThrow(/duplicate key/);
    expect((await db.query<{ ok: boolean }>("SELECT public.charge_scan_credit($1, $2) AS ok", [ALICE, scanA])).rows[0].ok).toBe(true);
    expect((await db.query<{ ok: boolean }>("SELECT public.charge_scan_credit($1, $2) AS ok", [ALICE, scanA])).rows[0].ok).toBe(true);
    const bal = await as(user(ALICE), "authenticated", () => db.query<{ b: number }>("SELECT public.credit_balance($1) AS b", [ALICE]));
    expect(bal.rows[0].b).toBe(2);
    await db.query("SELECT public.refund_scan_credit($1)", [scanA]);
    await db.query("SELECT public.refund_scan_credit($1)", [scanA]);
    const after = await as(user(ALICE), "authenticated", () => db.query<{ b: number }>("SELECT public.credit_balance($1) AS b", [ALICE]));
    expect(after.rows[0].b).toBe(3);
  });

  it("saldo de outra pessoa sai zerado", async () => {
    const r = await as(user(BOB), "authenticated", () => db.query<{ b: number }>("SELECT public.credit_balance($1) AS b", [ALICE]));
    expect(r.rows[0].b).toBe(0);
  });

  it("apagar o scan não quebra o livro de créditos", async () => {
    const r = await db.query<{ id: string }>("INSERT INTO public.scans (owner_id, room_name, source) VALUES ($1, 'Tmp', 'video') RETURNING id", [ALICE]);
    await db.query("SELECT public.charge_scan_credit($1, $2)", [ALICE, r.rows[0].id]);
    await as(user(ALICE), "authenticated", () => db.query("DELETE FROM public.scans WHERE id = $1", [r.rows[0].id]));
    const left = await db.query("SELECT 1 FROM public.credit_ledger WHERE reason = 'scan' AND scan_id IS NULL");
    expect(left.rows).toHaveLength(1);
  });
});

describe("admin exige 2FA", () => {
  it("admin sem aal2 não lê erros nem a visão geral", async () => {
    await db.query("SELECT public.record_error_event('fp1','Erro','m',null,'web','error')");
    const r = await as(user(ADMIN, "aal1"), "authenticated", () => db.query("SELECT id FROM public.error_events"));
    expect(r.rows).toHaveLength(0);
    await expect(as(user(ADMIN, "aal1"), "authenticated", () => db.query("SELECT public.admin_overview()"))).rejects.toThrow(/2FA/);
  });

  it("admin com aal2 lê erros, scans de todos e a visão geral", async () => {
    const r = await as(user(ADMIN, "aal2"), "authenticated", () => db.query("SELECT id FROM public.error_events"));
    expect(r.rows).toHaveLength(1);
    const s = await as(user(ADMIN, "aal2"), "authenticated", () => db.query("SELECT id FROM public.scans"));
    expect(s.rows.length).toBeGreaterThan(0);
    const o = await as(user(ADMIN, "aal2"), "authenticated", () => db.query<{ o: Record<string, number> }>("SELECT public.admin_overview() AS o"));
    expect(o.rows[0].o.open_errors).toBe(1);
  });

  it("usuário comum não se promove a admin", async () => {
    await expect(
      as(user(ALICE, "aal2"), "authenticated", () => db.query("INSERT INTO public.user_roles (user_id, role) VALUES ($1, 'admin')", [ALICE])),
    ).rejects.toThrow(/permission denied|row-level security/);
  });

  it("erro repetido soma ocorrências e reabre", async () => {
    await db.query("UPDATE public.error_events SET resolved = true WHERE fingerprint = 'fp1'");
    await db.query("SELECT public.record_error_event('fp1','Erro','m2',null,'web','error')");
    const r = await db.query<{ occurrences: number; resolved: boolean }>("SELECT occurrences, resolved FROM public.error_events WHERE fingerprint = 'fp1'");
    expect(r.rows[0]).toEqual({ occurrences: 2, resolved: false });
  });
});

describe("auditoria", () => {
  it("é imutável", async () => {
    await as(user(ALICE), "authenticated", () => db.query("SELECT public.log_security_audit('scans','delete')"));
    await expect(db.query("DELETE FROM public.security_audit_log")).rejects.toThrow(/imutável/);
  });

  it("anon não grava", async () => {
    await expect(as(null, "anon", () => db.query("SELECT public.log_security_audit('x','y')"))).rejects.toThrow(/permission denied/);
  });
});

describe("storage", () => {
  it("usuário só envia para a própria pasta", async () => {
    await as(user(ALICE), "authenticated", () =>
      db.query("INSERT INTO storage.objects (bucket_id, name) VALUES ('captures', $1)", [`${ALICE}/s1/video.mp4`]),
    );
    await expect(
      as(user(ALICE), "authenticated", () =>
        db.query("INSERT INTO storage.objects (bucket_id, name) VALUES ('captures', $1)", [`${BOB}/s1/video.mp4`]),
      ),
    ).rejects.toThrow(/row-level security/);
    await expect(
      as(user(ALICE), "authenticated", () =>
        db.query("INSERT INTO storage.objects (bucket_id, name) VALUES ('models', $1)", [`${ALICE}/s1/model.spz`]),
      ),
    ).rejects.toThrow(/row-level security/);
  });
});

describe("rate limit", () => {
  it("bloqueia depois do limite", async () => {
    const results: boolean[] = [];
    for (let i = 0; i < 4; i++) {
      results.push((await db.query<{ ok: boolean }>("SELECT public.rate_limit_hit('t', 3, 3600) AS ok")).rows[0].ok);
    }
    expect(results).toEqual([true, true, true, false]);
  });
});
