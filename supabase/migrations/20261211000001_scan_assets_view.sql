-- Ponto de vista inicial do modelo 3D (posição mediana das câmeras do vídeo e para onde olhar),
-- vindo do reconstrutor. Coordenadas no sistema do reconstrutor (COLMAP: Y para baixo).
ALTER TABLE public.scan_assets ADD COLUMN IF NOT EXISTS view jsonb;
