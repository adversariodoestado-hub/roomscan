-- RoomScan: segurança, auditoria, erros e alertas (mesmo desenho do NutriSoftPED)

-- ============ CONFIGURAÇÕES DE SEGURANÇA (linha única) ============
CREATE TABLE public.security_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  singleton boolean NOT NULL DEFAULT true UNIQUE,
  max_login_attempts integer NOT NULL DEFAULT 5,
  login_window_minutes integer NOT NULL DEFAULT 15,
  account_lock_minutes integer NOT NULL DEFAULT 30,
  ip_block_minutes integer NOT NULL DEFAULT 60,
  max_scans_per_hour integer NOT NULL DEFAULT 10,
  max_uploads_per_hour_ip integer NOT NULL DEFAULT 20,
  capture_retention_days integer NOT NULL DEFAULT 30,
  audit_retention_days integer NOT NULL DEFAULT 365,
  error_retention_days integer NOT NULL DEFAULT 90,
  daily_gpu_budget_usd numeric(10, 2) NOT NULL DEFAULT 50,
  notify_emails text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT security_settings_singleton_chk CHECK (singleton)
);
GRANT SELECT, UPDATE ON public.security_settings TO authenticated;
GRANT ALL ON public.security_settings TO service_role;
ALTER TABLE public.security_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins read security settings" ON public.security_settings
  FOR SELECT TO authenticated USING (public.is_admin());
CREATE POLICY "Admins update security settings" ON public.security_settings
  FOR UPDATE TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE TRIGGER trg_security_settings_updated_at BEFORE UPDATE ON public.security_settings
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
INSERT INTO public.security_settings DEFAULT VALUES;

-- ============ TENTATIVAS DE LOGIN ============
CREATE TABLE public.auth_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email_hash text NOT NULL,
  email_masked text,
  user_id uuid,
  ip_address text,
  user_agent text,
  success boolean NOT NULL DEFAULT false,
  blocked boolean NOT NULL DEFAULT false,
  block_reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_auth_attempts_created ON public.auth_attempts (created_at DESC);
CREATE INDEX idx_auth_attempts_email ON public.auth_attempts (email_hash, created_at DESC);
CREATE INDEX idx_auth_attempts_ip ON public.auth_attempts (ip_address, created_at DESC);
GRANT SELECT ON public.auth_attempts TO authenticated;
GRANT ALL ON public.auth_attempts TO service_role;
ALTER TABLE public.auth_attempts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins read auth attempts" ON public.auth_attempts
  FOR SELECT TO authenticated USING (public.is_admin());

-- ============ IPS BLOQUEADOS ============
CREATE TABLE public.blocked_ips (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ip_address text NOT NULL UNIQUE,
  reason text,
  automatic boolean NOT NULL DEFAULT true,
  blocked_until timestamptz,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.blocked_ips TO authenticated;
GRANT ALL ON public.blocked_ips TO service_role;
ALTER TABLE public.blocked_ips ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins manage blocked ips" ON public.blocked_ips
  FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE TRIGGER trg_blocked_ips_updated_at BEFORE UPDATE ON public.blocked_ips
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ============ CONTAS TRAVADAS ============
CREATE TABLE public.account_locks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email_hash text NOT NULL UNIQUE,
  email_masked text,
  reason text,
  failed_count integer NOT NULL DEFAULT 0,
  locked_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, UPDATE, DELETE ON public.account_locks TO authenticated;
GRANT ALL ON public.account_locks TO service_role;
ALTER TABLE public.account_locks ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins manage account locks" ON public.account_locks
  FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE TRIGGER trg_account_locks_updated_at BEFORE UPDATE ON public.account_locks
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ============ LIMITES DE USO (rate limit) ============
CREATE TABLE public.rate_limits (
  bucket text NOT NULL,
  window_start timestamptz NOT NULL,
  hits integer NOT NULL DEFAULT 0,
  PRIMARY KEY (bucket, window_start)
);
GRANT ALL ON public.rate_limits TO service_role;
ALTER TABLE public.rate_limits ENABLE ROW LEVEL SECURITY;
-- Sem política: só o service role usa.

-- Conta uma chamada na janela e diz se passou do limite. Só servidor.
CREATE OR REPLACE FUNCTION public.rate_limit_hit(_bucket text, _limit integer, _window_seconds integer)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _start timestamptz := to_timestamp(floor(extract(epoch FROM now()) / _window_seconds) * _window_seconds);
DECLARE _hits integer;
BEGIN
  INSERT INTO public.rate_limits (bucket, window_start, hits) VALUES (_bucket, _start, 1)
  ON CONFLICT (bucket, window_start) DO UPDATE SET hits = public.rate_limits.hits + 1
  RETURNING hits INTO _hits;
  RETURN _hits <= _limit;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.rate_limit_hit(text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rate_limit_hit(text, integer, integer) TO service_role;

-- ============ AUDITORIA (imutável) ============
CREATE TABLE public.security_audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid,
  user_role text,
  module text NOT NULL,
  action text NOT NULL,
  severity text NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'warning', 'critical')),
  resource_type text,
  resource_id text,
  previous_value jsonb,
  new_value jsonb,
  ip_address text,
  user_agent text,
  metadata jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_audit_created ON public.security_audit_log (created_at DESC);
