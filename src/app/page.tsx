import Link from "next/link";
import { getUser } from "@/lib/auth";

export default async function Home() {
  const user = await getUser();
  return (
    <main className="flex flex-1 flex-col">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between px-4 py-4">
        <span className="font-semibold tracking-tight">RoomScan</span>
        <Link href={user ? "/painel" : "/login"} className="btn-ghost">{user ? "Abrir painel" : "Entrar"}</Link>
      </header>
      <section className="mx-auto grid w-full max-w-6xl flex-1 items-center gap-10 px-4 py-10 md:grid-cols-2">
        <div>
          <h1 className="text-4xl font-semibold leading-tight tracking-tight md:text-5xl">Grave o cômodo com o celular. Receba um tour 3D.</h1>
          <p className="mt-4 max-w-md text-lg text-muted">
            Para corretores: um vídeo de um minuto vira um modelo 3D que o cliente percorre no navegador, sem instalar nada.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href={user ? "/novo" : "/login"} className="btn-primary">Começar agora</Link>
            <a href="#como" className="btn-ghost">Como funciona</a>
          </div>
        </div>
        <div className="aspect-[4/3] rounded-2xl border border-line bg-gradient-to-br from-brand-soft to-white" aria-hidden />
      </section>
      <section id="como" className="border-t border-line bg-white">
        <div className="mx-auto grid max-w-6xl gap-6 px-4 py-12 md:grid-cols-3">
          {[
            ["1. Grave", "Ande devagar pelo cômodo, em volta, por 30 a 90 segundos. O app guia você na tela."],
            ["2. Aguarde", "Montamos o 3D na nuvem em cerca de 15 minutos. Você recebe o aviso no painel."],
            ["3. Compartilhe", "Envie o link do tour ou coloque no anúncio. O cliente anda pelo imóvel no celular."],
          ].map(([t, d]) => (
            <div key={t}>
              <h2 className="font-semibold">{t}</h2>
              <p className="mt-1 text-sm text-muted">{d}</p>
            </div>
          ))}
        </div>
      </section>
    </main>
  );
}
