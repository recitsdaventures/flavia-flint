-- ═════════════════════════════════════════════════
-- PRÉINSCRIPTION — Musée des Beaux-Arts de Draguignan
-- À exécuter dans Supabase SQL Editor (NON appliqué à ce jour)
-- ═════════════════════════════════════════════════
-- Une ligne par équipe : nom d'équipe + e-mail, saisis dans le pop-up
-- qui s'ouvre quand on scanne le QR code de l'affiche
-- (voir musee-preinscription.js).
--
-- Sécurité :
--  - n'importe qui (même sans compte) peut AJOUTER une ligne ;
--  - seul un admin (is_admin()) peut les LIRE, les modifier, les supprimer ;
--  - les longueurs sont contrôlées côté base.

CREATE TABLE IF NOT EXISTS public.museum_preregistrations (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at        timestamptz NOT NULL DEFAULT now(),
  event             text NOT NULL,
  adventure_id      uuid REFERENCES public.adventures(id) ON DELETE SET NULL,
  team_name         text NOT NULL CHECK (char_length(btrim(team_name)) BETWEEN 2 AND 30),
  email             text NOT NULL CHECK (char_length(email) BETWEEN 5 AND 254 AND email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]{2,}$'),
  newsletter_opt_in boolean NOT NULL DEFAULT false
);

-- Une même adresse ne s'inscrit qu'une fois par événement (la 2e tentative
-- renvoie l'erreur 23505, que l'app traite comme un succès).
CREATE UNIQUE INDEX IF NOT EXISTS museum_prereg_event_email_uniq
  ON public.museum_preregistrations (event, lower(email));

ALTER TABLE public.museum_preregistrations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "prereg inscriptibles" ON public.museum_preregistrations;
CREATE POLICY "prereg inscriptibles"
  ON public.museum_preregistrations FOR INSERT
  TO anon, authenticated
  WITH CHECK (true);

DROP POLICY IF EXISTS "prereg lisibles admin" ON public.museum_preregistrations;
CREATE POLICY "prereg lisibles admin"
  ON public.museum_preregistrations FOR SELECT
  TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS "prereg modifiables admin" ON public.museum_preregistrations;
CREATE POLICY "prereg modifiables admin"
  ON public.museum_preregistrations FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- Droits de base : l'API anonyme n'a besoin que d'insérer.
REVOKE ALL ON public.museum_preregistrations FROM anon;
GRANT INSERT ON public.museum_preregistrations TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.museum_preregistrations TO authenticated;

-- Pour exporter la liste (Supabase SQL Editor) :
--   select created_at, team_name, email, newsletter_opt_in
--   from public.museum_preregistrations order by created_at;
