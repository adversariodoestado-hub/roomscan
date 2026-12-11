"use client";
import { useEffect, useRef, useState } from "react";
import { reportError } from "@/components/ErrorReporter";
import type { ModelView } from "@/lib/reconstruction/types";

type Mode = "andar" | "girar" | "cima";

// Visualizador de Gaussian Splatting (three.js + Spark). Carrega .spz/.ply/.sog por URL assinada.
export function SplatViewer({ url, view = null, scanId, className = "" }: { url: string; view?: ModelView | null; scanId?: string; className?: string }) {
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
        // O .spz já vem com Y para cima (padrão do formato); não girar o modelo.
        scene.add(splat);
        await splat.initialized;
        if (disposed) return;
        setLoading(100);

        // Enquadra pelo "miolo" do modelo: ignora pontos soltos (floaters) longe do cômodo,
        // que inflam a caixa e deixam a câmera longe demais.
        const { center, size } = robustBounds(THREE, splat);
        const radius = Math.max(size.x, size.z) / 2 || 2;
        // Ponto de partida: onde o vídeo foi gravado. A dica vem em coordenadas COLMAP (Y para baixo,
        // Z para a frente); o .spz está em Y para cima, Z para trás, então (x, y, z) vira (x, -y, -z).
        // Sem dica, usa o centro do miolo.
        const toScene = (v: [number, number, number]) => new THREE.Vector3(v[0], -v[1], -v[2]).applyMatrix4(splat.matrixWorld);
        const start = view ? toScene(view.position) : center.clone();
        const aim = view ? toScene(view.lookAt) : new THREE.Vector3(center.x, center.y, center.z - 1);
        const dir = aim.clone().sub(start).normalize();
        if (!Number.isFinite(dir.x) || dir.lengthSq() < 0.5) dir.set(0, 0, -1);

        const orbit = new OrbitControls(camera, renderer.domElement);
        orbit.enableDamping = true;
        const walk = new SparkControls({ canvas: renderer.domElement });
        let current: Mode = "girar";

        const apply = (m: Mode) => {
          current = m;
          if (m === "andar") {
            orbit.enabled = false;
            // Origem = posição da 1ª câmera do vídeo (convenção do reconstrutor), olhando para a frente.
            camera.position.copy(start);
            camera.lookAt(start.clone().add(dir));
          } else if (m === "girar") {
            orbit.enabled = true;
            orbit.enableRotate = true;
            // Começa onde o vídeo começou e gira em volta de um ponto logo à frente,
            // como olhar o cômodo parado no lugar.
            orbit.target.copy(start.clone().addScaledVector(dir, 0.8));
            camera.position.copy(start);
          } else {
            orbit.enabled = true;
            orbit.enableRotate = false;
            orbit.target.copy(center);
            camera.position.set(center.x, center.y + radius * 1.6, center.z + 0.001);
          }
          if (m === "andar") camera.lookAt(start.clone().add(dir));
          else camera.lookAt(orbit.target);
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
  }, [url, scanId, view]);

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

type Three = typeof import("three");
type SplatLike = {
  numSplats: number;
  matrixWorld: import("three").Matrix4;
  updateMatrixWorld?: (force?: boolean) => void;
  forEachSplat: (cb: (i: number, c: import("three").Vector3, s: import("three").Vector3, q: import("three").Quaternion, o: number) => void) => void;
  getBoundingBox: (centersOnly?: boolean) => import("three").Box3;
};

// Centro e tamanho pelos percentis 10–90 dos centros dos splats visíveis (amostrados).
function robustBounds(THREE: Three, splat: SplatLike) {
  splat.updateMatrixWorld?.(true);
  const step = Math.max(1, Math.floor((splat.numSplats || 1) / 150_000));
  const xs: number[] = [], ys: number[] = [], zs: number[] = [];
  const v = new THREE.Vector3();
  splat.forEachSplat((i, c, _s, _q, opacity) => {
    if (i % step !== 0 || opacity < 0.2) return;
    v.copy(c).applyMatrix4(splat.matrixWorld);
    xs.push(v.x); ys.push(v.y); zs.push(v.z);
  });
  if (xs.length < 100) {
    const box = splat.getBoundingBox(true).applyMatrix4(splat.matrixWorld);
    return { center: box.getCenter(new THREE.Vector3()), size: box.getSize(new THREE.Vector3()) };
  }
  const pct = (a: number[], p: number) => a[Math.min(a.length - 1, Math.floor(p * a.length))];
  for (const a of [xs, ys, zs]) a.sort((m, n) => m - n);
  const lo = new THREE.Vector3(pct(xs, 0.1), pct(ys, 0.1), pct(zs, 0.1));
  const hi = new THREE.Vector3(pct(xs, 0.9), pct(ys, 0.9), pct(zs, 0.9));
  return {
    center: new THREE.Vector3(pct(xs, 0.5), pct(ys, 0.5), pct(zs, 0.5)),
    size: hi.sub(lo).multiplyScalar(1.25),
  };
}
