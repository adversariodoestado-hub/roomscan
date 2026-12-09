import { z } from "zod";
import { audit } from "@/lib/audit";
import { getUser } from "@/lib/auth";
import { packById } from "@/lib/billing";
import { env } from "@/lib/env";
import { allow } from "@/lib/guard";
import { fail } from "@/lib/http";
import { stripe } from "@/lib/stripe";

const body = z.object({ pack: z.string().max(10) });

export async function POST(req: Request) {
  const user = await getUser();
  if (!user) return fail(401, "Faça login de novo.");
  if (!(await allow(`checkout:user:${user.id}`, 10, 3600))) return fail(429, "Muitas tentativas. Aguarde um pouco.");
  const parsed = body.safeParse(await req.json().catch(() => null));
  const pack = parsed.success ? packById(parsed.data.pack) : undefined;
  if (!pack) return fail(400, "Pacote inválido.");
  const s = stripe();
  if (!s) return fail(503, "Pagamentos ainda não configurados.");

  const session = await s.checkout.sessions.create({
    mode: "payment",
    customer_email: user.email ?? undefined,
    line_items: [{ quantity: 1, price_data: { currency: "brl", unit_amount: pack.priceCents, product_data: { name: `RoomScan: ${pack.label}` } } }],
    metadata: { user_id: user.id, credits: String(pack.credits), pack: pack.id },
    success_url: `${env().APP_URL}/cobranca?ok=1`,
    cancel_url: `${env().APP_URL}/cobranca`,
  });
  await audit({ userId: user.id, module: "billing", action: "checkout_started", metadata: { pack: pack.id } });
  return Response.json({ url: session.url });
}
