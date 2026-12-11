import Link from "next/link";
import { notFound } from "next/navigation";
import { AppShell, StatusPill } from "@/components/AppShell";
import { SplatViewer } from "@/components/SplatViewer";
import { requireUser } from "@/lib/auth";
import { modelViews, signedModelUrls } from "@/lib/models";
import { supabaseServer } from "@/lib/supabase/server";
import { ScanProgress, StartButton } from "./ScanProgress";

export const metadata = { title: "Cômodo" };

export default async function ScanPage({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await supabaseServer();
  const { data: scan } = await supabase
    .from("scans")
    .select("id, room_name, status, stage, progress, error_message, project_id, created_at, projects(title)")
    .eq("id", id)
    .maybeSingle();
  if (!scan) notFound();
  const { data: video } = await supabase.from("scan_assets").select("path, format").eq("scan_id", id).eq("kind", "video").maybeSingle();
  const urls = scan.status === "pronto" ? await signedModelUrls([id]) : new Map<string, string>();
  const views = scan.status === "pronto" ? await modelViews([id]) : new Map();
  const project = scan.projects as unknown as { title: string } | null;

  return (
    <AppShell>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        {scan.project_id && <Link href={`/projetos/${scan.project_id}`} className="text-sm text-muted">← {project?.title ?? "Imóvel"}</Link>}
      </div>
      <div className="mb-4 flex items-center gap-3">
        <h1 className="text-2xl font-semibold">{scan.room_name}</h1>
        <StatusPill status={scan.status} />
      </div>
      {scan.status === "pronto" && urls.get(id) ? (
        <SplatViewer url={urls.get(id)!} view={views.get(id) ?? null} scanId={id} className="h-[70vh]" />
      ) : scan.status === "enviando" && video ? (
        <div className="card max-w-lg">
          <p className="font-medium">O vídeo está salvo e aguarda para ser montado.</p>
          <p className="mt-1 text-sm text-muted">{scan.stage === "Sem créditos" ? "Faltaram créditos na hora do envio." : "Toque para começar."}</p>
          <StartButton scanId={id} path={video.path} contentType={video.format ?? "video/mp4"} />
        </div>
      ) : (
        <ScanProgress scanId={id} initial={{ status: scan.status, stage: scan.stage, progress: scan.progress, error_message: scan.error_message }} />
      )}
    </AppShell>
  );
}
