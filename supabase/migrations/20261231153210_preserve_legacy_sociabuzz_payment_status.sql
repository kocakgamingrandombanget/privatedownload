-- Keep legacy verified SociaBuzz payment metadata intact when an already-approved
-- no-receipt legacy order is moved to another administrative status.
CREATE OR REPLACE FUNCTION public.preserve_legacy_sociabuzz_payment_on_order_status_change()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
  IF OLD.status = 'APPROVED'
     AND NEW.status <> 'APPROVED'
     AND lower(coalesce(OLD.payment_provider, '')) = 'sociabuzz'
     AND nullif(btrim(coalesce(OLD.receipt_path, '')), '') IS NULL
     AND lower(coalesce(OLD.manual_payment_status, 'not_started')) = 'not_started'
     AND lower(coalesce(OLD.sociabuzz_status, '')) = 'verified_manually'
     AND length(btrim(coalesce(OLD.sociabuzz_reference, ''))) >= 5 THEN
    NEW.manual_payment_status := 'not_started';
    NEW.sociabuzz_status := 'verified_manually';
    NEW.sociabuzz_reference := OLD.sociabuzz_reference;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_preserve_legacy_sociabuzz_payment_on_order_status_change
  ON public.addon_orders;
CREATE TRIGGER trg_preserve_legacy_sociabuzz_payment_on_order_status_change
BEFORE UPDATE OF status ON public.addon_orders
FOR EACH ROW
WHEN (OLD.status = 'APPROVED' AND NEW.status <> 'APPROVED')
EXECUTE FUNCTION public.preserve_legacy_sociabuzz_payment_on_order_status_change();

REVOKE ALL ON FUNCTION public.preserve_legacy_sociabuzz_payment_on_order_status_change()
  FROM PUBLIC, anon, authenticated;
NOTIFY pgrst, 'reload schema';
