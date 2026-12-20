-- =============================================================================
-- Heraclaus Digital (heradigital.my.id) — Supabase PostgreSQL Schema
-- Jalankan sekali di Supabase Dashboard -> SQL Editor (atau via supabase db push)
-- =============================================================================

-- 1. Members (pengganti Google Sheets: Sheet1)
create table if not exists public.members (
    id              bigserial primary key,
    created_at      timestamptz not null default now(),
    gamertag        text not null,
    email           text not null,
    receipt_path    text default '',           -- path di Supabase Storage bucket 'receipts' atau URL legacy Drive
    status          text not null default 'PENDING' check (status in ('PENDING', 'APPROVED', 'REJECTED', 'SUSPENDED')),
    portal_key      text not null,             -- mendukung hash SHA-256 ('sha256:salt:hash') atau plaintext legacy
    discord         text default '-',
    full_name       text default '',
    display_name    text default '',
    country         text default '',
    bio             text default '',
    profile_photo_path text default '',
    addon_license   text default '',           -- lisensi HERA2.* (RSA-SHA256)
    last_pw_change  timestamptz,
    last_active     timestamptz,
    download_history jsonb not null default '{}'::jsonb
);

create index if not exists idx_members_email_lower on public.members (lower(email));
create index if not exists idx_members_status on public.members (status);

alter table public.members add column if not exists full_name text default '';
alter table public.members add column if not exists display_name text default '';
alter table public.members add column if not exists country text default '';
alter table public.members add column if not exists bio text default '';
alter table public.members add column if not exists profile_photo_path text default '';
update public.members set display_name = gamertag where coalesce(btrim(display_name), '') = '';

-- 2. Member Google Account Links (pengganti HERA_GOOGLE_LINKS)
create table if not exists public.member_google_links (
    id              bigserial primary key,
    heraclaus_email text not null unique,
    google_sub      text not null unique,
    google_email    text not null,
    linked_at       timestamptz not null default now()
);

create index if not exists idx_google_links_email_lower on public.member_google_links (lower(heraclaus_email));

-- 3. Login credentials (database-backed; no automatic login timeout)
create table if not exists public.app_sessions (
    token_hash      text primary key,
    session_type    text not null check (session_type in ('member', 'admin')),
    member_id       bigint references public.members(id) on delete cascade,
    member_email    text,
    fingerprint     text,                      -- hash password member atau admin epoch
    expires_at      timestamptz,
    created_at      timestamptz not null default now()
);

create index if not exists idx_sessions_expires_at on public.app_sessions (expires_at);

-- 4. Legacy Addon Keys Archive
create table if not exists public.legacy_addon_keys (
    id              bigserial primary key,
    gamertag        text not null,
    old_key         text not null,
    archived_at     timestamptz not null default now()
);

-- 5. Releases / Changelog (pengganti Sheet 'Releases' & Properties)
create table if not exists public.releases (
    id              bigint primary key,
    version_name    text not null,
    mc_version      text default '',
    release_date    text default '',
    download_link   text default '',
    special         text default '',
    added           text default '',
    fixed           text default '',
    removed         text default '',
    maintenance     text default '',
    thumbnail_url   text default '',
    downloads       integer not null default 0,
    sort_order      timestamptz not null default now()
);

alter table public.releases add column if not exists thumbnail_url text default '';

create index if not exists idx_releases_sort_order on public.releases (sort_order desc, id desc);

-- 6. Global Chat (pengganti GLOBAL_CHAT property)
create table if not exists public.global_chat (
    id              text primary key,
    sender_email    text not null,
    sender_gamertag text not null,
    role            text not null check (role in ('user', 'admin')),
    message_text    text not null,
    created_at      timestamptz not null default now()
);

create index if not exists idx_global_chat_created_at on public.global_chat (created_at asc);

-- 7. Member Servers (pengganti MEMBER_SERVERS property)
create table if not exists public.member_servers (
    id              text primary key,
    owner_email     text not null,
    owner_gamertag  text not null,
    name            text not null,
    description     text default '',
    ip              text default '',
    port            text default '',
    is_port_public  boolean not null default true,
    link_type       text default '',
    link            text default '',
    status_code     text not null default 'PENDING' check (status_code in ('PENDING','ONLINE','OFFLINE','ERROR')),
    status_players_online integer,
    status_players_max integer,
    status_version  text default '',
    status_motd     text default '',
    status_checked_at timestamptz,
    status_error    text default '',
    created_at      timestamptz not null default now()
);

create index if not exists idx_member_servers_created_at on public.member_servers (created_at desc);

alter table public.member_servers
    add column if not exists status_code text not null default 'PENDING',
    add column if not exists status_players_online integer,
    add column if not exists status_players_max integer,
    add column if not exists status_version text default '',
    add column if not exists status_motd text default '',
    add column if not exists status_checked_at timestamptz,
    add column if not exists status_error text default '';
create index if not exists idx_member_servers_status_checked_at on public.member_servers (status_checked_at desc);

-- 8. Portfolio Items (pengganti PORTFOLIO_DATA property)
create table if not exists public.portfolio_items (
    id              text primary key,
    category        text default '',
    image           text default '',
    link            text default '',
    title_en        text default '',
    title_id        text default '',
    desc_en         text default '',
    desc_id         text default '',
    tags            jsonb not null default '[]'::jsonb,
    created_at      timestamptz not null default now()
);

create index if not exists idx_portfolio_created_at on public.portfolio_items (created_at desc);

-- 9. Docs Items (pengganti DOCS_DATA property)
create table if not exists public.docs_items (
    id              text primary key,
    cat_en          text default '',
    cat_id          text default '',
    cat_order       integer not null default 1,
    title_en        text default '',
    title_id        text default '',
    content_en      text default '',
    content_id      text default '',
    item_order      integer not null default 1
);

create index if not exists idx_docs_order on public.docs_items (cat_order asc, item_order asc);

-- 10. Newsletter Subscribers (pengganti SUBSCRIBERS property)
create table if not exists public.subscribers (
    id              bigserial primary key,
    email           text not null unique,
    subscribed_at   timestamptz not null default now()
);

-- 11. App Settings (pengganti FREE_VERSION, OWNER_GOOGLE_SUB, ADMIN_SESSION_EPOCH)
create table if not exists public.app_settings (
    key             text primary key,
    value           jsonb not null default '{}'::jsonb,
    updated_at      timestamptz not null default now()
);

insert into public.app_settings (key, value)
values
    ('admin_session_epoch', '"bootstrap"'::jsonb)
