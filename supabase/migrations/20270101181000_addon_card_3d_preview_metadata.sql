alter table public.addons
  add column if not exists has_model_preview boolean not null default false,
  add column if not exists preview_package_id uuid null
    references public.npc_preview_packages(id) on delete set null;

create index if not exists addons_preview_package_id_idx
  on public.addons(preview_package_id)
  where preview_package_id is not null;
