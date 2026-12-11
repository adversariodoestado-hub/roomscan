import "server-only";
import { z } from "zod";

// Variáveis só do servidor. Falha cedo se faltar algo, com a lista do que falta.
// Chaves copiadas do painel às vezes vêm mascaradas ("••••"). Só aceita ASCII visível.
const key = (min: number) =>
  z.string().min(min).regex(/^[\x21-\x7E]+$/, "contém caracteres inválidos (chave mascarada ou com espaço?)");

const schema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.string().url(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: key(20),
  SUPABASE_SERVICE_ROLE_KEY: key(20),
  APP_URL: z.string().url(),
  CRON_SECRET: key(24),
  RECONSTRUCTION_PROVIDER: z.enum(["splat3d"]).default("splat3d"),
  RECONSTRUCTION_PRESET: z.string().default("standard"),
  RECONSTRUCTION_WEBHOOK_SECRET: key(24),
  SPLAT3D_API_KEY: key(8).optional(),
  SPLAT3D_API_URL: z.string().url().default("https://api.splat-3d.com"),
  STRIPE_SECRET_KEY: z.string().optional(),
  STRIPE_WEBHOOK_SECRET: z.string().optional(),
  // "1" só depois de ativar o provedor Google no Supabase.
  GOOGLE_LOGIN_ENABLED: z.string().optional(),
  RELEASE_VERSION: z.string().default("dev"),
});

export type ServerEnv = z.infer<typeof schema>;
let cached: ServerEnv | null = null;

export function env(): ServerEnv {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const missing = parsed.error.issues.map((i) => `${i.path.join(".")} (${i.message})`).join(", ");
    throw new Error(`Variáveis de ambiente inválidas ou ausentes: ${missing}`);
  }
  cached = parsed.data;
  return cached;
}
