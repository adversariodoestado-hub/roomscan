import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

export function maskEmail(email: string) {
  const [name, domain] = email.split("@");
  if (!domain) return "***";
  return `${name.slice(0, 2)}***@${domain}`;
}

// Compara uma assinatura HMAC-SHA256 em tempo constante. Aceita hex puro ou "sha256=<hex>".
export function verifyHmacSha256(rawBody: string, secret: string, signature: string | null) {
  if (!signature) return false;
  const given = signature.replace(/^sha256=/i, "").trim();
  const expected = createHmac("sha256", secret).update(rawBody).digest("hex");
  if (given.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(given, "utf8"), Buffer.from(expected, "utf8"));
}
