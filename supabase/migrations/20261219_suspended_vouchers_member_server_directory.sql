-- Heraclaus Studio: scoped vouchers and member Bedrock server status.
-- Safe to run once on the production database. Existing vouchers default to ALL.

ALTER TABLE public.vouchers
  ADD COLUMN IF NOT EXISTS scope_type text NOT NULL DEFAULT 'ALL',
  ADD COLUMN IF NOT EXISTS addon_ids jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.vouchers ALTER COLUMN scope_type SET DEFAULT 'ALL';
ALTER TABLE public.vouchers ALTER COLUMN addon_ids SET DEFAULT '[]'::jsonb;

UPDATE public.vouchers
SET scope_type = 'ALL'
WHERE scope_type IS NULL OR scope_type NOT IN ('ALL','SPECIFIC');

UPDATE public.vouchers
SET addon_ids = '[]'::jsonb
WHERE addon_ids IS NULL OR jsonb_typeof(addon_ids) <> 'array';
ALTER TABLE public.vouchers ALTER COLUMN scope_type SET NOT NULL;
ALTER TABLE public.vouchers ALTER COLUMN addon_ids SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'vouchers_scope_type_check') THEN
    ALTER TABLE public.vouchers
      ADD CONSTRAINT vouchers_scope_type_check CHECK (scope_type IN ('ALL','SPECIFIC'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'vouchers_addon_ids_array_check') THEN
    ALTER TABLE public.vouchers
      ADD CONSTRAINT vouchers_addon_ids_array_check CHECK (jsonb_typeof(addon_ids) = 'array');
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_vouchers_scope_type ON public.vouchers (scope_type);

ALTER TABLE public.member_servers
  ADD COLUMN IF NOT EXISTS status_code text NOT NULL DEFAULT 'PENDING',
  ADD COLUMN IF NOT EXISTS status_players_online integer,
  ADD COLUMN IF NOT EXISTS status_players_max integer,
  ADD COLUMN IF NOT EXISTS status_version text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS status_motd text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS status_checked_at timestamptz,
  ADD COLUMN IF NOT EXISTS status_error text NOT NULL DEFAULT '';

-- Normalize any partial/legacy status values before applying the check constraint.
UPDATE public.member_servers
SET status_code = 'PENDING', status_checked_at = NULL
WHERE status_code IS NULL OR status_code NOT IN ('PENDING','ONLINE','OFFLINE','ERROR');
ALTER TABLE public.member_servers ALTER COLUMN status_code SET DEFAULT 'PENDING';
ALTER TABLE public.member_servers ALTER COLUMN status_code SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'member_servers_status_code_check') THEN
    ALTER TABLE public.member_servers
      ADD CONSTRAINT member_servers_status_code_check CHECK (status_code IN ('PENDING','ONLINE','OFFLINE','ERROR'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_member_servers_status_checked_at
  ON public.member_servers (status_checked_at DESC);
