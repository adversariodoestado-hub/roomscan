"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { env } from "@/lib/env";
import { audit } from "@/lib/audit";
import { allow, isIpBlocked, settings } from "@/lib/guard";
import { maskEmail, sha256 } from "@/lib/hash";
import { clientInfo } from "@/lib/request";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { supabaseServer } from "@/lib/supabase/server";

export type LoginState = { message?: string; error?: string; email?: string; next?: string };

const safeNext = (n: unknown) => (typeof n === "string" && /^\/[a-z0-9/_-]*$/i.test(n) && !n.startsWith("//") ? n : "/painel");

// Link mágico por e-mail, com o mesmo controle do NutriSoftPED: IP bloqueado, conta travada,
// limite por e-mail e por IP, e registro de toda tentativa.
export async function sendMagicLink(_: LoginState, form: FormData): Promise<LoginState> {
  const parsed = z.email().max(200).safeParse(String(form.get("email") ?? "").trim().toLowerCase());
  if (!parsed.success) return { error: "Digite um e-mail válido." };
  const email = parsed.data;
  const { ip, userAgent } = await clientInfo();
  const db = supabaseAdmin();
  const s = await settings();
  const emailHash = sha256(email);
  const record = (blocked: boolean, reason?: string) =>
    db.from("auth_attempts").insert({ email_hash: emailHash, email_masked: maskEmail(email), ip_address: ip, user_agent: userAgent, success: false, blocked, block_reason: reason ?? null });

  if (await isIpBlocked(ip)) {
    await record(true, "ip_blocked");
    return { error: "Acesso temporariamente bloqueado. Fale com o suporte." };
  }
  const { data: lock } = await db.from("account_locks").select("locked_until").eq("email_hash", emailHash).maybeSingle();
  if (lock?.locked_until && new Date(lock.locked_until) > new Date()) {
    await record(true, "account_locked");
    return { error: "Muitas tentativas para este e-mail. Tente mais tarde." };
  }

  const window = s.login_window_minutes * 60;
  const emailOk = await allow(`login:email:${emailHash}`, s.max_login_attempts, window);
  const ipOk = await allow(`login:ip:${ip}`, s.max_login_attempts * 4, window);
  if (!emailOk) {
    await db.from("account_locks").upsert(
      { email_hash: emailHash, email_masked: maskEmail(email), reason: "too_many_attempts", failed_count: s.max_login_attempts, locked_until: new Date(Date.now() + s.account_lock_minutes * 60_000).toISOString() },
      { onConflict: "email_hash" },
    );
    await record(true, "email_rate_limit");
    return { error: "Muitas tentativas para este e-mail. Tente mais tarde." };
  }
  if (!ipOk) {
    await db.from("blocked_ips").upsert(
      { ip_address: ip, reason: "login_flood", automatic: true, blocked_until: new Date(Date.now() + s.ip_block_minutes * 60_000).toISOString() },
      { onConflict: "ip_address" },
    );
    await record(true, "ip_rate_limit");
    return { error: "Muitas tentativas desta rede. Tente mais tarde." };
  }

  await record(false);
  const supabase = await supabaseServer();
  const next = safeNext(form.get("next"));
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: { emailRedirectTo: `${env().APP_URL}/auth/callback?next=${encodeURIComponent(next)}`, shouldCreateUser: true },
  });
  if (error) {
    console.error("[login] signInWithOtp falhou", error.status, error.code, error.message);
    if (error.status === 429) {
      const secs = /after (\d+) seconds/.exec(error.message)?.[1];
      return secs
        ? { error: `Já enviamos um código há pouco. Use o último e-mail ou peça de novo em ${secs} segundos.`, email, next }
        : { error: "Limite de e-mails de acesso atingido. Tente de novo daqui a alguns minutos." };
    }
    return { error: "Não conseguimos enviar o e-mail agora. Tente em instantes." };
  }
  return {
    message: `Enviamos um e-mail para ${maskEmail(email)}. Digite o código abaixo ou toque no link do e-mail.`,
    email,
    next,
  };
}

// Código de 6 dígitos do mesmo e-mail. Funciona mesmo quando o link abre em outro navegador
// (app do Gmail, outro aparelho), que é onde o link mágico costuma falhar.
export async function verifyCode(_: LoginState, form: FormData): Promise<LoginState> {
  const parsed = z.email().max(200).safeParse(String(form.get("email") ?? "").trim().toLowerCase());
  const token = String(form.get("code") ?? "").replace(/\D/g, "");
  const next = safeNext(form.get("next"));
  if (!parsed.success) return { error: "Peça o código de novo." };
  const email = parsed.data;
  const keep = { email, next, message: undefined };
  if (token.length < 6 || token.length > 10) return { ...keep, error: "Digite o código que chegou no e-mail." };

  const { ip, userAgent } = await clientInfo();
  if (await isIpBlocked(ip)) return { error: "Acesso temporariamente bloqueado. Fale com o suporte." };
  const s = await settings();
  const emailHash = sha256(email);
  const db = supabaseAdmin();
  if (!(await allow(`login:code:${emailHash}`, s.max_login_attempts, s.login_window_minutes * 60))) {
    await db.from("auth_attempts").insert({ email_hash: emailHash, email_masked: maskEmail(email), ip_address: ip, user_agent: userAgent, success: false, blocked: true, block_reason: "code_rate_limit" });
    return { error: "Muitas tentativas. Peça um código novo daqui a pouco." };
  }

  const supabase = await supabaseServer();
  const { data, error } = await supabase.auth.verifyOtp({ email, token, type: "email" });
  if (error || !data.user) {
    await db.from("auth_attempts").insert({ email_hash: emailHash, email_masked: maskEmail(email), ip_address: ip, user_agent: userAgent, success: false, blocked: false, block_reason: "invalid_code" });
    return { ...keep, error: "Código inválido ou expirado. Confira o último e-mail que chegou." };
  }
  await db.from("auth_attempts").insert({ email_hash: emailHash, email_masked: maskEmail(email), user_id: data.user.id, ip_address: ip, user_agent: userAgent, success: true });
  await audit({ userId: data.user.id, module: "auth", action: "login", metadata: { provider: "email_code" } });
  redirect(next);
}

export async function signInWithGoogle(form: FormData) {
  const { ip } = await clientInfo();
  if (await isIpBlocked(ip)) redirect("/login?erro=bloqueado");
  const supabase = await supabaseServer();
  const next = safeNext(form.get("next"));
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: `${env().APP_URL}/auth/callback?next=${encodeURIComponent(next)}` },
  });
  if (error || !data.url) redirect("/login?erro=google");
  redirect(data.url);
}

export async function signOut() {
  const supabase = await supabaseServer();
  await supabase.auth.signOut();
  redirect("/");
}
