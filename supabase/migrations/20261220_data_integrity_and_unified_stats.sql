-- Heraclaus Studio: unify catalog/stat counters and stop new duplicate records.
-- Safe-forward migration: it does NOT delete or merge existing duplicate rows.

-- -----------------------------------------------------------------------------
-- Catalog release-download aggregation stays in Postgres so PostgREST row limits
-- cannot truncate a product's release totals.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_addon_release_download_totals(p_addon_ids text[])
RETURNS TABLE(addon_id text, total_downloads bigint)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT r.addon_id,
         sum(greatest(0, coalesce(r.downloads, 0)))::bigint AS total_downloads
  FROM public.releases r
  WHERE r.addon_id = ANY(coalesce(p_addon_ids, ARRAY[]::text[]))
  GROUP BY r.addon_id;
$$;
REVOKE ALL ON FUNCTION public.get_addon_release_download_totals(text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_addon_release_download_totals(text[]) TO service_role;

-- -----------------------------------------------------------------------------
-- 1) Canonical member statistics: one approved account per normalized email.
-- Blank emails are kept distinct by member ID, not collapsed into one account.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_member_stats()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH approved AS (
    SELECT
      id,
      gamertag,
      email,
      created_at,
      CASE
        WHEN NULLIF(lower(btrim(coalesce(email, ''))), '') IS NULL
          THEN 'member-id:' || id::text
        ELSE lower(btrim(email))
      END AS identity_key,
      NULLIF(lower(btrim(coalesce(email, ''))), '') AS normalized_email
    FROM public.members
    WHERE status = 'APPROVED'
  ),
  ranked AS (
    SELECT
      *,
      row_number() OVER (
        PARTITION BY identity_key
        ORDER BY created_at DESC NULLS LAST, id DESC
      ) AS identity_rank
    FROM approved
  ),
  duplicate_groups AS (
    SELECT normalized_email, count(*) AS row_count
    FROM approved
    WHERE normalized_email IS NOT NULL
    GROUP BY normalized_email
    HAVING count(*) > 1
  ),
  canonical AS (
    SELECT id, gamertag, email, created_at
    FROM ranked
    WHERE identity_rank = 1
  )
  SELECT jsonb_build_object(
    'activeUsers', (SELECT count(*)::bigint FROM canonical),
    'duplicateEmailGroups', (SELECT count(*)::bigint FROM duplicate_groups),
    'members', coalesce((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', id,
          'gamertag', gamertag,
          'email', email,
          'created_at', created_at
        ) ORDER BY created_at DESC NULLS LAST, id DESC
      )
      FROM canonical
    ), '[]'::jsonb)
  );
$$;

REVOKE ALL ON FUNCTION public.get_member_stats() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_member_stats() TO service_role;

