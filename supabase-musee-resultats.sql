-- ═════════════════════════════════════════════════
-- RÉSULTATS DES INVITÉS DU MUSÉE — gardés côté serveur
-- DÉJÀ APPLIQUÉ sur Supabase le 18/12/2026 (migration « museum_results »)
-- ═════════════════════════════════════════════════
-- Un joueur invité (QR code du musée) qui termine le scénario voit son résultat
-- enregistré ici avec l'e-mail de sa préinscription. Quand il crée un compte avec
-- cette adresse (confirmée), son badge, son temps et son XP lui sont rendus
-- (fin-compte.js : claimFromServer). Une ligne par adresse et par scénario.
--
-- Sécurité :
--  - l'API anonyme peut seulement AJOUTER une ligne (pas la lire) ;
--  - la récupération passe par 2 fonctions SECURITY DEFINER qui exigent une adresse
--    e-mail CONFIRMÉE correspondant au compte connecté ;
--  - un admin (is_admin()) peut tout lire.
--
-- Export de la liste :
--   select created_at, team_name, email, duration_seconds, xp, claimed_at
--   from public.museum_results order by created_at;

CREATE TABLE IF NOT EXISTS public.museum_results (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at       timestamptz NOT NULL DEFAULT now(),
  adventure_id     uuid NOT NULL REFERENCES public.adventures(id) ON DELETE CASCADE,
  email            text NOT NULL CHECK (email = lower(email) AND char_length(email) BETWEEN 5 AND 254 AND email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]{2,}$'),
  team_name        text CHECK (team_name IS NULL OR char_length(team_name) <= 30),
  duration_seconds integer NOT NULL DEFAULT 0 CHECK (duration_seconds BETWEEN 0 AND 86400),
  attempts         integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 100000),
  xp               integer NOT NULL DEFAULT 0 CHECK (xp BETWEEN 0 AND 100000),
  claimed_at       timestamptz,
  claimed_by       uuid,
  UNIQUE (adventure_id, email)
);

ALTER TABLE public.museum_results ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "museum_results inscriptibles" ON public.museum_results;
CREATE POLICY "museum_results inscriptibles"
  ON public.museum_results FOR INSERT
  TO anon, authenticated
  WITH CHECK (claimed_at IS NULL AND claimed_by IS NULL);

DROP POLICY IF EXISTS "museum_results admin" ON public.museum_results;
CREATE POLICY "museum_results admin"
  ON public.museum_results FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

REVOKE ALL ON public.museum_results FROM anon;
GRANT INSERT ON public.museum_results TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.museum_results TO authenticated;

CREATE OR REPLACE FUNCTION public.claim_museum_results()
RETURNS SETOF public.museum_results
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT r.*
  FROM public.museum_results r
  JOIN auth.users u ON lower(u.email) = r.email
  WHERE u.id = auth.uid()
    AND u.email_confirmed_at IS NOT NULL
    AND r.claimed_at IS NULL;
$$;

CREATE OR REPLACE FUNCTION public.mark_museum_result_claimed(p_id uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, auth
AS $$
  UPDATE public.museum_results r
  SET claimed_at = now(), claimed_by = auth.uid()
  FROM auth.users u
  WHERE r.id = p_id
    AND r.claimed_at IS NULL
    AND u.id = auth.uid()
    AND u.email_confirmed_at IS NOT NULL
    AND lower(u.email) = r.email;
$$;

REVOKE ALL ON FUNCTION public.claim_museum_results() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.mark_museum_result_claimed(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_museum_results() TO authenticated;
GRANT EXECUTE ON FUNCTION public.mark_museum_result_claimed(uuid) TO authenticated;
