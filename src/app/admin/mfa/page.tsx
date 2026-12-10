import { redirect } from "next/navigation";
import { adminState } from "@/lib/auth";
import { MfaSetup } from "./MfaSetup";

export const metadata = { title: "Verificação em duas etapas" };

export default async function MfaPage() {
  const state = await adminState();
  if (state === "not_admin") redirect("/painel");
  if (state === "ok") redirect("/admin");
  return (
    <main className="flex flex-1 items-center justify-center px-4 py-12">
      <div className="card w-full max-w-sm">
        <h1 className="text-xl font-semibold">Verificação em duas etapas</h1>
        <p className="mt-1 text-sm text-muted">O painel admin só abre com o código do aplicativo autenticador.</p>
        <MfaSetup />
      </div>
    </main>
  );
}
