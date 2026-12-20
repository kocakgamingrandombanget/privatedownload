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
    unique (member_id, addon_id)
);

create index if not exists idx_member_library_member on public.member_library (member_id);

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
    status           text not null default 'PENDING' check (status in ('PENDING', 'APPROVED', 'REJECTED')),
    admin_note       text default '',
    created_at       timestamptz not null default now(),
    reviewed_at      timestamptz
);

create index if not exists idx_addon_orders_status on public.addon_orders (status, created_at desc);
create index if not exists idx_addon_orders_email on public.addon_orders (lower(buyer_email));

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
set title_en = coalesce(nullif(title_en, ''), title),
    title_id = coalesce(nullif(title_id, ''), title),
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
  ADD COLUMN IF NOT EXISTS fintar_error text NOT NULL DEFAULT '';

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