CREATE INDEX idx_audit_user ON public.security_audit_log (user_id, created_at DESC);
CREATE INDEX idx_audit_resource ON public.security_audit_log (resource_type, resource_id, created_at DESC);
GRANT SELECT ON public.security_audit_log TO authenticated;
GRANT ALL ON public.security_audit_log TO service_role;
ALTER TABLE public.security_audit_log ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins read audit log" ON public.security_audit_log
  FOR SELECT TO authenticated USING (public.is_admin());

CREATE OR REPLACE FUNCTION public.block_row_mutation()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  RAISE EXCEPTION 'Registro imutável: alteração não permitida';
END;
$$;
REVOKE EXECUTE ON FUNCTION public.block_row_mutation() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER trg_audit_log_immutable BEFORE UPDATE OR DELETE ON public.security_audit_log
  FOR EACH ROW EXECUTE FUNCTION public.block_row_mutation();
CREATE TRIGGER trg_auth_attempts_immutable BEFORE UPDATE OR DELETE ON public.auth_attempts
  FOR EACH ROW EXECUTE FUNCTION public.block_row_mutation();
-- credit_ledger não leva este gatilho: o ON DELETE SET NULL de scan_id precisa atualizar a linha.
-- Lá a proteção é não dar UPDATE/DELETE a ninguém além do service role.

