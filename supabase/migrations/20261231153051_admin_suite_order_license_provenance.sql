-- Track which order provisioned a legacy Admin Suite license so status reversals
-- can withdraw only the Suite entitlement originating from that order.

ALTER TABLE public.members
  ADD COLUMN IF NOT EXISTS suite_license_order_id text;

CREATE OR REPLACE FUNCTION public.revoke_suite_license_when_order_status_changes()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_license_order_id text;
  v_replacement_order_id text;
  v_reason text;
BEGIN
  IF OLD.status = 'APPROVED'
     AND NEW.status <> 'APPROVED'
     AND OLD.member_id IS NOT NULL THEN
    SELECT suite_license_order_id
    INTO v_license_order_id
    FROM public.members
    WHERE id = OLD.member_id
    FOR UPDATE;

    IF v_license_order_id = OLD.id THEN
      SELECT o.id
      INTO v_replacement_order_id
      FROM public.addon_orders o
      WHERE o.member_id = OLD.member_id
        AND o.id <> OLD.id
        AND o.status = 'APPROVED'
        AND EXISTS (
          SELECT 1
          FROM jsonb_array_elements(coalesce(o.items, '[]'::jsonb)) AS item(value)
          WHERE lower(coalesce(item.value->>'is_suite_legacy', 'false')) = 'true'
        )
      ORDER BY o.created_at DESC
      LIMIT 1;

      IF v_replacement_order_id IS NOT NULL THEN
        UPDATE public.members
        SET suite_license_order_id = v_replacement_order_id
        WHERE id = OLD.member_id;
      ELSE
        UPDATE public.members
        SET account_tier = 'FREE',
            addon_license = NULL,
            suite_license_order_id = NULL
        WHERE id = OLD.member_id;

        v_reason := '[ADMIN ORDER STATUS CHANGE] Admin Suite license withdrawn because its source order is no longer APPROVED.';
        WITH revoked AS (
          UPDATE public.member_library
          SET revoked_at = now(),
              revoked_by = 'admin',
              revoke_reason = v_reason
          WHERE member_id = OLD.member_id
            AND source = 'LEGACY_SUITE'
            AND revoked_at IS NULL
          RETURNING member_id, addon_id, order_id
        )
        INSERT INTO public.member_library_access_events
          (member_id, addon_id, order_id, action, reason, actor)
        SELECT member_id, addon_id, coalesce(order_id, OLD.id), 'REVOKED', v_reason, 'admin'
        FROM revoked;
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_revoke_suite_license_on_order_status_change ON public.addon_orders;
CREATE TRIGGER trg_revoke_suite_license_on_order_status_change
AFTER UPDATE OF status ON public.addon_orders
FOR EACH ROW
WHEN (OLD.status = 'APPROVED' AND NEW.status <> 'APPROVED')
EXECUTE FUNCTION public.revoke_suite_license_when_order_status_changes();

REVOKE ALL ON FUNCTION public.revoke_suite_license_when_order_status_changes()
  FROM PUBLIC, anon, authenticated;
NOTIFY pgrst, 'reload schema';