-- -----------------------------------------------------------------------------
-- 2) Atomic increment for release downloads; avoids lost increments when users
-- download the same release concurrently.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.record_release_download_and_member_history(
  p_release_id bigint,
  p_member_id bigint,
  p_history_key text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_downloads integer;
  v_history_count bigint;
  v_key text := btrim(coalesce(p_history_key, ''));
BEGIN
  IF p_release_id IS NULL OR p_release_id <= 0 OR p_member_id IS NULL OR p_member_id <= 0 THEN
    RAISE EXCEPTION 'Release ID and member ID are required.';
  END IF;
  IF v_key = '' OR length(v_key) > 200 THEN
    RAISE EXCEPTION 'Download history key is invalid.';
  END IF;

  UPDATE public.releases
  SET downloads = greatest(0, coalesce(downloads, 0)) + 1
  WHERE id = p_release_id
  RETURNING downloads INTO v_downloads;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Release not found for download tracking.';
  END IF;

  UPDATE public.members
  SET download_history = jsonb_set(
    CASE WHEN jsonb_typeof(download_history) = 'object' THEN download_history ELSE '{}'::jsonb END,
    ARRAY[v_key],
    to_jsonb(
      CASE
        WHEN coalesce(download_history->>v_key, '') ~ '^[0-9]+$'
          THEN (download_history->>v_key)::bigint + 1
        ELSE 1
      END
    ),
    true
  )
  WHERE id = p_member_id
  RETURNING (download_history->>v_key)::bigint INTO v_history_count;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Member not found while updating download history.';
  END IF;

  RETURN jsonb_build_object(
    'release_downloads', v_downloads,
    'member_download_count', v_history_count
  );
END;
$$;

REVOKE ALL ON FUNCTION public.record_release_download_and_member_history(bigint, bigint, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_release_download_and_member_history(bigint, bigint, text)
  TO service_role;

-- Atomically claim a FREE product and increment its catalog counter once.
-- The unique (member_id, addon_id) constraint makes concurrent duplicate claims safe.
CREATE OR REPLACE FUNCTION public.claim_free_addon_atomic(
  p_member_id bigint,
  p_addon_id text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_library_id bigint;
  v_addon_type text;
  v_is_active boolean;
BEGIN
  IF p_member_id IS NULL OR p_member_id <= 0 OR NULLIF(btrim(coalesce(p_addon_id, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Member ID and addon ID are required.';
  END IF;

  SELECT upper(coalesce(addon_type, '')), is_active
  INTO v_addon_type, v_is_active
  FROM public.addons
  WHERE id = p_addon_id
  FOR SHARE;

  IF NOT FOUND OR v_is_active IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Addon not found or inactive.';
  END IF;
  IF v_addon_type <> 'FREE' THEN
    RAISE EXCEPTION 'Only FREE addons can be claimed without checkout.';
  END IF;

  INSERT INTO public.member_library (member_id, addon_id, source, claimed_at)
  VALUES (p_member_id, p_addon_id, 'CLAIM', now())
  ON CONFLICT (member_id, addon_id) DO NOTHING
  RETURNING id INTO v_library_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'success', 'already_owned', true);
  END IF;

  UPDATE public.addons
  SET downloads_count = greatest(0, coalesce(downloads_count, 0)) + 1,
      updated_at = now()
  WHERE id = p_addon_id;

  RETURN jsonb_build_object('status', 'success', 'already_owned', false, 'library_id', v_library_id);
END;
$$;

REVOKE ALL ON FUNCTION public.claim_free_addon_atomic(bigint, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_free_addon_atomic(bigint, text) TO service_role;

-- -----------------------------------------------------------------------------
-- 3) Atomic order approval: exactly one approval increments each addon counter
-- and inserts/restores its Library entitlement. Repeated/concurrent approvals
-- become idempotent.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.approve_addon_order_with_entitlements(
  p_order_id text,
  p_member_id bigint,
  p_admin_note text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.addon_orders%ROWTYPE;
  v_item jsonb;
  v_addon_id text;
  v_seen_ids text[] := ARRAY[]::text[];
  v_items_granted integer := 0;
BEGIN
  IF NULLIF(btrim(coalesce(p_order_id, '')), '') IS NULL OR p_member_id IS NULL OR p_member_id <= 0 THEN
    RAISE EXCEPTION 'Order ID and member ID are required.';
  END IF;

  SELECT * INTO v_order
  FROM public.addon_orders
  WHERE id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found.';
  END IF;

  IF v_order.status = 'APPROVED' THEN
    RETURN jsonb_build_object(
      'status', 'APPROVED',
      'already_processed', true,
      'order_id', v_order.id,
      'member_id', v_order.member_id
    );
  END IF;

  IF v_order.status <> 'PENDING' THEN
    RAISE EXCEPTION 'Only PENDING orders can be approved. Current status: %.', v_order.status;
  END IF;

  IF v_order.member_id IS NOT NULL AND v_order.member_id <> p_member_id THEN
    RAISE EXCEPTION 'Order is already linked to a different member account.';
  END IF;

  IF jsonb_typeof(coalesce(v_order.items, '[]'::jsonb)) IS DISTINCT FROM 'array'
     OR jsonb_array_length(coalesce(v_order.items, '[]'::jsonb)) = 0 THEN
    RAISE EXCEPTION 'Order has no valid addon items.';
  END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(v_order.items)
  LOOP
    v_addon_id := btrim(coalesce(v_item->>'addon_id', ''));
    IF v_addon_id = '' THEN
      RAISE EXCEPTION 'Order contains an empty addon ID.';
    END IF;
    IF v_addon_id = ANY(v_seen_ids) THEN
      RAISE EXCEPTION 'Order contains duplicate addon ID: %.', v_addon_id;
    END IF;
    v_seen_ids := array_append(v_seen_ids, v_addon_id);

    PERFORM 1 FROM public.addons WHERE id = v_addon_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Addon % no longer exists; approval was cancelled.', v_addon_id;
    END IF;

    INSERT INTO public.member_library (
      member_id, addon_id, source, order_id, claimed_at,
      revoked_at, revoked_by, revoke_reason
    ) VALUES (
      p_member_id, v_addon_id, 'PURCHASE', v_order.id, now(),
      NULL, NULL, NULL
    )
    ON CONFLICT (member_id, addon_id) DO UPDATE SET
      source = 'PURCHASE',
      order_id = EXCLUDED.order_id,
      claimed_at = now(),
      revoked_at = NULL,
      revoked_by = NULL,
      revoke_reason = NULL;

    UPDATE public.addons
    SET downloads_count = greatest(0, coalesce(downloads_count, 0)) + 1,
        updated_at = now()
    WHERE id = v_addon_id;

    v_items_granted := v_items_granted + 1;
  END LOOP;

  UPDATE public.addon_orders
  SET status = 'APPROVED',
      member_id = p_member_id,
      admin_note = coalesce(p_admin_note, ''),
      reviewed_at = now()
  WHERE id = v_order.id;

  RETURN jsonb_build_object(
    'status', 'APPROVED',
    'already_processed', false,
    'order_id', v_order.id,
    'member_id', p_member_id,
    'items_granted', v_items_granted
  );
END;
$$;

REVOKE ALL ON FUNCTION public.approve_addon_order_with_entitlements(text, bigint, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.approve_addon_order_with_entitlements(text, bigint, text)
  TO service_role;

-- -----------------------------------------------------------------------------
-- 4) Database-level duplicate prevention for new writes. Existing duplicates
-- are intentionally not deleted; inspect them with get_data_integrity_report().
-- Advisory locks serialize concurrent attempts for the same normalized key.
-- -----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_members_email_normalized_integrity
  ON public.members (lower(btrim(email)));
CREATE INDEX IF NOT EXISTS idx_members_gamertag_normalized_integrity
  ON public.members (lower(regexp_replace(btrim(gamertag), '[[:space:]]+', ' ', 'g')));
CREATE INDEX IF NOT EXISTS idx_addons_title_en_normalized_integrity
  ON public.addons (lower(regexp_replace(btrim(coalesce(nullif(btrim(title_en), ''), title)), '[[:space:]]+', ' ', 'g')));
CREATE INDEX IF NOT EXISTS idx_addons_title_id_normalized_integrity
  ON public.addons (lower(regexp_replace(btrim(coalesce(nullif(btrim(title_id), ''), title)), '[[:space:]]+', ' ', 'g')));
CREATE INDEX IF NOT EXISTS idx_releases_addon_version_normalized_integrity
  ON public.releases (addon_id, lower(regexp_replace(btrim(version_name), '[[:space:]]+', ' ', 'g')));

CREATE OR REPLACE FUNCTION public.guard_unique_member_email()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_email text := lower(btrim(coalesce(NEW.email, '')));
BEGIN
  IF v_email = '' THEN RETURN NEW; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('hera-member-email:' || v_email, 0));

  IF EXISTS (
    SELECT 1 FROM public.members m
    WHERE lower(btrim(coalesce(m.email, ''))) = v_email
      AND m.id IS DISTINCT FROM NEW.id
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = '23505',
      MESSAGE = 'Duplicate member email: an account with this email already exists.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_unique_member_email ON public.members;
CREATE TRIGGER trg_guard_unique_member_email
BEFORE INSERT OR UPDATE OF email ON public.members
FOR EACH ROW EXECUTE FUNCTION public.guard_unique_member_email();

CREATE OR REPLACE FUNCTION public.guard_unique_member_gamertag()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_gamertag text := lower(regexp_replace(btrim(coalesce(NEW.gamertag, '')), '[[:space:]]+', ' ', 'g'));
  v_check boolean := true;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    v_check := v_gamertag IS DISTINCT FROM lower(regexp_replace(btrim(coalesce(OLD.gamertag, '')), '[[:space:]]+', ' ', 'g'));
  END IF;
  IF NOT v_check OR v_gamertag = '' THEN RETURN NEW; END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('hera-member-gamertag:' || v_gamertag, 0));
  IF EXISTS (
    SELECT 1 FROM public.members m
    WHERE m.id IS DISTINCT FROM NEW.id
      AND lower(regexp_replace(btrim(coalesce(m.gamertag, '')), '[[:space:]]+', ' ', 'g')) = v_gamertag
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = '23505',
      MESSAGE = 'Duplicate gamertag: this player name is already registered.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_unique_member_gamertag ON public.members;
CREATE TRIGGER trg_guard_unique_member_gamertag
BEFORE INSERT OR UPDATE OF gamertag ON public.members
FOR EACH ROW EXECUTE FUNCTION public.guard_unique_member_gamertag();

CREATE OR REPLACE FUNCTION public.guard_unique_addon_titles()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_title_en text := lower(regexp_replace(btrim(coalesce(nullif(btrim(NEW.title_en), ''), NEW.title, '')), '[[:space:]]+', ' ', 'g'));
  v_title_id text := lower(regexp_replace(btrim(coalesce(nullif(btrim(NEW.title_id), ''), NEW.title, '')), '[[:space:]]+', ' ', 'g'));
  v_check_en boolean := true;
  v_check_id boolean := true;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    v_check_en := lower(regexp_replace(btrim(coalesce(nullif(btrim(NEW.title_en), ''), NEW.title, '')), '[[:space:]]+', ' ', 'g'))
      IS DISTINCT FROM lower(regexp_replace(btrim(coalesce(nullif(btrim(OLD.title_en), ''), OLD.title, '')), '[[:space:]]+', ' ', 'g'));
    v_check_id := lower(regexp_replace(btrim(coalesce(nullif(btrim(NEW.title_id), ''), NEW.title, '')), '[[:space:]]+', ' ', 'g'))
      IS DISTINCT FROM lower(regexp_replace(btrim(coalesce(nullif(btrim(OLD.title_id), ''), OLD.title, '')), '[[:space:]]+', ' ', 'g'));
  END IF;

  IF v_check_en AND v_title_en <> '' THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('hera-addon-title-en:' || v_title_en, 0));
    IF EXISTS (
      SELECT 1 FROM public.addons a
      WHERE a.id IS DISTINCT FROM NEW.id
        AND lower(regexp_replace(btrim(coalesce(nullif(btrim(a.title_en), ''), a.title, '')), '[[:space:]]+', ' ', 'g')) = v_title_en
    ) THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'Duplicate addon English title. Each catalog product must have a unique English name.';
    END IF;
  END IF;

  IF v_check_id AND v_title_id <> '' THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('hera-addon-title-id:' || v_title_id, 0));
    IF EXISTS (
      SELECT 1 FROM public.addons a
      WHERE a.id IS DISTINCT FROM NEW.id
        AND lower(regexp_replace(btrim(coalesce(nullif(btrim(a.title_id), ''), a.title, '')), '[[:space:]]+', ' ', 'g')) = v_title_id
    ) THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'Duplicate addon Indonesian title. Each catalog product must have a unique Indonesian name.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_unique_addon_titles ON public.addons;
CREATE TRIGGER trg_guard_unique_addon_titles
BEFORE INSERT OR UPDATE OF title, title_en, title_id ON public.addons
FOR EACH ROW EXECUTE FUNCTION public.guard_unique_addon_titles();

CREATE OR REPLACE FUNCTION public.guard_unique_release_version()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_addon_id text := btrim(coalesce(NEW.addon_id, ''));
  v_version text := lower(regexp_replace(btrim(coalesce(NEW.version_name, '')), '[[:space:]]+', ' ', 'g'));
  v_check boolean := true;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    v_check := v_addon_id IS DISTINCT FROM btrim(coalesce(OLD.addon_id, ''))
      OR v_version IS DISTINCT FROM lower(regexp_replace(btrim(coalesce(OLD.version_name, '')), '[[:space:]]+', ' ', 'g'));
  END IF;
  IF NOT v_check OR v_addon_id = '' OR v_version = '' THEN RETURN NEW; END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('hera-release-version:' || v_addon_id || ':' || v_version, 0));
  IF EXISTS (
    SELECT 1 FROM public.releases r
    WHERE r.id IS DISTINCT FROM NEW.id
      AND r.addon_id = v_addon_id
      AND lower(regexp_replace(btrim(coalesce(r.version_name, '')), '[[:space:]]+', ' ', 'g')) = v_version
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'Duplicate release version for this addon. Use a unique version name.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_unique_release_version ON public.releases;
CREATE TRIGGER trg_guard_unique_release_version
BEFORE INSERT OR UPDATE OF addon_id, version_name ON public.releases
FOR EACH ROW EXECUTE FUNCTION public.guard_unique_release_version();

-- -----------------------------------------------------------------------------
-- 5) Admin-only report listing existing duplicates. No records are deleted.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_data_integrity_report()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'members', jsonb_build_object(
      'duplicate_email_groups', coalesce((
        SELECT jsonb_agg(jsonb_build_object(
          'email', d.normalized_email,
          'count', d.row_count,
          'records', d.records
        ) ORDER BY d.normalized_email)
        FROM (
          SELECT lower(btrim(email)) AS normalized_email,
                 count(*)::integer AS row_count,
                 jsonb_agg(jsonb_build_object(
                   'id', id, 'gamertag', gamertag, 'status', status, 'created_at', created_at
                 ) ORDER BY created_at DESC NULLS LAST, id DESC) AS records
          FROM public.members
          WHERE NULLIF(btrim(coalesce(email, '')), '') IS NOT NULL
          GROUP BY lower(btrim(email))
          HAVING count(*) > 1
        ) d
      ), '[]'::jsonb),
      'duplicate_gamertag_groups', coalesce((
        SELECT jsonb_agg(jsonb_build_object(
          'gamertag', d.normalized_gamertag,
          'count', d.row_count,
          'records', d.records
        ) ORDER BY d.normalized_gamertag)
        FROM (
          SELECT lower(regexp_replace(btrim(gamertag), '[[:space:]]+', ' ', 'g')) AS normalized_gamertag,
                 count(*)::integer AS row_count,
                 jsonb_agg(jsonb_build_object(
                   'id', id, 'gamertag', gamertag, 'email', email, 'status', status, 'created_at', created_at
                 ) ORDER BY created_at DESC NULLS LAST, id DESC) AS records
          FROM public.members
          WHERE NULLIF(btrim(coalesce(gamertag, '')), '') IS NOT NULL
          GROUP BY lower(regexp_replace(btrim(gamertag), '[[:space:]]+', ' ', 'g'))
          HAVING count(*) > 1
        ) d
      ), '[]'::jsonb)
    ),
    'addons', jsonb_build_object(
      'duplicate_english_titles', coalesce((
        SELECT jsonb_agg(jsonb_build_object(
          'title', d.normalized_title, 'count', d.row_count, 'records', d.records
        ) ORDER BY d.normalized_title)
        FROM (
          SELECT lower(regexp_replace(btrim(coalesce(nullif(btrim(title_en), ''), title, '')), '[[:space:]]+', ' ', 'g')) AS normalized_title,
                 count(*)::integer AS row_count,
                 jsonb_agg(jsonb_build_object('id', id, 'title_en', title_en, 'title_id', title_id, 'slug', slug) ORDER BY created_at, id) AS records
          FROM public.addons
          WHERE btrim(coalesce(nullif(btrim(title_en), ''), title, '')) <> ''
          GROUP BY lower(regexp_replace(btrim(coalesce(nullif(btrim(title_en), ''), title, '')), '[[:space:]]+', ' ', 'g'))
          HAVING count(*) > 1
        ) d
      ), '[]'::jsonb),
      'duplicate_indonesian_titles', coalesce((
        SELECT jsonb_agg(jsonb_build_object(
          'title', d.normalized_title, 'count', d.row_count, 'records', d.records
        ) ORDER BY d.normalized_title)
        FROM (
          SELECT lower(regexp_replace(btrim(coalesce(nullif(btrim(title_id), ''), title, '')), '[[:space:]]+', ' ', 'g')) AS normalized_title,
                 count(*)::integer AS row_count,
                 jsonb_agg(jsonb_build_object('id', id, 'title_en', title_en, 'title_id', title_id, 'slug', slug) ORDER BY created_at, id) AS records
          FROM public.addons
          WHERE btrim(coalesce(nullif(btrim(title_id), ''), title, '')) <> ''
          GROUP BY lower(regexp_replace(btrim(coalesce(nullif(btrim(title_id), ''), title, '')), '[[:space:]]+', ' ', 'g'))
          HAVING count(*) > 1
        ) d
      ), '[]'::jsonb)
    ),
    'releases', jsonb_build_object(
      'duplicate_versions', coalesce((
        SELECT jsonb_agg(jsonb_build_object(
          'addon_id', d.addon_id, 'version', d.normalized_version,
          'count', d.row_count, 'records', d.records
        ) ORDER BY d.addon_id, d.normalized_version)
        FROM (
          SELECT addon_id,
                 lower(regexp_replace(btrim(version_name), '[[:space:]]+', ' ', 'g')) AS normalized_version,
                 count(*)::integer AS row_count,
                 jsonb_agg(jsonb_build_object('id', id, 'version_name', version_name, 'release_date', release_date, 'downloads', downloads) ORDER BY sort_order DESC, id DESC) AS records
          FROM public.releases
          WHERE btrim(coalesce(version_name, '')) <> ''
          GROUP BY addon_id, lower(regexp_replace(btrim(version_name), '[[:space:]]+', ' ', 'g'))
          HAVING count(*) > 1
        ) d
      ), '[]'::jsonb)
    )
  );
$$;

REVOKE ALL ON FUNCTION public.get_data_integrity_report() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_data_integrity_report() TO service_role;

-- Diagnostic result for SQL Editor after migration. Review these rows manually;
-- do not auto-delete because products, orders, Library, and releases may reference IDs.
SELECT lower(btrim(email)) AS normalized_email, count(*) AS duplicate_rows,
       array_agg(id ORDER BY created_at, id) AS member_ids,
       array_agg(gamertag ORDER BY created_at, id) AS gamertags
FROM public.members
WHERE NULLIF(btrim(coalesce(email, '')), '') IS NOT NULL
GROUP BY lower(btrim(email))
HAVING count(*) > 1
ORDER BY duplicate_rows DESC, normalized_email;

SELECT lower(regexp_replace(btrim(coalesce(nullif(btrim(title_en), ''), title, '')), '[[:space:]]+', ' ', 'g')) AS normalized_title,
       count(*) AS duplicate_rows,
       array_agg(id ORDER BY created_at, id) AS addon_ids,
       array_agg(title_id ORDER BY created_at, id) AS Indonesian_titles
FROM public.addons
WHERE btrim(coalesce(nullif(btrim(title_en), ''), title, '')) <> ''
GROUP BY lower(regexp_replace(btrim(coalesce(nullif(btrim(title_en), ''), title, '')), '[[:space:]]+', ' ', 'g'))
HAVING count(*) > 1
ORDER BY duplicate_rows DESC, normalized_title;

SELECT addon_id, lower(regexp_replace(btrim(version_name), '[[:space:]]+', ' ', 'g')) AS normalized_version,
       count(*) AS duplicate_rows, array_agg(id ORDER BY sort_order, id) AS release_ids
FROM public.releases
WHERE btrim(coalesce(version_name, '')) <> ''
GROUP BY addon_id, lower(regexp_replace(btrim(version_name), '[[:space:]]+', ' ', 'g'))
HAVING count(*) > 1
ORDER BY duplicate_rows DESC, addon_id, normalized_version;