on conflict (key) do nothing;

-- =============================================================================
-- Row Level Security (RLS)
-- Semua akses data dilakukan melalui Edge Function dengan SERVICE_ROLE_KEY
-- sehingga klien tidak bisa membaca/menulis tabel sensitif secara langsung.
-- =============================================================================
alter table public.members enable row level security;
alter table public.member_google_links enable row level security;
alter table public.app_sessions enable row level security;
alter table public.legacy_addon_keys enable row level security;
alter table public.releases enable row level security;
alter table public.global_chat enable row level security;
alter table public.member_servers enable row level security;
alter table public.portfolio_items enable row level security;
alter table public.docs_items enable row level security;
alter table public.subscribers enable row level security;
alter table public.app_settings enable row level security;



-- =============================================================================
-- Public-read image buckets. Uploads are performed only by the Supabase Edge Function.
-- =============================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('member-avatars', 'member-avatars', true, 2097152, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update set public = true, file_size_limit = 2097152, allowed_mime_types = excluded.allowed_mime_types;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('addon-thumbnails', 'addon-thumbnails', true, 2097152, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update set public = true, file_size_limit = 2097152, allowed_mime_types = excluded.allowed_mime_types;

-- =============================================================================
-- Storage Bucket Privat untuk Bukti Pembayaran (pengganti Google Drive)
-- =============================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
    'receipts',
    'receipts',
    false,
    3145728, -- 3 MB
    array['image/png', 'image/jpeg', 'image/webp']
)
on conflict (id) do nothing;

-- =============================================================================
-- Studio Addon Upgrade — Members Tier, Katalog Addon, Library, Orders & Stats
-- Jalankan bagian ini di Supabase Dashboard -> SQL Editor untuk upgrade DB lama.
-- =============================================================================

-- 12. Tier Akun pada Members (lama = 'SUITE', pendaftaran gratis baru = 'FREE')
alter table public.members
    add column if not exists account_tier text not null default 'FREE';

do $$
begin
    if not exists (
        select 1 from pg_constraint where conname = 'members_account_tier_check'
    ) then
        alter table public.members
            add constraint members_account_tier_check check (account_tier in ('FREE', 'SUITE'));
    end if;
end $$;

-- 13. Katalog Addon (Mendukung Banner Carousel, Gratis & Premium)
create table if not exists public.addons (
    id               text primary key,
    slug             text not null unique,
    title            text not null,
    title_en         text default '',
    title_id         text default '',
    subtitle         text default '',
    subtitle_en      text default '',
    subtitle_id      text default '',
    description      text default '',
    description_en   text default '',
    description_id   text default '',
    category         text not null default 'Addon',
    addon_type       text not null default 'FREE' check (addon_type in ('FREE', 'PAID')),
    price_idr        integer not null default 0,
    price_usd        numeric(10,2) not null default 0,
    version          text default 'v1.0',
    mc_version       text default '1.21+',
    image_url        text default '',
    banner_url       text default '',
    download_url     text default '',
    tags             jsonb not null default '[]'::jsonb,
    is_featured      boolean not null default false,
    is_suite_legacy  boolean not null default false,
    is_active        boolean not null default true,
    downloads_count  integer not null default 0,
    sort_order       integer not null default 0,
    created_at       timestamptz not null default now(),
    updated_at       timestamptz not null default now()
);

create index if not exists idx_addons_active_sort on public.addons (is_active, sort_order asc, created_at desc);

-- 13a. Bilingual product metadata and Bedrock-focused categories (upgrade-safe)
alter table public.addons add column if not exists title_en text default '';
alter table public.addons add column if not exists title_id text default '';
alter table public.addons add column if not exists subtitle_en text default '';
alter table public.addons add column if not exists subtitle_id text default '';
alter table public.addons add column if not exists description_en text default '';
alter table public.addons add column if not exists description_id text default '';

-- 13b. Universal release ownership and optional platform-specific download links
alter table public.releases add column if not exists addon_id text default 'heraclaus-suite';
alter table public.releases add column if not exists download_realms_url text default '';
alter table public.releases add column if not exists download_bds_url text default '';
update public.releases set addon_id = 'heraclaus-suite' where addon_id is null or btrim(addon_id) = '';
alter table public.releases alter column addon_id set default 'heraclaus-suite';
alter table public.releases alter column addon_id set not null;
create index if not exists idx_releases_addon_sort on public.releases (addon_id, sort_order desc, id desc);


-- 14. Library Member (Unique member_id + addon_id agar tidak bisa klaim/beli 2x)
create table if not exists public.member_library (
    id               bigserial primary key,
    member_id        bigint not null references public.members(id) on delete cascade,
    addon_id         text not null references public.addons(id) on delete cascade,
    source           text not null default 'CLAIM' check (source in ('CLAIM', 'PURCHASE', 'LEGACY_SUITE', 'ADMIN_GRANT')),
    order_id         text,
    claimed_at       timestamptz not null default now(),
    revoked_at       timestamptz,
    revoked_by       text,
    revoke_reason    text,
    unique (member_id, addon_id)
);

create index if not exists idx_member_library_member on public.member_library (member_id);
create index if not exists idx_member_library_active_member
    on public.member_library (member_id, claimed_at desc)
    where revoked_at is null;

create table if not exists public.member_library_access_events (
    id          bigserial primary key,
    member_id   bigint not null,
    addon_id    text not null,
    order_id    text not null,
    action      text not null check (action in ('REVOKED', 'RESTORED', 'SANDBOX_CLEARED')),
    reason      text not null,
    actor       text not null default 'admin',
    created_at  timestamptz not null default now()
);
create index if not exists idx_member_library_access_events_member_addon
    on public.member_library_access_events (member_id, addon_id, created_at desc);
create index if not exists idx_member_library_access_events_order
    on public.member_library_access_events (order_id, created_at desc);

-- 15. Order Multi-Addon (Siap di-integrasikan ke Payment Gateway nantinya)
create table if not exists public.addon_orders (
    id               text primary key,
    member_id        bigint references public.members(id) on delete set null,
    buyer_email      text not null,
    buyer_gamertag   text not null,
    buyer_discord    text default '-',
    buyer_meta       jsonb not null default '{}'::jsonb,
    items            jsonb not null default '[]'::jsonb,   -- [{addon_id, title, price_idr, price_usd, is_suite_legacy}]
    total_idr        integer not null default 0,
    total_usd        numeric(10,2) not null default 0,
    currency         text not null default 'IDR',
    payment_method   text default 'QRIS',
    payment_provider text not null default 'manual',         -- 'manual' | 'midtrans' | 'xendit' | dst.
    external_ref     text default '',
    receipt_path     text default '',
    status           text not null default 'PENDING' check (status in ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED')),
    admin_note       text default '',
    created_at       timestamptz not null default now(),
    reviewed_at      timestamptz
);

create index if not exists idx_addon_orders_status on public.addon_orders (status, created_at desc);
create index if not exists idx_addon_orders_email on public.addon_orders (lower(buyer_email));

CREATE OR REPLACE FUNCTION public.set_member_addon_access(
  p_member_id bigint, p_addon_id text, p_order_id text,
  p_action text, p_reason text, p_actor text DEFAULT 'admin'
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_action text := upper(btrim(coalesce(p_action, '')));
  v_reason text := btrim(coalesce(p_reason, ''));
  v_actor text := coalesce(nullif(btrim(p_actor), ''), 'admin');
  v_library public.member_library%ROWTYPE;
  v_event_action text;
BEGIN
  IF p_member_id IS NULL OR p_member_id <= 0 THEN RAISE EXCEPTION 'Invalid member id.'; END IF;
  IF btrim(coalesce(p_addon_id, '')) = '' OR btrim(coalesce(p_order_id, '')) = '' THEN RAISE EXCEPTION 'Addon id and order id are required.'; END IF;
  IF length(v_reason) < 5 OR length(v_reason) > 500 THEN RAISE EXCEPTION 'Reason must contain 5 to 500 characters.'; END IF;
  IF v_action NOT IN ('REVOKE', 'RESTORE') THEN RAISE EXCEPTION 'Unsupported access action.'; END IF;
  IF v_action = 'REVOKE' THEN
    UPDATE public.member_library SET revoked_at = now(), revoked_by = v_actor, revoke_reason = v_reason
    WHERE member_id = p_member_id AND addon_id = p_addon_id AND order_id = p_order_id
      AND source = 'PURCHASE' AND revoked_at IS NULL
    RETURNING * INTO v_library;
    IF NOT FOUND THEN RAISE EXCEPTION 'Active purchased entitlement for this order was not found.'; END IF;
    v_event_action := 'REVOKED';
  ELSE
    UPDATE public.member_library SET revoked_at = NULL, revoked_by = NULL, revoke_reason = NULL
    WHERE member_id = p_member_id AND addon_id = p_addon_id AND order_id = p_order_id
      AND source = 'PURCHASE' AND revoked_at IS NOT NULL
    RETURNING * INTO v_library;
    IF NOT FOUND THEN RAISE EXCEPTION 'Revoked purchased entitlement for this order was not found.'; END IF;
    v_event_action := 'RESTORED';
  END IF;
  INSERT INTO public.member_library_access_events (member_id, addon_id, order_id, action, reason, actor)
  VALUES (p_member_id, p_addon_id, p_order_id, v_event_action, v_reason, v_actor);
  RETURN jsonb_build_object('member_id', p_member_id, 'addon_id', p_addon_id, 'order_id', p_order_id, 'action', v_event_action, 'changed_at', now());
END;
$$;
REVOKE ALL ON FUNCTION public.set_member_addon_access(bigint, text, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_member_addon_access(bigint, text, text, text, text, text) TO service_role;

-- 16. Statistik Kunjungan & Asal Negara (tanpa pihak ketiga)
create table if not exists public.visitor_logs (
    id               bigserial primary key,
    visit_date       date not null default current_date,
    visitor_hash     text not null,
    country_code     text not null default 'ZZ',
    page_path        text not null default '/',
    created_at       timestamptz not null default now(),
    unique (visit_date, visitor_hash, page_path)
);

create index if not exists idx_visitor_logs_country on public.visitor_logs (country_code);
create index if not exists idx_visitor_logs_date on public.visitor_logs (visit_date desc);

create or replace function public.get_visitor_stats()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'totalVisits', (select count(*) from public.visitor_logs),
    'uniqueVisitors', (select count(distinct visitor_hash) from public.visitor_logs),
    'todayVisits', (select count(*) from public.visitor_logs where visit_date = current_date),
    'countries', coalesce((
      select jsonb_agg(jsonb_build_object('code', country_code, 'count', visit_count) order by visit_count desc)
      from (
        select upper(coalesce(nullif(btrim(country_code), ''), 'ZZ')) as country_code, count(*)::bigint as visit_count
        from public.visitor_logs group by upper(coalesce(nullif(btrim(country_code), ''), 'ZZ'))
      ) country_totals
    ), '[]'::jsonb),
    'countryCoverage', 'all-records'
  );
$$;
revoke all on function public.get_visitor_stats() from public, anon, authenticated;
grant execute on function public.get_visitor_stats() to service_role;

-- RLS untuk tabel baru
alter table public.addons enable row level security;
alter table public.member_library enable row level security;
alter table public.member_library_access_events enable row level security;
alter table public.addon_orders enable row level security;
alter table public.visitor_logs enable row level security;

-- Catalog records are managed from the admin dashboard. No demo products are seeded.

-- =============================================================================
-- Diskon Addon & Kode Voucher Promosi
-- =============================================================================
alter table public.addons
    add column if not exists discount_price_idr integer not null default 0,
    add column if not exists discount_price_usd numeric(10,2) not null default 0;

alter table public.addon_orders
    add column if not exists voucher_code text default '',
    add column if not exists discount_amount_idr integer not null default 0,
    add column if not exists discount_amount_usd numeric(12,2) not null default 0;

create table if not exists public.vouchers (
    code              text primary key,
    description       text default '',
    description_en    text default '',
    description_id    text default '',
    discount_type     text not null default 'PERCENT' check (discount_type in ('PERCENT', 'FIXED')),
    discount_value    numeric(12,2) not null default 10, -- legacy compatibility
    currency          text not null default 'IDR' check (currency in ('IDR', 'USD')), -- legacy compatibility
    discount_value_idr numeric(12,2) not null default 0,
    discount_value_usd numeric(12,2) not null default 0,
    min_purchase_value numeric(12,2) not null default 0, -- legacy compatibility
    min_purchase_idr  integer not null default 0,
    min_purchase_usd  numeric(12,2) not null default 0,
    max_uses          integer not null default 0,        -- 0 = unlimited
    used_count        integer not null default 0,
    expires_at        timestamptz,
    scope_type        text not null default 'ALL' check (scope_type in ('ALL','SPECIFIC')),
    addon_ids         jsonb not null default '[]'::jsonb,
    is_active         boolean not null default true,
    created_at        timestamptz not null default now()
);

alter table public.vouchers
    add column if not exists currency text not null default 'IDR',
    add column if not exists discount_value_idr numeric(12,2),
    add column if not exists discount_value_usd numeric(12,2),
    add column if not exists min_purchase_value numeric(12,2) not null default 0,
    add column if not exists min_purchase_usd numeric(12,2);
alter table public.vouchers alter column discount_value type numeric(12,2) using discount_value::numeric(12,2);

alter table public.vouchers
    add column if not exists scope_type text not null default 'ALL',
    add column if not exists addon_ids jsonb not null default '[]'::jsonb;
update public.vouchers set scope_type = 'ALL' where scope_type is null or scope_type not in ('ALL','SPECIFIC');
update public.vouchers set addon_ids = '[]'::jsonb where addon_ids is null or jsonb_typeof(addon_ids) <> 'array';
alter table public.vouchers alter column scope_type set not null;
alter table public.vouchers alter column addon_ids set not null;
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'vouchers_scope_type_check') THEN
        ALTER TABLE public.vouchers ADD CONSTRAINT vouchers_scope_type_check CHECK (scope_type IN ('ALL','SPECIFIC'));
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'vouchers_addon_ids_array_check') THEN
        ALTER TABLE public.vouchers ADD CONSTRAINT vouchers_addon_ids_array_check CHECK (jsonb_typeof(addon_ids) = 'array');
    END IF;
END $$;

alter table public.vouchers enable row level security;

-- No demo vouchers are seeded. Admins create real vouchers from the dashboard.

update public.vouchers
set description_en = coalesce(nullif(description_en, ''), description),
    description_id = coalesce(nullif(description_id, ''), description);


-- 18. Universal addon changelog migration + category normalization (safe to re-run)
update public.addons
set category = case lower(category)
    when 'suite' then 'Script'
    when 'utility' then 'Tool'
    when 'gameplay' then 'Addon'
    when 'visual' then 'Texture'
    when 'ui' then 'UI'
    else category
end
where lower(category) in ('suite', 'utility', 'gameplay', 'visual', 'ui');

update public.addons
set title_en = coalesce(nullif(btrim(title_en), ''), title),
    title_id = coalesce(nullif(btrim(title_id), ''), title),
    subtitle_en = coalesce(nullif(subtitle_en, ''), subtitle),
    subtitle_id = coalesce(nullif(subtitle_id, ''), subtitle),
    description_en = coalesce(nullif(description_en, ''), description),
    description_id = coalesce(nullif(description_id, ''), description);

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'releases_addon_id_fkey'
    ) THEN
        ALTER TABLE public.releases
            ADD CONSTRAINT releases_addon_id_fkey
            FOREIGN KEY (addon_id) REFERENCES public.addons(id) ON DELETE RESTRICT;
    END IF;
