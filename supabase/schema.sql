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
    created_at      timestamptz not null default now()
);

create index if not exists idx_member_servers_created_at on public.member_servers (created_at desc);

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
    ('free_version', '{"version":"v1.0","link":"#","special":""}'::jsonb),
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
    add column if not exists account_tier text not null default 'SUITE';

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
    country_code     text not null default 'ID',
    page_path        text not null default '/',
    created_at       timestamptz not null default now(),
    unique (visit_date, visitor_hash, page_path)
);

create index if not exists idx_visitor_logs_country on public.visitor_logs (country_code);
create index if not exists idx_visitor_logs_date on public.visitor_logs (visit_date desc);

-- RLS untuk tabel baru
alter table public.addons enable row level security;
alter table public.member_library enable row level security;
alter table public.addon_orders enable row level security;
alter table public.visitor_logs enable row level security;

-- =============================================================================
-- Seed Dummy Katalog Addon Awal (Aman dijalankan ulang / idempotent)
-- =============================================================================
insert into public.addons (
    id, slug, title, subtitle, description, category, addon_type,
    price_idr, price_usd, version, mc_version, image_url, banner_url,
    download_url, tags, is_featured, is_suite_legacy, is_active, downloads_count, sort_order
) values
(
    'heraclaus-suite',
    'heraclaus-suite',
    'Heraclaus Admin Suite Pro',
    'Sistem administrasi, moderasi, dan keamanan server Bedrock all-in-one.',
    'Addon flagship dengan proteksi anti-cheat ringan, manajemen pemain, log aktivitas, sistem whitelist, dan lisensi terenkripsi RSA-SHA256. Pemilik akun Suite lama otomatis memiliki addon ini di Library.',
    'Script',
    'PAID',
    75000,
    5.00,
    'v4.0',
    '1.21+',
    'https://images.unsplash.com/photo-1614850523296-d8c1af93d400?auto=format&fit=crop&w=900&q=80',
    'https://images.unsplash.com/photo-1614850523459-c254e0100a24?auto=format&fit=crop&w=1600&q=80',
    'https://heradigital.my.id/client.html',
    '["Flagship","Anti-Cheat","RSA License","Lifetime Update"]'::jsonb,
    true,
    true,
    true,
    1240,
    1
),
(
    'hera-essential-hud',
    'hera-essential-hud',
    'Hera Minimalist HUD',
    'Tampilan koordinat, FPS, arah mata angin, dan status armor super ringan.',
    'Add-on UI bersih tanpa mengganggu layar permainan. Mendukung mode survival dan multiplayer realms dengan konsumsi performa sangat rendah.',
    'UI',
    'FREE',
    0,
    0.00,
    'v1.3',
    '1.21+',
    'https://images.unsplash.com/photo-1550745165-9bc0b252726f?auto=format&fit=crop&w=900&q=80',
    'https://images.unsplash.com/photo-1511512578047-dfb367046420?auto=format&fit=crop&w=1600&q=80',
    'https://heradigital.my.id/changelog.html',
    '["Gratis","UI Clean","Ringan","Multiplayer"]'::jsonb,
    true,
    false,
    true,
    890,
    2
),
(
    'hera-world-backup',
    'hera-world-backup',
    'Hera Region Guard',
    'Proteksi lahan dan klaim wilayah untuk server komunitas Bedrock.',
    'Beri pemain kebebasan melindungi base mereka dari griefing. Dilengkapi sistem batas blok, trusted member, dan notifikasi batas wilayah otomatis.',
    'Gameplay',
    'PAID',
    35000,
    2.50,
    'v2.1',
    '1.21+',
    'https://images.unsplash.com/photo-1538481199705-c710c4e965fc?auto=format&fit=crop&w=900&q=80',
    'https://images.unsplash.com/photo-1542751371-adc38448a05e?auto=format&fit=crop&w=1600&q=80',
    'https://heradigital.my.id/client.html',
    '["Proteksi","SMP","Claim Land"]'::jsonb,
    true,
    false,
    true,
    430,
    3
),
(
    'hera-dynamic-torch',
    'hera-dynamic-torch',
    'Hera Soft Glow Pack',
    'Pencahayaan halus dan partikel atmosferik untuk eksplorasi gua.',
    'Addon visual ringan yang membuat obor, lentera, dan lava terlihat lebih hangat tanpa menurunkan FPS di perangkat mobile.',
    'Visual',
    'FREE',
    0,
    0.00,
    'v1.0',
    '1.20.80+',
    'https://images.unsplash.com/photo-1518770660439-4636190af475?auto=format&fit=crop&w=900&q=80',
    '',
    'https://heradigital.my.id/changelog.html',
    '["Gratis","Visual","Mobile Friendly"]'::jsonb,
    false,
    false,
    true,
    615,
    4
),
(
    'hera-economy-core',
    'hera-economy-core',
    'Hera Economy & Shop Core',
    'Sistem mata uang, toko UI, lelang, dan transfer antar pemain.',
    'Solusi lengkap ekonomi untuk server SMP dan Realm. Sudah terintegrasi dengan form UI rapi dan proteksi duplikasi item.',
    'Utility',
    'PAID',
    50000,
    3.50,
    'v1.5',
    '1.21+',
    'https://images.unsplash.com/photo-1551288049-bebda4e38f71?auto=format&fit=crop&w=900&q=80',
    '',
    'https://heradigital.my.id/client.html',
    '["Economy","Shop UI","SMP Ready"]'::jsonb,
    false,
    false,
    true,
    275,
    5
),
(
    'hera-quick-waypoints',
    'hera-quick-waypoints',
    'Hera Quick Waypoints',
    'Simpan koordinat penting dan navigasi cepat dalam game.',
    'Tambah waypoint rumah, portal, atau dungeon tanpa perlu mencatat manual di luar game. Gratis untuk semua akun Heraclaus.',
    'Utility',
    'FREE',
    0,
    0.00,
    'v1.2',
    '1.21+',
    'https://images.unsplash.com/photo-1526374965328-7f61d4dc18c5?auto=format&fit=crop&w=900&q=80',
    '',
    'https://heradigital.my.id/changelog.html',
    '["Gratis","Navigasi","Survival"]'::jsonb,
    false,
    false,
    true,
    512,
    6
)
on conflict (id) do nothing;

-- =============================================================================
-- Diskon Addon & Kode Voucher Promosi
-- =============================================================================
alter table public.addons
    add column if not exists discount_price_idr integer not null default 0;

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

alter table public.vouchers enable row level security;

insert into public.vouchers (code, description, discount_type, discount_value, currency, discount_value_idr, discount_value_usd, min_purchase_value, min_purchase_idr, min_purchase_usd, max_uses, is_active)
values
    ('HERA10', 'Diskon 10% untuk semua addon premium', 'PERCENT', 10, 'IDR', 10, 10, 0, 0, 0, 0, true),
    ('WELCOME15K', 'Potongan Rp 15.000 (min. belanja Rp 30.000)', 'FIXED', 15000, 'IDR', 15000, 0, 30000, 30000, 0, 0, true)
on conflict (code) do nothing;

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
