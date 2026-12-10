"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { reportError } from "@/components/ErrorReporter";
import { createProject } from "@/app/projetos/actions";
import { CameraCapture, type CaptureResult } from "./CameraCapture";
import { uploadVideo } from "./upload";

type Step = "form" | "camera" | "uploading" | "no_credit";
const MAX_BYTES = 2 * 1024 ** 3;
const baseType = (t: string) => {
  const b = t.split(";")[0].trim();
  return b === "video/mp4" || b === "video/quicktime" || b === "video/webm" ? b : null;
};

export function NewScanFlow({ projects, defaultProjectId, supabaseUrl }: { projects: { id: string; title: string }[]; defaultProjectId?: string; supabaseUrl: string }) {
  const router = useRouter();
  const [step, setStep] = useState<Step>("form");
  const [roomName, setRoomName] = useState("");
  const [projectId, setProjectId] = useState(defaultProjectId ?? projects[0]?.id ?? "new");
  const [newTitle, setNewTitle] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [scanId, setScanId] = useState<string | null>(null);

  async function ensureProject() {
    if (projectId !== "new") return projectId;
    if (!newTitle.trim()) throw new Error("Dê um nome ao imóvel.");
    const id = await createProject({ title: newTitle });
    setProjectId(id);
    return id;
  }

  async function send(blob: Blob, source: "video" | "upload_video", quality?: CaptureResult["quality"]) {
    setError(null);
    const contentType = baseType(blob.type || "video/mp4");
    if (!contentType) return setError("Formato não aceito. Use MP4, MOV ou WebM.");
    if (blob.size > MAX_BYTES) return setError("Vídeo maior que 2 GB. Grave um trecho mais curto.");
    setStep("uploading");
    try {
      const pid = await ensureProject();
      const res = await fetch("/api/scans", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ roomName, projectId: pid, source, contentType }),
      });
      const created = await res.json();
      if (!res.ok) throw new Error(created.error ?? "Falha ao criar o cômodo.");
      setScanId(created.scanId);
      await uploadVideo({ supabaseUrl, bucket: created.bucket, path: created.path, blob, contentType, onProgress: setProgress });
      const start = await fetch(`/api/scans/${created.scanId}/start`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ path: created.path, contentType, quality }),
      });
      const started = await start.json();
      if (start.status === 402) return setStep("no_credit");
      if (!start.ok) throw new Error(started.error ?? "Falha ao iniciar.");
      router.push(`/scans/${created.scanId}`);
    } catch (e) {
      const err = e as Error;
      reportError("Envio do vídeo falhou", { message: err.message, stack: err.stack, stage: "upload", scanId: scanId ?? undefined });
      setError(err.message);
      setStep("form");
    }
  }

  if (step === "camera") {
    return <CameraCapture onCancel={() => setStep("form")} onDone={(r) => send(r.blob, "video", r.quality)} />;
  }
  if (step === "uploading") {
    return (
      <div className="card mt-6 max-w-lg">
        <p className="font-medium">Enviando o vídeo... {progress}%</p>
        <div className="mt-3 h-2 rounded-full bg-paper"><div className="h-2 rounded-full bg-brand transition-all" style={{ width: `${progress}%` }} /></div>
        <p className="mt-3 text-sm text-muted">Pode deixar a tela aberta. Se a conexão cair, o envio continua de onde parou.</p>
      </div>
    );
  }
  if (step === "no_credit") {
    return (
      <div className="card mt-6 max-w-lg">
        <p className="font-medium">O vídeo foi salvo, mas você está sem créditos.</p>
        <p className="mt-1 text-sm text-muted">Compre créditos e depois toque em &quot;Montar&quot; na página do cômodo.</p>
        <div className="mt-4 flex gap-3">
          <a href="/cobranca" className="btn-primary">Comprar créditos</a>
          {scanId && <a href={`/scans/${scanId}`} className="btn-ghost">Ver cômodo</a>}
        </div>
      </div>
    );
  }

  const ready = roomName.trim().length > 0 && (projectId !== "new" || newTitle.trim().length > 0);
  return (
    <div className="mt-6 grid max-w-3xl gap-6 md:grid-cols-2">
      <div className="card space-y-4 md:col-span-2">
        <div>
          <label className="label" htmlFor="room">Nome do cômodo</label>
          <input id="room" className="input" maxLength={80} value={roomName} onChange={(e) => setRoomName(e.target.value)} placeholder="Sala de estar" />
        </div>
        <div>
          <label className="label" htmlFor="proj">Imóvel</label>
          <select id="proj" className="input" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
            <option value="new">+ Novo imóvel</option>
          </select>
          {projectId === "new" && (
            <input className="input mt-2" maxLength={160} value={newTitle} onChange={(e) => setNewTitle(e.target.value)} placeholder="Apto 302, Rua das Flores, 120" />
          )}
        </div>
        {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-danger">{error}</p>}
      </div>
      <div className="card">
        <h2 className="font-semibold">Gravar agora</h2>
        <p className="mt-1 text-sm text-muted">Use a câmera traseira. O app guia a volta pelo cômodo.</p>
        <button className="btn-primary mt-4 w-full" disabled={!ready} onClick={() => setStep("camera")}>Abrir câmera</button>
      </div>
      <div className="card">
        <h2 className="font-semibold">Enviar um vídeo</h2>
        <p className="mt-1 text-sm text-muted">MP4, MOV ou WebM, de 30 segundos a 3 minutos.</p>
        <input type="file" accept="video/mp4,video/quicktime,video/webm" className="mt-4 block w-full text-sm" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        <button className="btn-ghost mt-3 w-full" disabled={!ready || !file} onClick={() => file && send(file, "upload_video")}>Enviar vídeo</button>
      </div>
    </div>
  );
}