END $$;


ALTER TABLE public.vouchers ADD COLUMN IF NOT EXISTS description_en text default '';
ALTER TABLE public.vouchers ADD COLUMN IF NOT EXISTS description_id text default '';
ALTER TABLE public.addons ALTER COLUMN category SET DEFAULT 'Addon';


-- Atomic addon order persistence and voucher usage accounting.
ALTER TABLE public.addon_orders
    ADD COLUMN IF NOT EXISTS voucher_code text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS discount_amount_idr integer NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS discount_amount_usd numeric(12,2) NOT NULL DEFAULT 0;

CREATE OR REPLACE FUNCTION public.create_addon_order_with_voucher(p_order jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_code text := upper(btrim(coalesce(p_order->>'voucher_code', '')));
BEGIN
    IF jsonb_typeof(p_order) IS DISTINCT FROM 'object' THEN
        RAISE EXCEPTION 'Invalid order payload.';
    END IF;
    IF v_code <> '' THEN
        UPDATE public.vouchers
        SET used_count = used_count + 1
        WHERE code = v_code AND is_active = true
          AND (expires_at IS NULL OR expires_at > statement_timestamp())
          AND (max_uses <= 0 OR used_count < max_uses);
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Voucher is no longer valid or has reached its usage limit.';
        END IF;
    END IF;
    INSERT INTO public.addon_orders (
        id, member_id, buyer_email, buyer_gamertag, buyer_discord, buyer_meta, items,
        total_idr, total_usd, voucher_code, discount_amount_idr, discount_amount_usd,
        currency, payment_method, payment_provider, receipt_path, status
    ) VALUES (
        p_order->>'id', nullif(p_order->>'member_id', '')::bigint,
        coalesce(p_order->>'buyer_email', ''), coalesce(p_order->>'buyer_gamertag', ''),
        coalesce(p_order->>'buyer_discord', '-'), coalesce(p_order->'buyer_meta', '{}'::jsonb),
        coalesce(p_order->'items', '[]'::jsonb),
        coalesce(nullif(p_order->>'total_idr', '')::integer, 0),
        coalesce(nullif(p_order->>'total_usd', '')::numeric(10,2), 0), v_code,
        coalesce(nullif(p_order->>'discount_amount_idr', '')::integer, 0),
        coalesce(nullif(p_order->>'discount_amount_usd', '')::numeric(12,2), 0),
        CASE WHEN upper(coalesce(p_order->>'currency', 'IDR')) = 'USD' THEN 'USD' ELSE 'IDR' END,
        coalesce(p_order->>'payment_method', 'QRIS'), coalesce(p_order->>'payment_provider', 'manual'),
        coalesce(p_order->>'receipt_path', ''), coalesce(p_order->>'status', 'PENDING')
    );
END;
$$;
REVOKE ALL ON FUNCTION public.create_addon_order_with_voucher(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_addon_order_with_voucher(jsonb) TO service_role;
-- Heraclaus Studio: Fintar Sandbox checkout and signed webhook processing.
-- Safe to run repeatedly. Existing orders, vouchers, and entitlements are preserved.
-- Fintar payment requests currently use whole IDR amounts; USD checkout stays manual.

ALTER TABLE public.addon_orders
  ADD COLUMN IF NOT EXISTS fintar_payment_request_id text,
  ADD COLUMN IF NOT EXISTS fintar_checkout_url text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS fintar_status text NOT NULL DEFAULT 'not_started',
  ADD COLUMN IF NOT EXISTS fintar_livemode boolean,
  ADD COLUMN IF NOT EXISTS fintar_fee integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS fintar_net integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS fintar_expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS fintar_paid_at timestamptz,
  ADD COLUMN IF NOT EXISTS fintar_error text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS fintar_sandbox_cleared_at timestamptz,
  ADD COLUMN IF NOT EXISTS fintar_sandbox_cleared_by text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS fintar_sandbox_clear_reason text NOT NULL DEFAULT '';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'addon_orders_fintar_status_check'
      AND conrelid = 'public.addon_orders'::regclass
  ) THEN
    ALTER TABLE public.addon_orders
      ADD CONSTRAINT addon_orders_fintar_status_check
      CHECK (fintar_status IN ('not_started', 'pending', 'succeeded', 'expired', 'failed', 'create_failed', 'unknown'));
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_addon_orders_fintar_payment_request
  ON public.addon_orders (fintar_payment_request_id)
  WHERE fintar_payment_request_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_addon_orders_fintar_status
  ON public.addon_orders (payment_provider, fintar_status, created_at DESC);

CREATE TABLE IF NOT EXISTS public.fintar_webhook_events (
  event_id text PRIMARY KEY,
  event_type text NOT NULL,
  payment_request_id text NOT NULL DEFAULT '',
  external_id text NOT NULL DEFAULT '',
  livemode boolean NOT NULL DEFAULT false,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  received_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_fintar_webhook_events_external_id
  ON public.fintar_webhook_events (external_id, received_at DESC);

ALTER TABLE public.fintar_webhook_events ENABLE ROW LEVEL SECURITY;

-- Accepts only verified Sandbox event payloads from the Edge Function's service role.
-- Event idempotency and order state changes occur in one database transaction.
CREATE OR REPLACE FUNCTION public.process_fintar_webhook_event(p_event jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_event_id text := coalesce(p_event->>'id', '');
  v_event_type text := coalesce(p_event->>'type', '');
  v_livemode boolean := coalesce((p_event->>'livemode')::boolean, true);
  v_data jsonb := coalesce(p_event->'data', '{}'::jsonb);
  v_order_id text := coalesce(p_event->'data'->>'external_id', '');
  v_payment_id text := coalesce(p_event->'data'->>'payment_request_id', '');
  v_order public.addon_orders%ROWTYPE;
  v_inserted integer := 0;
  v_amount bigint;
  v_currency text;
BEGIN
  IF jsonb_typeof(p_event) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Invalid Fintar event payload.';
  END IF;
  IF v_event_id = '' OR v_order_id = '' OR v_payment_id = '' THEN
    RAISE EXCEPTION 'Fintar event is missing its id, external_id, or payment_request_id.';
  END IF;
  IF v_livemode IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'Live Fintar events are disabled for this Sandbox integration.';
  END IF;
  IF v_event_type NOT IN ('payment.paid', 'payment.expired', 'payment.failed') THEN
    RETURN jsonb_build_object('ignored', true, 'event_id', v_event_id);
  END IF;

  SELECT * INTO v_order
  FROM public.addon_orders
  WHERE id = v_order_id AND payment_provider = 'fintar'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No Fintar order matches external_id %.', v_order_id;
  END IF;
  IF v_order.currency <> 'IDR' THEN
    RAISE EXCEPTION 'Fintar order currency mismatch; this integration accepts IDR only.';
  END IF;
  IF v_order.fintar_payment_request_id IS NOT NULL
     AND v_order.fintar_payment_request_id <> v_payment_id THEN
    RAISE EXCEPTION 'Fintar payment request ID does not match the saved order.';
  END IF;

  IF v_event_type = 'payment.paid' THEN
    v_amount := nullif(v_data->>'amount', '')::bigint;
    v_currency := upper(coalesce(v_data->>'currency', ''));
    IF v_currency <> 'IDR' OR v_amount IS DISTINCT FROM v_order.total_idr::bigint THEN
      RAISE EXCEPTION 'Fintar payment amount/currency does not match the order.';
    END IF;
  END IF;

  INSERT INTO public.fintar_webhook_events (
    event_id, event_type, payment_request_id, external_id, livemode, payload
  ) VALUES (
    v_event_id, v_event_type, v_payment_id, v_order_id, false, p_event
  ) ON CONFLICT (event_id) DO NOTHING;
  GET DIAGNOSTICS v_inserted = ROW_COUNT;

  IF v_inserted = 0 THEN
    RETURN jsonb_build_object('duplicate', true, 'event_id', v_event_id, 'order_id', v_order_id);
  END IF;

  IF v_event_type = 'payment.paid' THEN
    UPDATE public.addon_orders
    SET fintar_payment_request_id = v_payment_id,
        fintar_status = 'succeeded',
        fintar_livemode = false,
        fintar_fee = greatest(0, coalesce(nullif(v_data->>'fee', '')::integer, 0)),
        fintar_net = greatest(0, coalesce(nullif(v_data->>'net', '')::integer, 0)),
        fintar_paid_at = coalesce(nullif(v_data->>'paid_at', '')::timestamptz, now()),
        fintar_error = ''
    WHERE id = v_order_id;
  ELSIF v_event_type = 'payment.expired' THEN
    UPDATE public.addon_orders
    SET fintar_payment_request_id = v_payment_id,
        fintar_status = CASE WHEN fintar_status = 'succeeded' THEN 'succeeded' ELSE 'expired' END
    WHERE id = v_order_id;
  ELSIF v_event_type = 'payment.failed' THEN
    UPDATE public.addon_orders
    SET fintar_payment_request_id = v_payment_id,
        fintar_status = CASE WHEN fintar_status = 'succeeded' THEN 'succeeded' ELSE 'failed' END
    WHERE id = v_order_id;
  END IF;

  RETURN jsonb_build_object(
    'processed', true,
    'event_id', v_event_id,
    'event_type', v_event_type,
    'order_id', v_order_id
  );
END;
$$;

-- A definitive 4xx create failure means Fintar did not create the payment.
-- Mark the attempted order rejected and release its reserved voucher use atomically.
CREATE OR REPLACE FUNCTION public.fail_fintar_order_creation(p_order_id text, p_error text DEFAULT '')
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.addon_orders%ROWTYPE;
BEGIN
  SELECT * INTO v_order
  FROM public.addon_orders
  WHERE id = p_order_id
    AND payment_provider = 'fintar'
    AND status = 'PENDING'
    AND fintar_payment_request_id IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  IF v_order.voucher_code IS NOT NULL AND btrim(v_order.voucher_code) <> '' THEN
    UPDATE public.vouchers
    SET used_count = greatest(0, used_count - 1)
    WHERE code = v_order.voucher_code;
  END IF;

  UPDATE public.addon_orders
  SET status = 'REJECTED',
      fintar_status = 'create_failed',
      fintar_error = left(coalesce(p_error, ''), 500),
      admin_note = 'Fintar Sandbox could not create a payment request.'
  WHERE id = p_order_id;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.process_fintar_webhook_event(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fail_fintar_order_creation(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.process_fintar_webhook_event(jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.fail_fintar_order_creation(text, text) TO service_role;


-- Sandbox test order cleanup function (see migration 20261220_z_fintar_sandbox_order_reset.sql).
-- Heraclaus Studio: reset an approved Fintar Sandbox test order.
-- Only confirmed Sandbox payments can be cleared. Manual/live orders are never eligible.
-- The order remains as CANCELLED for admin audit; member-facing history hides it.

ALTER TABLE public.addon_orders
  ADD COLUMN IF NOT EXISTS fintar_sandbox_cleared_at timestamptz,
  ADD COLUMN IF NOT EXISTS fintar_sandbox_cleared_by text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS fintar_sandbox_clear_reason text NOT NULL DEFAULT '';

-- Add a terminal state without weakening the existing order-state validation.
ALTER TABLE public.addon_orders
  DROP CONSTRAINT IF EXISTS addon_orders_status_check;
ALTER TABLE public.addon_orders
  ADD CONSTRAINT addon_orders_status_check
  CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'));

-- Keep an explicit audit event for each sandbox entitlement removed.
CREATE TABLE IF NOT EXISTS public.member_library_access_events (
  id bigserial PRIMARY KEY,
  member_id bigint NOT NULL,
  addon_id text NOT NULL,
  order_id text NOT NULL,
  action text NOT NULL,
  reason text NOT NULL,
  actor text NOT NULL DEFAULT 'admin',
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.member_library_access_events
  DROP CONSTRAINT IF EXISTS member_library_access_events_action_check;
ALTER TABLE public.member_library_access_events
  ADD CONSTRAINT member_library_access_events_action_check
  CHECK (action IN ('REVOKED', 'RESTORED', 'SANDBOX_CLEARED'));

CREATE INDEX IF NOT EXISTS idx_member_library_access_events_order
  ON public.member_library_access_events (order_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.clear_fintar_sandbox_order(
  p_order_id text,
  p_reason text,
  p_actor text DEFAULT 'admin'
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
  v_addon_type text;
  v_is_suite_legacy boolean;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_actor text := coalesce(nullif(btrim(p_actor), ''), 'admin');
  v_removed_items integer := 0;
  v_deleted_entitlements integer := 0;
  v_rows integer := 0;
BEGIN
  IF btrim(coalesce(p_order_id, '')) = '' THEN
    RAISE EXCEPTION 'Order ID wajib diisi.';
  END IF;
  IF length(v_reason) < 5 OR length(v_reason) > 500 THEN
    RAISE EXCEPTION 'Reason must contain 5 to 500 characters.';
  END IF;

  SELECT * INTO v_order
  FROM public.addon_orders
  WHERE id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order tidak ditemukan.';
  END IF;
  IF lower(coalesce(v_order.payment_provider, '')) <> 'fintar'
     OR v_order.fintar_livemode IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'Hanya order Fintar Sandbox yang dapat dibersihkan. Pembayaran manual/live tidak dapat dihapus dengan fitur ini.';
  END IF;
  IF lower(coalesce(v_order.fintar_status, '')) <> 'succeeded' THEN
    RAISE EXCEPTION 'Hanya pembayaran Fintar Sandbox yang sudah succeeded yang dapat dibersihkan.';
  END IF;
  IF v_order.status <> 'APPROVED' THEN
    RAISE EXCEPTION 'Hanya order Sandbox yang sudah di-ACC yang dapat dibersihkan.';
  END IF;
  IF v_order.fintar_sandbox_cleared_at IS NOT NULL THEN
    RAISE EXCEPTION 'Order Sandbox ini sudah pernah dibersihkan.';
  END IF;
  IF v_order.member_id IS NULL THEN
    RAISE EXCEPTION 'Order belum terhubung ke akun member.';
  END IF;
  IF jsonb_typeof(coalesce(v_order.items, '[]'::jsonb)) IS DISTINCT FROM 'array'
     OR jsonb_array_length(coalesce(v_order.items, '[]'::jsonb)) = 0 THEN
    RAISE EXCEPTION 'Order tidak memiliki daftar addon yang valid.';
  END IF;

  -- Pre-validate every item before changing anything. Admin Suite licenses are
  -- account-level entitlements and must not be cleared by this product-order action.
  FOR v_item IN SELECT value FROM jsonb_array_elements(v_order.items)
  LOOP
    v_addon_id := btrim(coalesce(v_item->>'addon_id', ''));
    IF v_addon_id = '' THEN
      RAISE EXCEPTION 'Order berisi addon ID kosong; cleanup dibatalkan.';
    END IF;
    IF v_addon_id = 'heraclaus-suite'
       OR coalesce((v_item->>'is_suite_legacy')::boolean, false) THEN
      RAISE EXCEPTION 'Order ini berisi Admin Suite/produk legacy. Gunakan pengelolaan lisensi khusus, bukan Sandbox product cleanup.';
    END IF;
    SELECT upper(coalesce(addon_type, '')), coalesce(is_suite_legacy, false)
      INTO v_addon_type, v_is_suite_legacy
    FROM public.addons
    WHERE id = v_addon_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Addon % tidak ditemukan; cleanup dibatalkan.', v_addon_id;
    END IF;
    IF v_addon_type <> 'PAID' OR v_is_suite_legacy THEN
      RAISE EXCEPTION 'Cleanup ini hanya untuk addon berbayar biasa. Item % tidak memenuhi syarat.', v_addon_id;
    END IF;
  END LOOP;

  -- Remove only entitlements created by this exact order. Do not touch a newer
  -- purchase/claim of the same addon belonging to a different order.
  FOR v_item IN SELECT value FROM jsonb_array_elements(v_order.items)
  LOOP
    v_addon_id := btrim(v_item->>'addon_id');

    DELETE FROM public.member_library
    WHERE member_id = v_order.member_id
      AND addon_id = v_addon_id
      AND order_id = v_order.id
      AND source = 'PURCHASE';
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    v_deleted_entitlements := v_deleted_entitlements + v_rows;

    INSERT INTO public.member_library_access_events (
      member_id, addon_id, order_id, action, reason, actor
    ) VALUES (
      v_order.member_id, v_addon_id, v_order.id, 'SANDBOX_CLEARED', v_reason, v_actor
    );

    -- Each approved order increments this counter once per item. Reverse only
    -- that Sandbox test increment; clamp at zero to protect existing totals.
    UPDATE public.addons
    SET downloads_count = greatest(0, coalesce(downloads_count, 0) - 1)
    WHERE id = v_addon_id;

    v_removed_items := v_removed_items + 1;
  END LOOP;

  -- The order-creation transaction reserved one voucher use. Return that use
  -- when the order is explicitly cleared as a non-production Sandbox test.
  IF btrim(coalesce(v_order.voucher_code, '')) <> '' THEN
    UPDATE public.vouchers
    SET used_count = greatest(0, coalesce(used_count, 0) - 1)
    WHERE code = v_order.voucher_code;
  END IF;

  UPDATE public.addon_orders
  SET status = 'CANCELLED',
      fintar_sandbox_cleared_at = now(),
      fintar_sandbox_cleared_by = v_actor,
      fintar_sandbox_clear_reason = v_reason,
      admin_note = concat_ws(E'\n', nullif(btrim(coalesce(admin_note, '')), ''),
        '[SANDBOX CLEARED] ' || v_reason),
      reviewed_at = coalesce(reviewed_at, now())
  WHERE id = v_order.id;

  RETURN jsonb_build_object(
    'order_id', v_order.id,
    'member_id', v_order.member_id,
    'status', 'CANCELLED',
    'removed_items', v_removed_items,
    'deleted_library_entitlements', v_deleted_entitlements,
    'voucher_use_released', (btrim(coalesce(v_order.voucher_code, '')) <> ''),
    'checkout_allowed_again', true,
    'cleared_at', now()
  );
END;
$$;

REVOKE ALL ON FUNCTION public.clear_fintar_sandbox_order(text, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.clear_fintar_sandbox_order(text, text, text)
  TO service_role;


-- =============================================================================
-- 2026-12-20: Data integrity and unified catalog/download/member statistics
-- See migrations/20261220_data_integrity_and_unified_stats.sql for details.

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


-- Fintar dual-mode checkout (Sandbox + Live) is defined in migration 20261220_z_fintar_live_gateway.sql.
-- Heraclaus Studio: Fintar dual-mode checkout (Sandbox + Live).
-- Safe to run after 20261220_fintar_sandbox_gateway.sql and
-- 20261220_addon_voucher_currency_integrity.sql.
-- Existing Sandbox orders are backfilled as livemode=false. No orders are deleted.

ALTER TABLE public.addon_orders
  ADD COLUMN IF NOT EXISTS fintar_livemode boolean;

-- The previous implementation only created Sandbox payments. Preserve that identity.
UPDATE public.addon_orders
SET fintar_livemode = false
WHERE lower(coalesce(payment_provider, '')) = 'fintar'
  AND fintar_livemode IS NULL;

-- Keep the voucher-use reservation and order insert in one transaction, now also
-- persisting the immutable Fintar mode for each order.
CREATE OR REPLACE FUNCTION public.create_addon_order_with_voucher(p_order jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_code text := upper(btrim(coalesce(p_order->>'voucher_code', '')));
  v_provider text := lower(coalesce(p_order->>'payment_provider', 'manual'));
  v_currency text := CASE WHEN upper(coalesce(p_order->>'currency', 'IDR')) = 'USD' THEN 'USD' ELSE 'IDR' END;
  v_livemode boolean;
BEGIN
  IF jsonb_typeof(p_order) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Invalid order payload.';
  END IF;
  IF nullif(btrim(coalesce(p_order->>'id', '')), '') IS NULL THEN
    RAISE EXCEPTION 'Order ID is required.';
  END IF;
  IF v_provider NOT IN ('manual', 'fintar') THEN
    RAISE EXCEPTION 'Unsupported payment provider.';
  END IF;
  IF v_provider = 'fintar' THEN
    IF v_currency <> 'IDR' THEN
      RAISE EXCEPTION 'Fintar checkout only supports IDR.';
    END IF;
    IF jsonb_typeof(p_order->'fintar_livemode') IS DISTINCT FROM 'boolean' THEN
      RAISE EXCEPTION 'Fintar order must include a boolean livemode flag.';
    END IF;
    v_livemode := (p_order->>'fintar_livemode')::boolean;
  ELSE
    v_livemode := NULL;
  END IF;

  IF v_code <> '' THEN
    UPDATE public.vouchers
    SET used_count = used_count + 1
    WHERE code = v_code
      AND is_active = true
      AND (expires_at IS NULL OR expires_at > statement_timestamp())
      AND (max_uses <= 0 OR used_count < max_uses);
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Voucher is no longer valid or has reached its usage limit.';
    END IF;
  END IF;

  INSERT INTO public.addon_orders (
    id, member_id, buyer_email, buyer_gamertag, buyer_discord, buyer_meta, items,
    total_idr, total_usd, voucher_code, discount_amount_idr, discount_amount_usd,
    currency, payment_method, payment_provider, fintar_livemode, receipt_path, status
  ) VALUES (
    p_order->>'id',
    nullif(p_order->>'member_id', '')::bigint,
    coalesce(p_order->>'buyer_email', ''),
    coalesce(p_order->>'buyer_gamertag', ''),
    coalesce(p_order->>'buyer_discord', '-'),
    coalesce(p_order->'buyer_meta', '{}'::jsonb),
    coalesce(p_order->'items', '[]'::jsonb),
    coalesce(nullif(p_order->>'total_idr', '')::integer, 0),
    coalesce(nullif(p_order->>'total_usd', '')::numeric(10,2), 0),
    v_code,
    coalesce(nullif(p_order->>'discount_amount_idr', '')::integer, 0),
    coalesce(nullif(p_order->>'discount_amount_usd', '')::numeric(12,2), 0),
    v_currency,
    coalesce(p_order->>'payment_method', 'QRIS'),
    v_provider,
    v_livemode,
    coalesce(p_order->>'receipt_path', ''),
    coalesce(p_order->>'status', 'PENDING')
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_addon_order_with_voucher(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_addon_order_with_voucher(jsonb) TO service_role;

-- Verified webhook events can now come from either mode. The Edge Function
-- verifies the raw-body signature with the corresponding mode-specific secret.
-- This function also binds the event's livemode to the order created in that mode.
CREATE OR REPLACE FUNCTION public.process_fintar_webhook_event(p_event jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_event_id text := coalesce(p_event->>'id', '');
  v_event_type text := coalesce(p_event->>'type', '');
  v_livemode boolean;
  v_data jsonb := coalesce(p_event->'data', '{}'::jsonb);
  v_order_id text := coalesce(p_event->'data'->>'external_id', '');
  v_payment_id text := coalesce(p_event->'data'->>'payment_request_id', '');
  v_order public.addon_orders%ROWTYPE;
  v_inserted integer := 0;
  v_amount bigint;
  v_currency text;
  v_status text;
  v_fee bigint;
  v_net bigint;
BEGIN
  IF jsonb_typeof(p_event) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Invalid Fintar event payload.';
  END IF;
  IF jsonb_typeof(p_event->'livemode') IS DISTINCT FROM 'boolean' THEN
    RAISE EXCEPTION 'Fintar event is missing a valid livemode flag.';
  END IF;
  v_livemode := (p_event->>'livemode')::boolean;

  IF v_event_id = '' OR v_order_id = '' OR v_payment_id = '' THEN
    RAISE EXCEPTION 'Fintar event is missing its id, external_id, or payment_request_id.';
  END IF;
  IF v_event_type NOT IN ('payment.paid', 'payment.expired', 'payment.failed') THEN
    RETURN jsonb_build_object('ignored', true, 'event_id', v_event_id);
  END IF;

  SELECT * INTO v_order
  FROM public.addon_orders
  WHERE id = v_order_id AND lower(coalesce(payment_provider, '')) = 'fintar'
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No Fintar order matches external_id %.', v_order_id;
  END IF;
  IF v_order.currency <> 'IDR' THEN
    RAISE EXCEPTION 'Fintar order currency mismatch; this integration accepts IDR only.';
  END IF;
  IF v_order.fintar_livemode IS DISTINCT FROM v_livemode THEN
    RAISE EXCEPTION 'Fintar event mode does not match the order mode.';
  END IF;
  IF v_order.fintar_payment_request_id IS NOT NULL
     AND v_order.fintar_payment_request_id <> v_payment_id THEN
    RAISE EXCEPTION 'Fintar payment request ID does not match the saved order.';
  END IF;

  IF coalesce(v_data->>'amount', '') !~ '^[0-9]+$' THEN
    RAISE EXCEPTION 'Fintar event amount is missing or invalid.';
  END IF;
  v_amount := (v_data->>'amount')::bigint;
  v_currency := upper(coalesce(v_data->>'currency', ''));
  v_status := lower(coalesce(v_data->>'status', ''));
  IF v_currency <> 'IDR' OR v_amount IS DISTINCT FROM v_order.total_idr::bigint THEN
    RAISE EXCEPTION 'Fintar payment amount/currency does not match the order.';
  END IF;
  IF v_event_type = 'payment.paid' AND v_status <> 'succeeded' THEN
    RAISE EXCEPTION 'payment.paid event does not contain succeeded status.';
  END IF;

  INSERT INTO public.fintar_webhook_events (
    event_id, event_type, payment_request_id, external_id, livemode, payload
  ) VALUES (
    v_event_id, v_event_type, v_payment_id, v_order_id, v_livemode, p_event
  ) ON CONFLICT (event_id) DO NOTHING;
  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  IF v_inserted = 0 THEN
    RETURN jsonb_build_object('duplicate', true, 'event_id', v_event_id, 'order_id', v_order_id);
  END IF;

  v_fee := CASE WHEN coalesce(v_data->>'fee', '') ~ '^[0-9]+$' THEN (v_data->>'fee')::bigint ELSE 0 END;
  v_net := CASE WHEN coalesce(v_data->>'net', '') ~ '^[0-9]+$' THEN (v_data->>'net')::bigint ELSE 0 END;

  IF v_event_type = 'payment.paid' THEN
    UPDATE public.addon_orders
    SET fintar_payment_request_id = v_payment_id,
        fintar_status = 'succeeded',
        fintar_livemode = v_livemode,
        fintar_fee = least(2147483647, greatest(0, v_fee))::integer,
        fintar_net = least(2147483647, greatest(0, v_net))::integer,
        fintar_paid_at = coalesce(nullif(v_data->>'paid_at', '')::timestamptz, now()),
        fintar_error = ''
    WHERE id = v_order_id;
  ELSIF v_event_type = 'payment.expired' THEN
    UPDATE public.addon_orders
    SET fintar_payment_request_id = v_payment_id,
        fintar_livemode = v_livemode,
        fintar_status = CASE WHEN fintar_status = 'succeeded' THEN 'succeeded' ELSE 'expired' END
    WHERE id = v_order_id;
  ELSIF v_event_type = 'payment.failed' THEN
    UPDATE public.addon_orders
    SET fintar_payment_request_id = v_payment_id,
        fintar_livemode = v_livemode,
        fintar_status = CASE WHEN fintar_status = 'succeeded' THEN 'succeeded' ELSE 'failed' END
    WHERE id = v_order_id;
  END IF;

  RETURN jsonb_build_object(
    'processed', true,
    'event_id', v_event_id,
    'event_type', v_event_type,
    'order_id', v_order_id,
    'livemode', v_livemode
  );
END;
$$;

REVOKE ALL ON FUNCTION public.process_fintar_webhook_event(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.process_fintar_webhook_event(jsonb) TO service_role;

-- The same definitive create-failure rollback applies to Live and Sandbox.
CREATE OR REPLACE FUNCTION public.fail_fintar_order_creation(p_order_id text, p_error text DEFAULT '')
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.addon_orders%ROWTYPE;
BEGIN
  SELECT * INTO v_order
  FROM public.addon_orders
  WHERE id = p_order_id
    AND payment_provider = 'fintar'
    AND status = 'PENDING'
    AND fintar_payment_request_id IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  IF v_order.voucher_code IS NOT NULL AND btrim(v_order.voucher_code) <> '' THEN
    UPDATE public.vouchers
    SET used_count = greatest(0, used_count - 1)
    WHERE code = v_order.voucher_code;
  END IF;

  UPDATE public.addon_orders
  SET status = 'REJECTED',
      fintar_status = 'create_failed',
      fintar_error = left(coalesce(p_error, ''), 500),
      admin_note = 'Fintar could not create a payment request.'
  WHERE id = p_order_id;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.fail_fintar_order_creation(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fail_fintar_order_creation(text, text) TO service_role;

COMMENT ON COLUMN public.addon_orders.fintar_livemode IS
  'Immutable payment environment for this Fintar order: false=Sandbox, true=Live.';
