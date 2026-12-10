import Link from "next/link";
import { notFound } from "next/navigation";
import { AppShell, StatusPill } from "@/components/AppShell";
import { requireUser } from "@/lib/auth";
import { env } from "@/lib/env";
import { supabaseServer } from "@/lib/supabase/server";
import { saveTour } from "../actions";
import { CopyField } from "./CopyField";

export const metadata = { title: "Imóvel" };

export default async function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await supabaseServer();
  const { data: project } = await supabase.from("projects").select("id, title, address, price_label, details").eq("id", id).maybeSingle();
  if (!project) notFound();
  const [{ data: scans }, { data: tour }] = await Promise.all([
    supabase.from("scans").select("id, room_name, status, created_at").eq("project_id", id).order("created_at"),
    supabase.from("tours").select("slug, is_public, agent_name, agent_contact, views").eq("project_id", id).maybeSingle(),
  ]);
  const ready = (scans ?? []).filter((s) => s.status === "pronto").length;
  const link = tour ? `${env().APP_URL}/t/${tour.slug}` : null;

  return (
    <AppShell>
      <Link href="/painel" className="text-sm text-muted">← Meus imóveis</Link>
      <h1 className="mt-2 text-2xl font-semibold">{project.title}</h1>
      {project.address && <p className="text-sm text-muted">{project.address}</p>}

      <div className="mt-6 grid gap-6 md:grid-cols-[2fr_1fr]">
        <div className="card">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">Cômodos</h2>
            <Link href={`/novo?projeto=${id}`} className="btn-ghost">+ Cômodo</Link>
          </div>
          <ul className="mt-3 divide-y divide-line text-sm">
            {(scans ?? []).map((s) => (
              <li key={s.id} className="flex items-center justify-between py-2.5">
                <Link href={`/scans/${s.id}`} className="hover:underline">{s.room_name}</Link>
                <StatusPill status={s.status} />
              </li>
            ))}
            {!scans?.length && <li className="py-2 text-muted">Nenhum cômodo ainda.</li>}
          </ul>
        </div>

        <form action={saveTour} className="card space-y-3">
          <h2 className="font-semibold">Tour para o cliente</h2>
          <input type="hidden" name="projectId" value={id} />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="isPublic" defaultChecked={tour?.is_public ?? false} disabled={!ready} />
            Publicar o tour ({ready} cômodo(s) pronto(s))
          </label>
          <div>
            <label className="label" htmlFor="agentName">Seu nome no tour</label>
            <input id="agentName" name="agentName" className="input" maxLength={80} defaultValue={tour?.agent_name ?? ""} />
          </div>
          <div>
            <label className="label" htmlFor="agentContact">Contato (WhatsApp ou e-mail)</label>
            <input id="agentContact" name="agentContact" className="input" maxLength={120} defaultValue={tour?.agent_contact ?? ""} />
          </div>
          <button className="btn-primary w-full" disabled={!ready}>Salvar</button>
          {link && tour?.is_public && (
            <div className="space-y-2 pt-2 text-sm">
              <CopyField label="Link" value={link} />
              <CopyField label="Código para o site" value={`<iframe src="${link}/embed" width="100%" height="520" style="border:0" allow="fullscreen; gyroscope; accelerometer"></iframe>`} />
              <p className="text-muted">{tour.views} visualização(ões)</p>
            </div>
          )}
        </form>
      </div>
    </AppShell>
  );
}
