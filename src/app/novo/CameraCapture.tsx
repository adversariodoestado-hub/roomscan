"use client";
import { useEffect, useRef, useState } from "react";
import { reportError } from "@/components/ErrorReporter";

export type CaptureResult = { blob: Blob; quality: { durationSeconds: number; coverage?: number; warnings?: string[] } };

const MIN_S = 30; // o fornecedor exige ao menos 30 s de vídeo
const MAX_S = 180;
const BINS = 12; // fatias de 30° para medir quanto do cômodo foi coberto

function pickMime() {
  const options = ["video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9", "video/webm"];
  return options.find((m) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(m)) ?? "";
}

export function CameraCapture({ onDone, onCancel }: { onDone: (r: CaptureResult) => void; onCancel: () => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recRef = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const bins = useRef<Set<number>>(new Set());
  const fastTurns = useRef(0);
  const lastAlpha = useRef<{ a: number; t: number } | null>(null);
  const startedAt = useRef(0);
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [coverage, setCoverage] = useState(0);
  const [fastWarnUntil, setFastWarnUntil] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [hasCompass, setHasCompass] = useState(false);

  useEffect(() => {
    let cancelled = false;
    navigator.mediaDevices
      ?.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false })
      .then((stream) => {
        if (cancelled) return stream.getTracks().forEach((t) => t.stop());
        streamRef.current = stream;
        if (videoRef.current) videoRef.current.srcObject = stream;
      })
      .catch((e: Error) => {
        setError("Não conseguimos abrir a câmera. Libere o acesso nas permissões do navegador.");
        reportError("Câmera não abriu", { message: e.message, stage: "captura" });
      });
    return () => {
      cancelled = true;
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  useEffect(() => {
    if (!recording) return;
    const id = setInterval(() => {
      const elapsed = Math.round((Date.now() - startedAt.current) / 1000);
      setSeconds(elapsed);
      if (elapsed >= MAX_S) stop();
    }, 1000);
    return () => clearInterval(id);
     
  }, [recording]);

  const hint = !recording
    ? "Fique num canto e aponte para o centro do cômodo."
    : fastWarnUntil > performance.now()
      ? "Mais devagar: giros rápidos borram o modelo."
      : seconds < 8
        ? "Ande devagar, de lado, mantendo o celular na altura do peito."
        : hasCompass && coverage < 0.5
          ? "Continue girando: falta cobrir boa parte do cômodo."
          : seconds < MIN_S
            ? `Continue. Mínimo de ${MIN_S} segundos.`
            : "Bom! Feche a volta e toque em Parar.";


  function onOrientation(e: DeviceOrientationEvent) {
    if (e.alpha === null) return;
    setHasCompass(true);
    bins.current.add(Math.floor(((e.alpha % 360) + 360) % 360 / (360 / BINS)));
    setCoverage(bins.current.size / BINS);
    const now = performance.now();
    const prev = lastAlpha.current;
    if (prev) {
      let d = Math.abs(e.alpha - prev.a);
      if (d > 180) d = 360 - d;
      const speed = d / ((now - prev.t) / 1000);
      if (speed > 90 && now - prev.t < 500) {
        fastTurns.current++;
        setFastWarnUntil(now + 2500);
      }
    }
    lastAlpha.current = { a: e.alpha, t: now };
  }

  async function start() {
    const stream = streamRef.current;
    if (!stream) return;
    // iOS pede permissão para o giroscópio num toque do usuário.
    const DOE = DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> };
    if (typeof DOE.requestPermission === "function") await DOE.requestPermission().catch(() => "denied");
    window.addEventListener("deviceorientation", onOrientation);

    const mimeType = pickMime();
    const rec = new MediaRecorder(stream, { ...(mimeType ? { mimeType } : {}), videoBitsPerSecond: 8_000_000 });
    chunks.current = [];
    rec.ondataavailable = (e) => e.data.size && chunks.current.push(e.data);
    rec.onstop = () => {
      window.removeEventListener("deviceorientation", onOrientation);
      const blob = new Blob(chunks.current, { type: (rec.mimeType || mimeType || "video/mp4").split(";")[0] });
      const warnings: string[] = [];
      if (fastTurns.current > 5) warnings.push("giros_rapidos");
      if (bins.current.size && bins.current.size < BINS / 2) warnings.push("pouca_cobertura");
      const durationSeconds = Math.round((Date.now() - startedAt.current) / 1000);
      onDone({ blob, quality: { durationSeconds, coverage: bins.current.size ? bins.current.size / BINS : undefined, warnings } });
    };
    startedAt.current = Date.now();
    rec.start(1000);
    recRef.current = rec;
    setSeconds(0);
    setRecording(true);
  }

  function stop() {
    setRecording(false);
    if (recRef.current?.state === "recording") recRef.current.stop();
  }

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black text-white">
      <video ref={videoRef} autoPlay playsInline muted className="absolute inset-0 h-full w-full object-cover" />
      <div className="relative flex items-center justify-between p-4">
        <button onClick={() => { stop(); onCancel(); }} className="rounded-full bg-black/50 px-3 py-1.5 text-sm">Cancelar</button>
        <span className="rounded-full bg-black/50 px-3 py-1.5 font-mono text-sm">
          {String(Math.floor(seconds / 60)).padStart(2, "0")}:{String(seconds % 60).padStart(2, "0")}
        </span>
      </div>
      <div className="relative mt-auto space-y-4 bg-gradient-to-t from-black/80 to-transparent p-5 pb-8">
        {error ? (
          <p className="rounded-lg bg-red-600/80 p-3 text-sm">{error}</p>
        ) : (
          <p className="text-center text-sm">{hint}</p>
        )}
        {hasCompass && (
          <div className="mx-auto flex max-w-xs gap-1" aria-label={`Cobertura ${Math.round(coverage * 100)}%`}>
            {Array.from({ length: BINS }, (_, i) => (
              <span key={i} className={`h-1.5 flex-1 rounded-full ${bins.current.has(i) ? "bg-emerald-400" : "bg-white/25"}`} />
            ))}
          </div>
        )}
        <div className="flex justify-center">
          {recording ? (
            <button onClick={stop} disabled={seconds < MIN_S} className="h-16 w-16 rounded-full border-4 border-white bg-red-600 disabled:opacity-60" aria-label="Parar" />
          ) : (
            <button onClick={start} disabled={!!error} className="h-16 w-16 rounded-full border-4 border-white bg-white/20" aria-label="Gravar" />
          )}
        </div>
      </div>
    </div>
  );
}
