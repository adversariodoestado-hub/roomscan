import "server-only";
import { env } from "@/lib/env";
import { splat3d } from "./splat3d";
import type { ReconstructionProvider } from "./types";

// Trocar de fornecedor = mudar RECONSTRUCTION_PROVIDER e implementar a mesma interface.
export function provider(): ReconstructionProvider {
  const e = env();
  switch (e.RECONSTRUCTION_PROVIDER) {
    case "splat3d":
      if (!e.SPLAT3D_API_KEY) throw new Error("SPLAT3D_API_KEY não configurada");
      return splat3d({ apiKey: e.SPLAT3D_API_KEY, baseUrl: e.SPLAT3D_API_URL });
    default:
      throw new Error(`Fornecedor de reconstrução sem adaptador: ${e.RECONSTRUCTION_PROVIDER}`);
  }
}
export * from "./types";
