// Pacotes de crédito. 1 crédito = 1 cômodo montado. Preço provisório (validar custo real do fornecedor).
export const PACKS = [
  { id: "p1", credits: 1, priceCents: 2000, label: "1 cômodo" },
  { id: "p5", credits: 5, priceCents: 9000, label: "5 cômodos" },
  { id: "p10", credits: 10, priceCents: 16000, label: "10 cômodos" },
] as const;
export type PackId = (typeof PACKS)[number]["id"];
export const packById = (id: string) => PACKS.find((p) => p.id === id);
export const brl = (cents: number) => (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
