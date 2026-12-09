import { NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { maskEmail, sha256 } from "@/lib/hash";
import { clientInfo } from "@/lib/request";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { supabaseServer } from "@/lib/supabase/server";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const nextParam = url.searchParams.get("next") ?? "/painel";
  const next = /^\/[a-z0-9/_-]*$/i.test(nextParam) && !nextParam.startsWith("//") ? nextParam : "/painel";
  if (!code) return NextResponse.redirect(new URL("/login?erro=link", url.origin));

  const supabase = await supabaseServer();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error || !data.user) return NextResponse.redirect(new URL("/login?erro=link", url.origin));

  const { ip, userAgent } = await clientInfo();
  const email = data.user.email ?? "";
  await supabaseAdmin().from("auth_attempts").insert({
    email_hash: sha256(email.toLowerCase()), email_masked: maskEmail(email), user_id: data.user.id, ip_address: ip, user_agent: userAgent, success: true,
  });
  await audit({ userId: data.user.id, module: "auth", action: "login", metadata: { provider: data.user.app_metadata?.provider } });
  return NextResponse.redirect(new URL(next, url.origin));
}
