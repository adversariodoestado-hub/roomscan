-- RoomScan: esquema base (papéis, perfis, projetos, scans, jobs, tours, créditos)
-- Padrão de segurança herdado do NutriSoftPED:
--   * papéis em tabela própria (user_roles) + has_role() SECURITY DEFINER com search_path fixo
--   * is_admin() só vale com sessão em 2FA (aal2)
--   * toda tabela com RLS + GRANT explícito

-- ============ PAPÉIS ============
CREATE TYPE public.app_role AS ENUM ('admin', 'user');

CREATE TABLE public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role public.app_role NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, role)
);
GRANT SELECT ON public.user_roles TO authenticated;
GRANT ALL ON public.user_roles TO service_role;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role)
$$;
REVOKE EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO authenticated, service_role;

-- Admin só com 2FA validado na sessão atual.
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT auth.uid() IS NOT NULL
     AND public.has_role(auth.uid(), 'admin')
     AND coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
$$;
REVOKE EXECUTE ON FUNCTION public.is_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated, service_role;

CREATE POLICY "Users read own roles" ON public.user_roles
  FOR SELECT TO authenticated USING (user_id = auth.uid() OR public.is_admin());
-- Ninguém muda papéis pelo navegador. Promover ou rebaixar é ação do servidor
-- (service role), feita pelo painel de admin com 2FA e registrada na auditoria.

-- ============ UTILITÁRIOS ============
CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- ============ PERFIS ============
CREATE TABLE public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text CHECK (char_length(full_name) <= 120),
  kind text NOT NULL DEFAULT 'corretor' CHECK (kind IN ('corretor', 'designer', 'pessoal')),
  phone text CHECK (char_length(phone) <= 30),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, UPDATE ON public.profiles TO authenticated;
GRANT ALL ON public.profiles TO service_role;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users read own profile" ON public.profiles
  FOR SELECT TO authenticated USING (id = auth.uid() OR public.is_admin());
CREATE POLICY "Users update own profile" ON public.profiles
  FOR UPDATE TO authenticated USING (id = auth.uid()) WITH CHECK (id = auth.uid());
CREATE TRIGGER trg_profiles_updated_at BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Cria perfil e papel 'user' para cada conta nova. Nunca dá 'admin'.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.profiles (id, full_name, kind)
  VALUES (
    NEW.id,
    left(coalesce(NEW.raw_user_meta_data ->> 'full_name', NEW.raw_user_meta_data ->> 'name'), 120),
    CASE WHEN NEW.raw_user_meta_data ->> 'kind' IN ('corretor', 'designer', 'pessoal')
         THEN NEW.raw_user_meta_data ->> 'kind' ELSE 'corretor' END
  )
  ON CONFLICT (id) DO NOTHING;
  INSERT INTO public.user_roles (user_id, role) VALUES (NEW.id, 'user') ON CONFLICT DO NOTHING;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ============ PROJETOS (um imóvel) ============
CREATE TABLE public.projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
  address text CHECK (char_length(address) <= 300),
  details text CHECK (char_length(details) <= 300),
  price_label text CHECK (char_length(price_label) <= 60),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_projects_owner ON public.projects (owner_id, created_at DESC);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.projects TO authenticated;
GRANT ALL ON public.projects TO service_role;
ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owners manage projects" ON public.projects
  FOR ALL TO authenticated USING (owner_id = auth.uid()) WITH CHECK (owner_id = auth.uid());
CREATE POLICY "Admins read projects" ON public.projects
  FOR SELECT TO authenticated USING (public.is_admin());
CREATE TRIGGER trg_projects_updated_at BEFORE UPDATE ON public.projects
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ============ SCANS (um cômodo) ============
CREATE TABLE public.scans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  project_id uuid REFERENCES public.projects(id) ON DELETE SET NULL,
  room_name text NOT NULL CHECK (char_length(room_name) BETWEEN 1 AND 80),
  source text NOT NULL CHECK (source IN ('video', 'upload_video', 'lidar_file')),
  status text NOT NULL DEFAULT 'enviando'
    CHECK (status IN ('enviando', 'na_fila', 'processando', 'pronto', 'falhou')),
  stage text,
  progress integer NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 100),
  error_message text,
  capture_quality jsonb NOT NULL DEFAULT '{}',
  scale_m numeric CHECK (scale_m > 0),
  credit_charged boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_scans_owner ON public.scans (owner_id, created_at DESC);
CREATE INDEX idx_scans_status ON public.scans (status, updated_at);
-- O usuário só lê e apaga. Criação e mudança de status passam pelo servidor (service role),
-- para ninguém marcar o próprio scan como "pronto" ou pular a cobrança.
GRANT SELECT, DELETE ON public.scans TO authenticated;
GRANT UPDATE (room_name, project_id, scale_m) ON public.scans TO authenticated;
GRANT ALL ON public.scans TO service_role;
ALTER TABLE public.scans ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owners read scans" ON public.scans
  FOR SELECT TO authenticated USING (owner_id = auth.uid() OR public.is_admin());
