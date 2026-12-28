-- =====================================================================
--  Opportunités EGC / CEGIT : schéma Supabase
--  À exécuter une seule fois dans Supabase > SQL Editor > New query.
--  Toutes les données sont privées : seul l'utilisateur connecté
--  (toi) peut lire et modifier ses lignes et ses dossiers.
-- =====================================================================

-- 1. Suivi de chaque opportunité (statut, notes, soumission, résultat)
create table if not exists public.suivi (
  opp_id          text primary key,
  owner           uuid not null default auth.uid() references auth.users(id) on delete cascade,
  statut          text not null default 'nouvelle'
                  check (statut in ('nouvelle','interesse','en_preparation','soumis','gagne','perdu','ecarte')),
  priorite        smallint default 0,          -- 0 normale, 1 favori
  notes           text default '',
  date_soumission date,
  montant         numeric,                      -- montant proposé ou du contrat
  devise          text default 'EUR',
  resultat_le     date,
  motif           text default '',              -- motif de rejet / d'abandon
  checklist       jsonb default '{}'::jsonb,    -- pièces cochées
  historique      jsonb default '[]'::jsonb,    -- changements de statut
  updated_at      timestamptz default now()
);

-- 2. Opportunités ajoutées à la main (contacts directs, marchés hors veille)
create table if not exists public.opportunites_perso (
  id              text primary key,
  owner           uuid not null default auth.uid() references auth.users(id) on delete cascade,
  data            jsonb not null,               -- mêmes champs que data/opportunites.json
  created_at      timestamptz default now()
);

-- 3. Dossiers de réponse rattachés à une opportunité
create table if not exists public.documents (
  id              uuid primary key default gen_random_uuid(),
  opp_id          text not null,
  owner           uuid not null default auth.uid() references auth.users(id) on delete cascade,
  nom             text not null,
  chemin          text not null default '',     -- chemin dans le bucket "dossiers" (vide pour un lien)
  url             text,                         -- lien externe (Drive, OneDrive…) au lieu d'un fichier
  categorie       text default 'autre',
  mime            text,
  taille          bigint,
  created_at      timestamptz default now()
);
create index if not exists documents_opp_idx on public.documents(opp_id);

-- 4. Sécurité au niveau des lignes (RLS)
alter table public.suivi              enable row level security;
alter table public.opportunites_perso enable row level security;
alter table public.documents          enable row level security;

drop policy if exists "suivi_owner"    on public.suivi;
drop policy if exists "perso_owner"    on public.opportunites_perso;
drop policy if exists "documents_owner" on public.documents;

create policy "suivi_owner" on public.suivi
  for all using (owner = auth.uid()) with check (owner = auth.uid());
create policy "perso_owner" on public.opportunites_perso
  for all using (owner = auth.uid()) with check (owner = auth.uid());
create policy "documents_owner" on public.documents
  for all using (owner = auth.uid()) with check (owner = auth.uid());

-- 5. Stockage des fichiers (bucket privé "dossiers")
insert into storage.buckets (id, name, public, file_size_limit)
values ('dossiers', 'dossiers', false, 52428800)   -- 50 Mo par fichier
on conflict (id) do nothing;

drop policy if exists "dossiers_owner_select" on storage.objects;
drop policy if exists "dossiers_owner_insert" on storage.objects;
drop policy if exists "dossiers_owner_update" on storage.objects;
drop policy if exists "dossiers_owner_delete" on storage.objects;

-- Les fichiers sont rangés sous  <id utilisateur>/<id opportunité>/<fichier>
create policy "dossiers_owner_select" on storage.objects for select
  using (bucket_id = 'dossiers' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "dossiers_owner_insert" on storage.objects for insert
  with check (bucket_id = 'dossiers' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "dossiers_owner_update" on storage.objects for update
  using (bucket_id = 'dossiers' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "dossiers_owner_delete" on storage.objects for delete
  using (bucket_id = 'dossiers' and (storage.foldername(name))[1] = auth.uid()::text);