-- Gravação pelo app: a identidade vem do token, nunca do cliente.
CREATE OR REPLACE FUNCTION public.log_security_audit(
  _module text, _action text, _severity text DEFAULT 'info',
  _resource_type text DEFAULT NULL, _resource_id text DEFAULT NULL,
  _previous_value jsonb DEFAULT NULL, _new_value jsonb DEFAULT NULL,
  _metadata jsonb DEFAULT '{}'::jsonb
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _id uuid; _uid uuid := auth.uid(); _role text;
BEGIN
  IF _uid IS NULL THEN
    RAISE EXCEPTION 'Não autenticado';
  END IF;
  SELECT role::text INTO _role FROM public.user_roles WHERE user_id = _uid ORDER BY role LIMIT 1;
  INSERT INTO public.security_audit_log
    (user_id, user_role, module, action, severity, resource_type, resource_id, previous_value, new_value, metadata)
  VALUES (
    _uid, coalesce(_role, 'user'), left(_module, 60), left(_action, 60),
    CASE WHEN _severity IN ('info', 'warning', 'critical') THEN _severity ELSE 'info' END,
    left(_resource_type, 60), left(_resource_id, 100), _previous_value, _new_value, coalesce(_metadata, '{}'::jsonb)
  ) RETURNING id INTO _id;
  RETURN _id;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.log_security_audit(text, text, text, text, text, jsonb, jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.log_security_audit(text, text, text, text, text, jsonb, jsonb, jsonb) TO authenticated;

-- ============ ERROS ============
CREATE TABLE public.error_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fingerprint text NOT NULL,
  title text NOT NULL,
  message text,
  stack text,
  source text NOT NULL DEFAULT 'web' CHECK (source IN ('web', 'server', 'worker', 'webhook')),
  pipeline_stage text,
  environment text NOT NULL DEFAULT 'production',
  severity text NOT NULL DEFAULT 'error' CHECK (severity IN ('warning', 'error', 'critical')),
  user_id uuid,
  scan_id uuid,
  url text,
  user_agent text,
  release_version text,
  resolved boolean NOT NULL DEFAULT false,
  resolved_at timestamptz,
  resolved_by uuid,
  occurrences integer NOT NULL DEFAULT 1,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  metadata jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX idx_error_events_fingerprint_env ON public.error_events (fingerprint, environment);
CREATE INDEX idx_error_events_open ON public.error_events (resolved, severity, last_seen_at DESC);
GRANT SELECT, UPDATE ON public.error_events TO authenticated;
GRANT ALL ON public.error_events TO service_role;
ALTER TABLE public.error_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins read error events" ON public.error_events
  FOR SELECT TO authenticated USING (public.is_admin());
CREATE POLICY "Admins update error events" ON public.error_events
  FOR UPDATE TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE TRIGGER trg_error_events_updated_at BEFORE UPDATE ON public.error_events
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Agrupa por fingerprint: soma ocorrências e reabre se voltou a acontecer. Só servidor.
CREATE OR REPLACE FUNCTION public.record_error_event(
  _fingerprint text, _title text, _message text, _stack text, _source text, _severity text,
  _pipeline_stage text DEFAULT NULL, _user_id uuid DEFAULT NULL, _scan_id uuid DEFAULT NULL,
  _url text DEFAULT NULL, _user_agent text DEFAULT NULL, _release text DEFAULT NULL,
  _environment text DEFAULT 'production', _metadata jsonb DEFAULT '{}'::jsonb
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _id uuid;
BEGIN
  INSERT INTO public.error_events (fingerprint, title, message, stack, source, severity, pipeline_stage,
    user_id, scan_id, url, user_agent, release_version, environment, metadata)
  VALUES (left(_fingerprint, 128), left(_title, 200), left(_message, 2000), left(_stack, 8000),
    CASE WHEN _source IN ('web', 'server', 'worker', 'webhook') THEN _source ELSE 'server' END,
    CASE WHEN _severity IN ('warning', 'error', 'critical') THEN _severity ELSE 'error' END,
    left(_pipeline_stage, 60), _user_id, _scan_id, left(_url, 500), left(_user_agent, 300),
    left(_release, 60), left(coalesce(_environment, 'production'), 20), coalesce(_metadata, '{}'::jsonb))
  ON CONFLICT (fingerprint, environment) DO UPDATE SET
    occurrences = public.error_events.occurrences + 1,
    last_seen_at = now(),
    message = EXCLUDED.message,
    stack = coalesce(EXCLUDED.stack, public.error_events.stack),
    scan_id = coalesce(EXCLUDED.scan_id, public.error_events.scan_id),
    resolved = false, resolved_at = NULL, resolved_by = NULL
  RETURNING id INTO _id;
  RETURN _id;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.record_error_event(text, text, text, text, text, text, text, uuid, uuid, text, text, text, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_error_event(text, text, text, text, text, text, text, uuid, uuid, text, text, text, text, jsonb) TO service_role;

-- ============ ALERTAS ============
CREATE TABLE public.alert_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_key text NOT NULL UNIQUE,
  label text NOT NULL,
  description text,
  threshold integer NOT NULL DEFAULT 1,
  window_minutes integer NOT NULL DEFAULT 60,
  severity text NOT NULL DEFAULT 'warning' CHECK (severity IN ('warning', 'critical')),
  channel_email boolean NOT NULL DEFAULT true,
  channel_in_app boolean NOT NULL DEFAULT true,
  enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, UPDATE ON public.alert_rules TO authenticated;
GRANT ALL ON public.alert_rules TO service_role;
ALTER TABLE public.alert_rules ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins manage alert rules" ON public.alert_rules
  FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE TRIGGER trg_alert_rules_updated_at BEFORE UPDATE ON public.alert_rules
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

INSERT INTO public.alert_rules (event_key, label, description, threshold, window_minutes, severity) VALUES
  ('high_error_rate', 'Taxa alta de erros', 'Erros registrados acima do limite na janela', 25, 60, 'critical'),
  ('brute_force', 'Ataque de força bruta', 'Tentativas de login falhas acima do limite', 20, 15, 'critical'),
  ('security_incident', 'Incidente de segurança', 'Evento de auditoria com severidade crítica', 1, 60, 'critical'),
  ('mass_export', 'Download em massa', 'Downloads de modelos acima do limite', 30, 60, 'warning'),
  ('pipeline_failures', 'Falhas seguidas no pipeline', 'Jobs de reconstrução que falharam na janela', 3, 60, 'critical'),
  ('queue_stalled', 'Fila parada', 'Jobs em processamento sem atualização há mais de 60 min', 1, 60, 'warning'),
  ('gpu_budget', 'Custo de reconstrução acima do orçamento', 'Gasto do dia acima de security_settings.daily_gpu_budget_usd', 1, 1440, 'warning');

CREATE TABLE public.alert_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rule_id uuid REFERENCES public.alert_rules(id) ON DELETE SET NULL,
  event_key text NOT NULL,
  severity text NOT NULL DEFAULT 'warning',
  title text NOT NULL,
  detail text,
  observed_value numeric,
  threshold numeric,
  acknowledged boolean NOT NULL DEFAULT false,
  acknowledged_by uuid,
  acknowledged_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_alert_events_created ON public.alert_events (created_at DESC);
CREATE INDEX idx_alert_events_key ON public.alert_events (event_key, created_at DESC);
GRANT SELECT, UPDATE ON public.alert_events TO authenticated;
GRANT ALL ON public.alert_events TO service_role;
ALTER TABLE public.alert_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins read alert events" ON public.alert_events
  FOR SELECT TO authenticated USING (public.is_admin());
CREATE POLICY "Admins acknowledge alert events" ON public.alert_events
  FOR UPDATE TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

-- ============ VISÃO GERAL DO ADMIN ============
CREATE OR REPLACE FUNCTION public.admin_overview(_since timestamptz DEFAULT (now() - interval '24 hours'))
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE result jsonb;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Acesso restrito a administradores com 2FA';
  END IF;
  SELECT jsonb_build_object(
    'new_users', (SELECT count(*) FROM public.profiles WHERE created_at >= _since),
    'scans_created', (SELECT count(*) FROM public.scans WHERE created_at >= _since),
    'scans_ready', (SELECT count(*) FROM public.scans WHERE status = 'pronto' AND updated_at >= _since),
    'scans_failed', (SELECT count(*) FROM public.scans WHERE status = 'falhou' AND updated_at >= _since),
    'queue', (SELECT count(*) FROM public.jobs WHERE state IN ('queued', 'submitting', 'processing', 'importing')),
    'open_errors', (SELECT count(*) FROM public.error_events WHERE NOT resolved),
    'critical_errors', (SELECT count(*) FROM public.error_events WHERE NOT resolved AND severity = 'critical'),
    'failed_logins', (SELECT count(*) FROM public.auth_attempts WHERE created_at >= _since AND NOT success),
    'blocked_ips', (SELECT count(*) FROM public.blocked_ips WHERE blocked_until IS NULL OR blocked_until > now()),
    'open_alerts', (SELECT count(*) FROM public.alert_events WHERE NOT acknowledged),
    'cost_usd', (SELECT coalesce(sum(cost_usd), 0) FROM public.jobs WHERE created_at >= _since),
    'credits_sold', (SELECT coalesce(sum(delta), 0) FROM public.credit_ledger WHERE reason = 'purchase' AND created_at >= _since)
  ) INTO result;
  RETURN result;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.admin_overview(timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_overview(timestamptz) TO authenticated;
