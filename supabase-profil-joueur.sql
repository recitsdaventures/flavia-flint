-- Profil joueur saisi à la fin d'un scénario (pop-up « Garde ton aventure et ton badge »)
-- 2 colonnes facultatives sur players ; la ville utilise la colonne city existante ("Draguignan (83)").
alter table public.players
  add column if not exists team_size smallint check (team_size between 1 and 6),
  add column if not exists age_range text check (age_range in ('moins-12','12-17','18-34','35-54','55+'));
