"use client";
import { useEffect, useRef, useState } from "react";
import { reportError } from "@/components/ErrorReporter";

type Mode = "andar" | "girar" | "cima";

// Visualizador de Gaussian Splatting (three.js + Spark). Carrega .spz/.ply/.sog por URL assinada.
export function SplatViewer({ url, scanId, className = "" }: { url: string; scanId?: string; className?: string }) {
  const host = useRef<HTMLDivElement>(null);
  const setModeRef = useRef<(m: Mode) => void>(() => {});
  const [mode, setMode] = useState<Mode>("girar");
  const [loading, setLoading] = useState(0);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let disposed = false;
    let cleanup = () => {};
    (async () => {
      try {
        const THREE = await import("three");
        const { OrbitControls } = await import("three/examples/jsm/controls/OrbitControls.js");
        const { SparkRenderer, SplatMesh, SparkControls } = await import("@sparkjsdev/spark");
        if (disposed || !host.current) return;
        const el = host.current;
        const renderer = new THREE.WebGLRenderer({ antialias: false });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        renderer.setSize(el.clientWidth, el.clientHeight);
        el.appendChild(renderer.domElement);
        const scene = new THREE.Scene();
        scene.background = new THREE.Color("#101214");
        const camera = new THREE.PerspectiveCamera(70, el.clientWidth / el.clientHeight, 0.01, 500);
        scene.add(new SparkRenderer({ renderer }));

        const fileName = new URL(url).pathname.split("/").pop() ?? "model.spz";
        const splat = new SplatMesh({ url, fileName, onProgress: (e) => e.total && setLoading(Math.round((e.loaded / e.total) * 100)) });
        // Muitos reconstrutores exportam com Y para baixo.
        splat.quaternion.set(1, 0, 0, 0);
        scene.add(splat);
        await splat.initialized;
        if (disposed) return;
        setLoading(100);

        const box = splat.getBoundingBox(true).applyMatrix4(splat.matrixWorld);
        const center = box.getCenter(new THREE.Vector3());
        const size = box.getSize(new THREE.Vector3());
        const radius = Math.max(size.x, size.z) / 2 || 2;

        const orbit = new OrbitControls(camera, renderer.domElement);
        orbit.enableDamping = true;
        const walk = new SparkControls({ canvas: renderer.domElement });
        let current: Mode = "girar";

        const apply = (m: Mode) => {
          current = m;
          if (m === "andar") {
            orbit.enabled = false;
            camera.position.set(center.x, center.y, center.z);
            camera.lookAt(center.x, center.y, center.z - 1);
          } else if (m === "girar") {
            orbit.enabled = true;
            orbit.enableRotate = true;
            orbit.target.copy(center);
            camera.position.set(center.x + radius * 0.6, center.y + radius * 0.3, center.z + radius * 0.6);
          } else {
            orbit.enabled = true;
            orbit.enableRotate = false;
            orbit.target.copy(center);
            camera.position.set(center.x, center.y + radius * 2.2, center.z + 0.001);
          }
          camera.lookAt(m === "andar" ? new THREE.Vector3(center.x, center.y, center.z - 1) : center);
        };
        setModeRef.current = apply;
        apply("girar");

        const onResize = () => {
          camera.aspect = el.clientWidth / el.clientHeight;
          camera.updateProjectionMatrix();
          renderer.setSize(el.clientWidth, el.clientHeight);
        };
        const ro = new ResizeObserver(onResize);
        ro.observe(el);
        renderer.setAnimationLoop(() => {
          if (current === "andar") walk.update(camera);
          else orbit.update();
          renderer.render(scene, camera);
        });
        cleanup = () => {
          ro.disconnect();
          renderer.setAnimationLoop(null);
          orbit.dispose();
          splat.dispose();
          renderer.dispose();
          renderer.domElement.remove();
        };
      } catch (e) {
        const err = e as Error;
        setFailed(true);
        reportError("Visualizador 3D falhou", { message: err.message, stack: err.stack, stage: "viewer", scanId });
      }
    })();
    return () => {
      disposed = true;
      cleanup();
    };
  }, [url, scanId]);

  const choose = (m: Mode) => {
    setMode(m);
    setModeRef.current(m);
  };

  return (
    <div className={`relative overflow-hidden rounded-xl bg-[#101214] ${className}`}>
      <div ref={host} className="absolute inset-0 touch-none" />
      {loading < 100 && !failed && (
        <div className="absolute inset-0 flex items-center justify-center text-sm text-white/80">Carregando o 3D... {loading}%</div>
      )}
      {failed && (
        <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-white/80">
          Não conseguimos abrir o 3D neste aparelho. Tente outro navegador ou atualize a página.
        </div>
      )}
      <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 gap-1 rounded-full bg-black/60 p-1 text-xs text-white">
        {(["andar", "girar", "cima"] as Mode[]).map((m) => (
          <button key={m} onClick={() => choose(m)} className={`rounded-full px-3 py-1.5 ${mode === m ? "bg-white text-ink" : ""}`}>
            {m === "andar" ? "Andar" : m === "girar" ? "Girar" : "Vista de cima"}
          </button>
        ))}
      </div>
    </div>
  );
}
