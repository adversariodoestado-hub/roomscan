import type Stripe from "stripe";
import { audit } from "@/lib/audit";
import { packById } from "@/lib/billing";
import { env } from "@/lib/env";
import { recordError } from "@/lib/errors";
import { fail, ok } from "@/lib/http";
import { stripe } from "@/lib/stripe";
import { supabaseAdmin } from "@/lib/supabase/admin";

// Pagamento confirmado vira crédito uma vez só (external_ref = id da sessão, índice único).
export async function POST(req: Request) {
  const s = stripe();
  const secret = env().STRIPE_WEBHOOK_SECRET;
  if (!s || !secret) return fail(503, "stripe not configured");
  const raw = await req.text();
  let evt: Stripe.Event;
  try {
    evt = s.webhooks.constructEvent(raw, req.headers.get("stripe-signature") ?? "", secret);
  } catch {
    return fail(400, "bad signature");
  }

  if (evt.type === "checkout.session.completed" || evt.type === "checkout.session.async_payment_succeeded") {
    const session = evt.data.object as Stripe.Checkout.Session;
    if (session.payment_status !== "paid") return ok({ pending: true });
    const userId = session.metadata?.user_id;
    const pack = packById(session.metadata?.pack ?? "");
    if (!userId || !pack || session.amount_total !== pack.priceCents) {
      await recordError({ title: "Pagamento com metadados inválidos", source: "webhook", severity: "critical", metadata: { session: session.id } });
      return ok({ ignored: true });
    }
    const { error } = await supabaseAdmin()
      .from("credit_ledger")
      .insert({ user_id: userId, delta: pack.credits, reason: "purchase", external_ref: session.id, note: pack.label });
    if (error && error.code !== "23505") {
      await recordError({ title: "Falha ao creditar pagamento", message: error.message, source: "webhook", severity: "critical", userId, metadata: { session: session.id } });
      return fail(500, "ledger insert failed"); // Stripe tenta de novo
    }
    if (!error) await audit({ userId, module: "billing", action: "credits_purchased", resourceType: "checkout", resourceId: session.id, next: { credits: pack.credits } });
  }
  return ok();
}
