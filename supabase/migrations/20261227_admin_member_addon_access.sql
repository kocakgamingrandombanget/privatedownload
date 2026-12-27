-- General per-member addon entitlement management for free and paid catalog items.
-- Existing order/payment records remain untouched; all changes are soft entitlement updates.

ALTER TABLE public.member_library_access_events
  ALTER COLUMN order_id DROP NOT NULL;

ALTER TABLE public.member_library_access_events
  DROP CONSTRAINT IF EXISTS member_library_access_events_action_check;

-- Keep legacy SANDBOX_CLEARED audit rows readable, but reject new sandbox events.
-- NOT VALID avoids rewriting/deleting historical audit data; new writes are still checked.
ALTER TABLE public.member_library_access_events
  ADD CONSTRAINT member_library_access_events_action_check
  CHECK (action IN ('GRANTED', 'REVOKED', 'RESTORED')) NOT VALID;

CREATE OR REPLACE FUNCTION public.set_member_addon_entitlement(
  p_member_id bigint,
  p_addon_id text,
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
  IF btrim(coalesce(p_addon_id, '')) = '' THEN
    RAISE EXCEPTION 'Addon id is required.';
  END IF;
  IF length(v_reason) < 5 OR length(v_reason) > 500 THEN
    RAISE EXCEPTION 'Reason must contain 5 to 500 characters.';
  END IF;
  IF v_action NOT IN ('GRANT', 'REVOKE', 'RESTORE') THEN
    RAISE EXCEPTION 'Unsupported entitlement action.';
  END IF;

  PERFORM 1 FROM public.members WHERE id = p_member_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Member not found.'; END IF;
  PERFORM 1 FROM public.addons WHERE id = p_addon_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Addon not found.'; END IF;

  IF v_action = 'GRANT' THEN
    UPDATE public.member_library
      SET revoked_at = NULL, revoked_by = NULL, revoke_reason = NULL
      WHERE member_id = p_member_id AND addon_id = p_addon_id AND revoked_at IS NOT NULL
      RETURNING * INTO v_library;

    IF FOUND THEN
      v_event_action := 'RESTORED';
    ELSE
      SELECT * INTO v_library FROM public.member_library
        WHERE member_id = p_member_id AND addon_id = p_addon_id;
      IF FOUND AND v_library.revoked_at IS NULL THEN
        RAISE EXCEPTION 'Member already has active access to this addon.';
      END IF;
      INSERT INTO public.member_library (member_id, addon_id, source)
        VALUES (p_member_id, p_addon_id, 'ADMIN_GRANT')
        ON CONFLICT (member_id, addon_id) DO NOTHING
        RETURNING * INTO v_library;
      IF NOT FOUND THEN RAISE EXCEPTION 'Could not grant addon access.'; END IF;
      v_event_action := 'GRANTED';
    END IF;
  ELSIF v_action = 'REVOKE' THEN
    UPDATE public.member_library
      SET revoked_at = now(), revoked_by = v_actor, revoke_reason = v_reason
      WHERE member_id = p_member_id AND addon_id = p_addon_id AND revoked_at IS NULL
      RETURNING * INTO v_library;
    IF NOT FOUND THEN RAISE EXCEPTION 'Active addon access was not found.'; END IF;
    v_event_action := 'REVOKED';
  ELSE
    UPDATE public.member_library
      SET revoked_at = NULL, revoked_by = NULL, revoke_reason = NULL
      WHERE member_id = p_member_id AND addon_id = p_addon_id AND revoked_at IS NOT NULL
      RETURNING * INTO v_library;
    IF NOT FOUND THEN RAISE EXCEPTION 'Revoked addon access was not found.'; END IF;
    v_event_action := 'RESTORED';
  END IF;

  INSERT INTO public.member_library_access_events (
    member_id, addon_id, order_id, action, reason, actor
  ) VALUES (
    p_member_id, p_addon_id, v_library.order_id, v_event_action, v_reason, v_actor
  );

  RETURN jsonb_build_object(
    'member_id', p_member_id,
    'addon_id', p_addon_id,
    'order_id', v_library.order_id,
    'action', v_event_action,
    'changed_at', now()
  );
END;
$$;

REVOKE ALL ON FUNCTION public.set_member_addon_entitlement(bigint, text, text, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_member_addon_entitlement(bigint, text, text, text, text)
  TO service_role;
