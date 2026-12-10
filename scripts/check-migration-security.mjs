#!/usr/bin/env node
// Checador de migrações (mesmo papel do script do NutriSoftPED). Falha o CI se uma migração:
//  1. cria tabela em public sem ENABLE ROW LEVEL SECURITY;
//  2. cria tabela sem GRANT explícito (Supabase novo não dá acesso automático);
//  3. cria tabela sem nenhuma POLICY, a não ser que tenha o comentário "-- Sem política:";
//  4. cria função SECURITY DEFINER sem "SET search_path";
//  5. dá GRANT de escrita (INSERT/UPDATE/DELETE/ALL) para anon;
//  6. cria política de escrita com USING (true) ou WITH CHECK (true);
//  7. desliga RLS (DISABLE ROW LEVEL SECURITY).
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const dir = process.argv[2] ?? "supabase/migrations";
const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
const all = files.map((f) => ({ f, sql: readFileSync(join(dir, f), "utf8") }));
const joined = all.map((x) => x.sql).join("\n");
const strip = (s) => s.replace(/--(?!\s*Sem política:).*$/gm, "");
const problems = [];

for (const { f, sql: raw } of all) {
  const sql = strip(raw);
  for (const m of sql.matchAll(/CREATE TABLE (?:IF NOT EXISTS )?public\.(\w+)/gi)) {
    const t = m[1];
    const re = (p) => new RegExp(p.replace("{t}", `public\\.${t}\\b`), "i");
    if (!re("ALTER TABLE {t} ENABLE ROW LEVEL SECURITY").test(joined)) problems.push(`${f}: tabela ${t} sem RLS`);
    if (!re("GRANT [^;]+ ON (TABLE )?{t}").test(joined)) problems.push(`${f}: tabela ${t} sem GRANT explícito`);
    const hasPolicy = re("CREATE POLICY [^;]+ ON {t}").test(joined);
    const optOut = new RegExp(`public\\.${t}\\b[\\s\\S]{0,800}?-- Sem política:`, "i").test(raw);
    if (!hasPolicy && !optOut) problems.push(`${f}: tabela ${t} sem política (ou comentário "-- Sem política:")`);
  }
  for (const m of sql.matchAll(/CREATE (?:OR REPLACE )?FUNCTION\s+([\w.]+)[\s\S]*?\$\$/gi)) {
    const header = m[0];
    if (/SECURITY DEFINER/i.test(header) && !/SET search_path/i.test(header)) problems.push(`${f}: função ${m[1]} SECURITY DEFINER sem search_path`);
  }
  for (const m of sql.matchAll(/GRANT ([^;]+?) ON [^;]+ TO ([^;]+);/gi)) {
    if (/\banon\b/i.test(m[2]) && /\b(INSERT|UPDATE|DELETE|ALL|TRUNCATE)\b/i.test(m[1])) problems.push(`${f}: GRANT de escrita para anon: ${m[0].trim()}`);
  }
  for (const m of sql.matchAll(/CREATE POLICY[^;]+;/gi)) {
    const p = m[0];
    if (/FOR (INSERT|UPDATE|DELETE|ALL)/i.test(p) && /(USING|WITH CHECK)\s*\(\s*true\s*\)/i.test(p)) problems.push(`${f}: política de escrita aberta: ${p.slice(0, 80)}...`);
    if (/TO\s+(anon|public)\b/i.test(p) && /FOR (INSERT|UPDATE|DELETE|ALL)/i.test(p)) problems.push(`${f}: política de escrita para anon/public: ${p.slice(0, 80)}...`);
  }
  if (/DISABLE ROW LEVEL SECURITY/i.test(sql)) problems.push(`${f}: DISABLE ROW LEVEL SECURITY`);
}

if (problems.length) {
  console.error(`Migrações com problemas de segurança (${problems.length}):\n- ` + problems.join("\n- "));
  process.exit(1);
}
console.log(`OK: ${files.length} migração(ões) conferidas.`);