CREATE POLICY "Owners rename scans" ON public.scans
  FOR UPDATE TO authenticated USING (owner_id = auth.uid()) WITH CHECK (owner_id = auth.uid());
CREATE POLICY "Owners delete scans" ON public.scans
  FOR DELETE TO authenticated USING (owner_id = auth.uid());
CREATE TRIGGER trg_scans_updated_at BEFORE UPDATE ON public.scans
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ============ ARQUIVOS DE CADA SCAN ============
CREATE TABLE public.scan_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scan_id uuid NOT NULL REFERENCES public.scans(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('video', 'lidar', 'splat', 'mesh', 'thumbnail', 'floorplan')),
  bucket text NOT NULL CHECK (bucket IN ('captures', 'models')),
  path text NOT NULL,
  bytes bigint,
  format text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (scan_id, kind)
);
GRANT SELECT ON public.scan_assets TO authenticated;
GRANT ALL ON public.scan_assets TO service_role;
ALTER TABLE public.scan_assets ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owners read assets" ON public.scan_assets
  FOR SELECT TO authenticated USING (
    public.is_admin()
    OR EXISTS (SELECT 1 FROM public.scans s WHERE s.id = scan_id AND s.owner_id = auth.uid())
  );

-- ============ JOBS DE RECONSTRUÇÃO ============
CREATE TABLE public.jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scan_id uuid NOT NULL REFERENCES public.scans(id) ON DELETE CASCADE,
  provider text NOT NULL,
  provider_job_id text,
  preset text,
  state text NOT NULL DEFAULT 'queued'
    CHECK (state IN ('queued', 'submitting', 'processing', 'importing', 'done', 'failed', 'cancelled')),
  provider_stage text,
  attempts integer NOT NULL DEFAULT 0,
  last_error text,
  next_poll_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  finished_at timestamptz,
  cost_usd numeric(10, 4),
  metadata jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_jobs_poll ON public.jobs (state, next_poll_at);
CREATE INDEX idx_jobs_scan ON public.jobs (scan_id, created_at DESC);
CREATE UNIQUE INDEX idx_jobs_provider_id ON public.jobs (provider, provider_job_id) WHERE provider_job_id IS NOT NULL;
GRANT SELECT ON public.jobs TO authenticated;
GRANT ALL ON public.jobs TO service_role;
ALTER TABLE public.jobs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins read jobs" ON public.jobs
  FOR SELECT TO authenticated USING (public.is_admin());
