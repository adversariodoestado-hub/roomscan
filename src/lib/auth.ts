import "server-only";
import { redirect } from "next/navigation";
import { supabaseServer } from "@/lib/supabase/server";

export type CurrentUser = { id: string; email: string | null };

export async function getUser(): Promise<CurrentUser | null> {
  const supabase = await supabaseServer();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return null;
  return { id: data.user.id, email: data.user.email ?? null };
}

export async function requireUser(): Promise<CurrentUser> {
  const user = await getUser();
  if (!user) redirect("/login");
  return user;
}

// Admin = papel admin + sessão em 2FA (aal2). O banco confere de novo em is_admin().
export async function adminState(): Promise<"not_admin" | "needs_mfa" | "ok"> {
  const supabase = await supabaseServer();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return "not_admin";
  const { data: roles } = await supabase.from("user_roles").select("role").eq("user_id", data.user.id);
  if (!roles?.some((r) => r.role === "admin")) return "not_admin";
  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  return aal?.currentLevel === "aal2" ? "ok" : "needs_mfa";
}

export async function requireAdmin(): Promise<CurrentUser> {
  const state = await adminState();
  if (state === "not_admin") redirect("/painel");
  if (state === "needs_mfa") redirect("/admin/mfa");
  return (await getUser())!;
}
