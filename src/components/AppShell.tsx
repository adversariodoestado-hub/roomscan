import Link from "next/link";
import { signOut } from "@/app/login/actions";

export function AppShell({ children, admin = false, isAdmin = false }: { children: React.ReactNode; admin?: boolean; isAdmin?: boolean }) {
  const links = admin
    ? [["/admin", "Visão geral"], ["/admin/scans", "Scans"], ["/admin/erros", "Erros"], ["/admin/seguranca", "Segurança"], ["/painel", "Voltar ao app"]]
    : [["/painel", "Meus imóveis"], ["/novo", "Novo cômodo"], ["/cobranca", "Créditos"], ...(isAdmin ? [["/admin", "Admin"]] : [])];
  return (
    <div className="flex min-h-full flex-1 flex-col">
      <header className={`border-b border-line ${admin ? "bg-ink text-white" : "bg-white"}`}>
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
          <Link href={admin ? "/admin" : "/painel"} className="font-semibold tracking-tight">
            RoomScan{admin && <span className="ml-2 text-xs font-normal opacity-70">admin</span>}
          </Link>
          <nav className="flex flex-1 flex-wrap gap-4 text-sm">
            {links.map(([href, label]) => (
              <Link key={href} href={href} className="opacity-80 hover:opacity-100">{label}</Link>
            ))}
          </nav>
          <form action={signOut}>
            <button className="text-sm opacity-70 hover:opacity-100">Sair</button>
          </form>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6">{children}</main>
    </div>
  );
}

export function StatusPill({ status }: { status: string }) {
  const map: Record<string, [string, string]> = {
    enviando: ["Enviando", "bg-paper text-muted"],
    na_fila: ["Na fila", "bg-paper text-muted"],
    processando: ["Montando", "bg-amber-50 text-warn"],
    pronto: ["Pronto", "bg-brand-soft text-brand"],
    falhou: ["Falhou", "bg-red-50 text-danger"],
  };
  const [label, cls] = map[status] ?? [status, "bg-paper text-muted"];
  return <span className={`pill ${cls}`}>{label}</span>;
}