CREATE TRIGGER trg_jobs_updated_at BEFORE UPDATE ON public.jobs
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Linha do tempo de cada job (debug do admin).
CREATE TABLE public.job_events (
  id bigserial PRIMARY KEY,
  job_id uuid NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
  level text NOT NULL DEFAULT 'info' CHECK (level IN ('info', 'warning', 'error')),
  message text NOT NULL,
  data jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_job_events_job ON public.job_events (job_id, created_at);
GRANT SELECT ON public.job_events TO authenticated;
GRANT ALL ON public.job_events TO service_role;
GRANT USAGE ON SEQUENCE public.job_events_id_seq TO service_role;
ALTER TABLE public.job_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins read job events" ON public.job_events
  FOR SELECT TO authenticated USING (public.is_admin());

-- ============ TOURS PÚBLICOS ============
CREATE TABLE public.tours (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9-]{4,64}$'),
  is_public boolean NOT NULL DEFAULT false,
  agent_name text CHECK (char_length(agent_name) <= 80),
  agent_contact text CHECK (char_length(agent_contact) <= 120),
  views integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.tours TO authenticated;
GRANT ALL ON public.tours TO service_role;
ALTER TABLE public.tours ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owners manage tours" ON public.tours
  FOR ALL TO authenticated USING (owner_id = auth.uid())
  WITH CHECK (owner_id = auth.uid()
    AND EXISTS (SELECT 1 FROM public.projects p WHERE p.id = project_id AND p.owner_id = auth.uid()));
CREATE TRIGGER trg_tours_updated_at BEFORE UPDATE ON public.tours
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
-- Visitantes não leem a tabela. O tour público é servido pelo servidor, que confere is_public.

-- ============ MÓVEIS COLOCADOS (fase 2) ============
CREATE TABLE public.placed_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scan_id uuid NOT NULL REFERENCES public.scans(id) ON DELETE CASCADE,
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  width_m numeric NOT NULL CHECK (width_m > 0 AND width_m < 30),
  depth_m numeric NOT NULL CHECK (depth_m > 0 AND depth_m < 30),
  height_m numeric NOT NULL CHECK (height_m > 0 AND height_m < 10),
  position jsonb NOT NULL DEFAULT '[0,0,0]',
  rotation_y numeric NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.placed_items TO authenticated;
GRANT ALL ON public.placed_items TO service_role;
ALTER TABLE public.placed_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owners manage placed items" ON public.placed_items
  FOR ALL TO authenticated USING (owner_id = auth.uid())
  WITH CHECK (owner_id = auth.uid()
    AND EXISTS (SELECT 1 FROM public.scans s WHERE s.id = scan_id AND s.owner_id = auth.uid()));

-- ============ CRÉDITOS ============
-- Livro-razão imutável. Saldo = soma. Só o servidor escreve.
CREATE TABLE public.credit_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  delta integer NOT NULL CHECK (delta <> 0),
  reason text NOT NULL CHECK (reason IN ('purchase', 'scan', 'refund', 'admin_grant', 'signup_bonus')),
  scan_id uuid REFERENCES public.scans(id) ON DELETE SET NULL,
  external_ref text,
  note text CHECK (char_length(note) <= 200),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_credit_ledger_user ON public.credit_ledger (user_id, created_at DESC);
-- Idempotência: um pagamento do Stripe vira crédito uma vez só; um scan é cobrado uma vez só.
CREATE UNIQUE INDEX idx_credit_ledger_external ON public.credit_ledger (external_ref) WHERE external_ref IS NOT NULL;
CREATE UNIQUE INDEX idx_credit_ledger_scan_charge ON public.credit_ledger (scan_id) WHERE reason = 'scan';
CREATE UNIQUE INDEX idx_credit_ledger_scan_refund ON public.credit_ledger (scan_id) WHERE reason = 'refund';
GRANT SELECT ON public.credit_ledger TO authenticated;
GRANT ALL ON public.credit_ledger TO service_role;
ALTER TABLE public.credit_ledger ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users read own ledger" ON public.credit_ledger
  FOR SELECT TO authenticated USING (user_id = auth.uid() OR public.is_admin());

CREATE OR REPLACE FUNCTION public.credit_balance(_user_id uuid)
RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(sum(delta), 0)::integer FROM public.credit_ledger
  WHERE user_id = _user_id AND (_user_id = auth.uid() OR public.is_admin() OR auth.role() = 'service_role')
$$;
REVOKE EXECUTE ON FUNCTION public.credit_balance(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.credit_balance(uuid) TO authenticated, service_role;

-- Reserva 1 crédito para um scan, com trava por usuário para evitar corrida entre dois envios.
-- Retorna false se não há saldo. Chamado só pelo servidor.
CREATE OR REPLACE FUNCTION public.charge_scan_credit(_user_id uuid, _scan_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _balance integer;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(_user_id::text, 42));
  IF EXISTS (SELECT 1 FROM public.credit_ledger WHERE scan_id = _scan_id AND reason = 'scan') THEN
    RETURN true;
  END IF;
  SELECT coalesce(sum(delta), 0) INTO _balance FROM public.credit_ledger WHERE user_id = _user_id;
  IF _balance < 1 THEN
    RETURN false;
  END IF;
  INSERT INTO public.credit_ledger (user_id, delta, reason, scan_id) VALUES (_user_id, -1, 'scan', _scan_id);
  UPDATE public.scans SET credit_charged = true WHERE id = _scan_id;
  RETURN true;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.charge_scan_credit(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.charge_scan_credit(uuid, uuid) TO service_role;

-- Devolve o crédito de um scan que falhou (uma vez só).
CREATE OR REPLACE FUNCTION public.refund_scan_credit(_scan_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _user uuid;
BEGIN
  SELECT user_id INTO _user FROM public.credit_ledger WHERE scan_id = _scan_id AND reason = 'scan';
  IF _user IS NULL THEN
    RETURN false;
  END IF;
  INSERT INTO public.credit_ledger (user_id, delta, reason, scan_id)
  VALUES (_user, 1, 'refund', _scan_id)
  ON CONFLICT DO NOTHING;
  UPDATE public.scans SET credit_charged = false WHERE id = _scan_id;
  RETURN true;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.refund_scan_credit(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refund_scan_credit(uuid) TO service_role;

-- ============ STORAGE ============
-- Buckets privados. Caminho: <user_id>/<scan_id>/<arquivo>.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types) VALUES
  ('captures', 'captures', false, 2147483648,
    ARRAY['video/mp4', 'video/quicktime', 'video/webm', 'model/vnd.usdz+zip', 'model/gltf-binary',
          'application/octet-stream', 'application/zip']),
  ('models', 'models', false, 1073741824, NULL)
ON CONFLICT (id) DO NOTHING;

CREATE POLICY "Users upload own captures" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'captures' AND (storage.foldername(name))[1] = auth.uid()::text);
CREATE POLICY "Users read own captures" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id IN ('captures', 'models') AND (storage.foldername(name))[1] = auth.uid()::text);
CREATE POLICY "Users delete own captures" ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id IN ('captures', 'models') AND (storage.foldername(name))[1] = auth.uid()::text);
CREATE POLICY "Admins read all objects" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id IN ('captures', 'models') AND public.is_admin());
-- Modelos ('models') são gravados só pelo servidor (service role ignora RLS).
