import Link from "next/link";
import { LoginForm } from "./LoginForm";
import { env } from "@/lib/env";
import { signInWithGoogle } from "./actions";

export const metadata = { title: "Entrar" };

const ERRORS: Record<string, string> = {
  link: "O link expirou ou já foi usado. Peça outro.",
  google: "Não conseguimos entrar com o Google. Tente de novo.",
  bloqueado: "Acesso temporariamente bloqueado.",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const next = typeof sp.next === "string" ? sp.next : "/painel";
  const erro = typeof sp.erro === "string" ? ERRORS[sp.erro] : undefined;
  return (
    <main className="flex flex-1 items-center justify-center px-4 py-12">
      <div className="card w-full max-w-sm">
        <Link href="/" className="text-sm text-muted">RoomScan</Link>
        <h1 className="mt-2 text-xl font-semibold">Entrar</h1>
        <p className="mt-1 text-sm text-muted">Sem senha: mandamos um código para o seu e-mail.</p>
        {erro && <p className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-danger">{erro}</p>}
        <LoginForm next={next} />
        {env().GOOGLE_LOGIN_ENABLED === "1" && (
          <>
            <div className="my-4 flex items-center gap-3 text-xs text-muted"><span className="h-px flex-1 bg-line" />ou<span className="h-px flex-1 bg-line" /></div>
            <form action={signInWithGoogle}>
              <input type="hidden" name="next" value={next} />
              <button className="btn-ghost w-full">Continuar com Google</button>
            </form>
          </>
        )}
      </div>
    </main>
  );
}
