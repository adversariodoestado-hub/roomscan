# RoomScan

Grave um vídeo do cômodo com o celular e receba um modelo 3D (Gaussian Splatting) que o cliente percorre no navegador.
Público inicial: corretores de imóveis.

## Stack
- Next.js 16 (App Router, `src/proxy.ts`), React 19, Tailwind 4
- Supabase: Auth (link mágico, Google, 2FA TOTP para admin), Postgres com RLS, Storage privado
- Reconstrução por API de terceiros: [Splat3D](https://splat-3d.com) (`src/lib/reconstruction`, troca de fornecedor = novo adaptador)
- Visualizador: three.js + [Spark](https://sparkjs.dev) (`.spz`)
- Pagamentos: Stripe Checkout (cartão e Pix), créditos em livro-razão

## Fluxo
1. `/novo`: grava com a câmera (guia de cobertura pelo giroscópio) ou envia um vídeo.
2. Upload retomável (tus) direto para `captures/<user>/<scan>/` no Storage.
3. `POST /api/scans/[id]/start`: confere o arquivo, cobra 1 crédito, cria o job.
4. Cron a cada minuto (`/api/cron/reconstruction`) envia ao fornecedor, acompanha e importa o modelo para `models/`.
   O webhook do fornecedor (`/api/webhooks/reconstruction?job=&token=`) só antecipa a consulta; o token é HMAC por job.
5. Falhou? O crédito volta sozinho e o erro aparece em `/admin/erros`.
6. `/projetos/[id]`: publica o tour em `/t/<slug>` e gera o código de embed.

## Segurança (mesmo padrão do NutriSoftPED)
- Papéis em `user_roles` + `has_role()`; `is_admin()` exige papel admin **e** sessão aal2 (2FA).
- RLS e GRANT explícito em todas as tabelas. Status do scan e créditos só mudam pelo servidor.
- `security_audit_log` imutável (trigger bloqueia UPDATE/DELETE), gravado pelo servidor com IP e navegador.
- Login: IP bloqueado, conta travada, limite por e-mail e por IP, toda tentativa em `auth_attempts`.
- Ações sensíveis do admin (reprocessar, dar créditos, bloquear IP, mudar limites) pedem o código do autenticador de novo.
- `error_events` agrupados por impressão digital; `alert_rules`/`alert_events` (falhas no pipeline, fila parada, orçamento, erros).
- CI: `scripts/check-migration-security.mjs` barra tabela sem RLS/GRANT/política, função SECURITY DEFINER sem `search_path`
  e escrita para `anon`. Roda em todo PR e diariamente.

## Rodando
```bash
cp .env.example .env.local   # preencha
npm install
npx supabase db push         # aplica supabase/migrations
npm run dev
```
Primeiro admin: `insert into public.user_roles (user_id, role) values ('<uuid>', 'admin');` no SQL Editor.
Depois entre em `/admin`: ele pede o cadastro do autenticador.

Cron: no plano Hobby a Vercel só aceita cron diário, então `vercel.json` roda a limpeza e uma varredura da fila uma vez
por dia. O acompanhamento a cada minuto fica num agendador externo grátis (ex.: cron-job.org) chamando
`GET /api/cron/reconstruction` com o cabeçalho `Authorization: Bearer $CRON_SECRET`. No plano Pro, basta trocar o
schedule para `* * * * *`.

Stripe: webhook em `/api/webhooks/stripe` com os eventos `checkout.session.completed` e `checkout.session.async_payment_succeeded`.

## Testes
```bash
npm test                      # migrações + RLS em Postgres na memória (PGlite) e testes de unidade
npm run check:migrations
npm run lint && npm run typecheck && npm run build
```
