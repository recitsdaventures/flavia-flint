-- Niveaux de collection d'un joueur (1 Éclaireur … 5 Légende), pour les badges
-- des profils. Lecture seule : aucune table ni donnée modifiée.
-- Règle identique à l'écran « Mes collections » : 1 lieu / 25 % / 50 % / 75 % / 100 %.
-- Accès : joueur connecté, pour lui-même ou pour un joueur classé (ou admin).
create or replace function public.get_player_collection_levels(p_player_id uuid)
returns table (collection_id uuid, name text, done integer, total integer, level integer, last_at timestamptz)
language sql stable security definer set search_path to 'public'
as $$
  with places as (
    select v.collection_id, d.ok, d.at
    from virtual_caches v
    left join lateral (
      select count(*) > 0 as ok, min(cd.discovered_at) as at
      from cache_discoveries cd
      where cd.cache_id = v.id and cd.player_id = p_player_id
    ) d on true
    where v.status = 'published' and v.collection_id is not null
    union all
    select a.collection_id, c.ok, c.at
    from adventures a
    left join lateral (
      select count(*) > 0 as ok, min(ac.completed_at) as at
      from adventure_completions ac
      where ac.adventure_id = a.id and ac.player_id = p_player_id
    ) c on true
    where a.status = 'published' and a.collection_id is not null
  ), agg as (
    select p.collection_id,
           (count(*) filter (where p.ok))::int as done,
           count(*)::int as total,
           max(p.at) as last_at
    from places p
    group by p.collection_id
  )
  select col.id, col.name::text, agg.done, agg.total,
         case when agg.done >= agg.total then 5
              when agg.done >= ceil(0.75 * agg.total) then 4
              when agg.done >= ceil(0.50 * agg.total) then 3
              when agg.done >= ceil(0.25 * agg.total) then 2
              else 1 end,
         agg.last_at
  from agg
  join collections col on col.id = agg.collection_id
  where agg.done > 0
    and auth.uid() is not null
    and (auth.uid() = p_player_id
         or public.is_admin()
         or exists (select 1 from players_public pp where pp.id = p_player_id and pp.in_ranking));
$$;

revoke all on function public.get_player_collection_levels(uuid) from public, anon;
grant execute on function public.get_player_collection_levels(uuid) to authenticated;
