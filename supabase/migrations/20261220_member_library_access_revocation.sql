-- Heraclaus Studio: soft revoke / restore purchased addon entitlements.
-- Safe to run repeatedly. Existing orders and Library rows remain intact.

ALTER TABLE public.member_library
  ADD COLUMN IF NOT EXISTS revoked_at timestamptz,
  ADD COLUMN IF NOT EXISTS revoked_by text,
  ADD COLUMN IF NOT EXISTS revoke_reason text;

CREATE INDEX IF NOT EXISTS idx_member_library_active_member
  ON public.member_library (member_id, claimed_at DESC)
  WHERE revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS public.member_library_access_events (
  id bigserial PRIMARY KEY,
  member_id bigint NOT NULL,
  addon_id text NOT NULL,
  order_id text NOT NULL,
  action text NOT NULL CHECK (action IN ('REVOKED', 'RESTORED')),
  reason text NOT NULL,
  actor text NOT NULL DEFAULT 'admin',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_member_library_access_events_member_addon
  ON public.member_library_access_events (member_id, addon_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_member_library_access_events_order
  ON public.member_library_access_events (order_id, created_at DESC);

ALTER TABLE public.member_library_access_events ENABLE ROW LEVEL SECURITY;

-- Revoke or restore only the exact purchased entitlement tied to an approved order.
-- Entitlement state and the audit event are committed atomically.
CREATE OR REPLACE FUNCTION public.set_member_addon_access(
  p_member_id bigint,
  p_addon_id text,
  p_order_id text,
  p_action text,
  p_reason text,
  p_actor text DEFAULT 'admin'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_action text := upper(btrim(coalesce(p_action, '')));
  v_reason text := btrim(coalesce(p_reason, ''));
  v_actor text := coalesce(nullif(btrim(p_actor), ''), 'admin');
  v_library public.member_library%ROWTYPE;
  v_event_action text;
BEGIN
  IF p_member_id IS NULL OR p_member_id <= 0 THEN
    RAISE EXCEPTION 'Invalid member id.';
  END IF;
  IF btrim(coalesce(p_addon_id, '')) = '' OR btrim(coalesce(p_order_id, '')) = '' THEN
    RAISE EXCEPTION 'Addon id and order id are required.';
  END IF;
  IF length(v_reason) < 5 OR length(v_reason) > 500 THEN
    RAISE EXCEPTION 'Reason must contain 5 to 500 characters.';
  END IF;
  IF v_action NOT IN ('REVOKE', 'RESTORE') THEN
    RAISE EXCEPTION 'Unsupported access action.';
  END IF;

  IF v_action = 'REVOKE' THEN
    UPDATE public.member_library
    SET revoked_at = now(),
        revoked_by = v_actor,
        revoke_reason = v_reason
    WHERE member_id = p_member_id
      AND addon_id = p_addon_id
      AND order_id = p_order_id
      AND source = 'PURCHASE'
      AND revoked_at IS NULL
    RETURNING * INTO v_library;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Active purchased entitlement for this order was not found.';
    END IF;
    v_event_action := 'REVOKED';
  ELSE
    UPDATE public.member_library
    SET revoked_at = NULL,
        revoked_by = NULL,
        revoke_reason = NULL
    WHERE member_id = p_member_id
      AND addon_id = p_addon_id
      AND order_id = p_order_id
      AND source = 'PURCHASE'
      AND revoked_at IS NOT NULL
    RETURNING * INTO v_library;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Revoked purchased entitlement for this order was not found.';
    END IF;
    v_event_action := 'RESTORED';
  END IF;

  INSERT INTO public.member_library_access_events (
    member_id, addon_id, order_id, action, reason, actor
  ) VALUES (
    p_member_id, p_addon_id, p_order_id, v_event_action, v_reason, v_actor
  );

  RETURN jsonb_build_object(
    'member_id', p_member_id,
    'addon_id', p_addon_id,
    'order_id', p_order_id,
    'action', v_event_action,
    'changed_at', now()
  );
END;
$$;

REVOKE ALL ON FUNCTION public.set_member_addon_access(bigint, text, text, text, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_member_addon_access(bigint, text, text, text, text, text)
  TO service_role;
