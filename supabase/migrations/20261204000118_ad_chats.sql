-- update-0118 (CHRIS Dec 4): bookings get tagged with the Facebook ad the client came from, with no work for CSRs.
-- When someone taps a "Send message" ad, Meta tells hermosaos.com (the Messenger webhook): which page, which ad, and
-- the person's Facebook name. No message text is stored. When a CSR saves a booking, its Facebook name and branch are
-- matched to an ad chat from the last 30 days (same full name; a partial name only if it is the only fit), and the
-- booking keeps that ad. Owners, the GM and CSRs can see it.
-- SQL Editor: https://supabase.com/dashboard/project/bnopatuopnenbdhrecdt/sql/new
--
-- Already run? Paste this line alone first (changes nothing):
--   SELECT CASE WHEN to_regclass('public.ad_chats') IS NOT NULL THEN 'ALREADY RUN: tick the box on your To-Do' ELSE 'NOT RUN YET: run the whole file' END AS result;
--
-- Running it twice is harmless.

-- 1. One row per person who messaged a branch page from an ad (page, the person's page-scoped id, the ad).
CREATE TABLE IF NOT EXISTS public.ad_chats (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  branch_id uuid REFERENCES public.branches(id),
  page_id text NOT NULL,
  psid text NOT NULL,
  sender_name text,
  ad_id text NOT NULL,
  ad_title text,
  chatted_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (page_id, psid, ad_id)
);
CREATE INDEX IF NOT EXISTS ad_chats_recent ON public.ad_chats (organization_id, chatted_at DESC);
ALTER TABLE public.ad_chats ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ad_chats FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.ad_chats TO authenticated;
DROP POLICY IF EXISTS ad_chats_read ON public.ad_chats;
CREATE POLICY ad_chats_read ON public.ad_chats FOR SELECT TO authenticated
  USING (organization_id = (SELECT private.current_org_id())
    AND ((SELECT private.can_book()) OR (SELECT private.is_management(private.current_user_id()))));

-- 2. The ad a booking came from (empty = no ad chat matched).
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS ad_id text;
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS ad_title text;
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS ad_chat_id uuid REFERENCES public.ad_chats(id);

-- The ad chat for this client in the 30 days up to p_at. Wrong tags are worse than none (they pick ad winners), so:
--   1. the same full name (case, dots, commas and spaces ignored): the latest one, same branch first;
--   2. else one name inside the other, only when the shorter name has 2+ words AND exactly one chat fits;
--   3. else none.
CREATE OR REPLACE FUNCTION private.ad_chat_for(p_org uuid, p_branch uuid, p_name text, p_at timestamptz) RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_key text := private.followup_name_key(p_name); v_id uuid; v_n integer;
BEGIN
  IF length(v_key) < 3 THEN RETURN NULL; END IF;
  SELECT c.id INTO v_id FROM public.ad_chats c
  WHERE c.organization_id = p_org AND c.sender_name IS NOT NULL
    AND c.chatted_at BETWEEN p_at - interval '30 days' AND p_at + interval '1 day'
    AND private.followup_name_key(c.sender_name) = v_key
  ORDER BY (c.branch_id = p_branch) DESC, c.chatted_at DESC LIMIT 1;
  IF v_id IS NOT NULL THEN RETURN v_id; END IF;
  SELECT count(*), min(c.id::text)::uuid INTO v_n, v_id FROM public.ad_chats c
  WHERE c.organization_id = p_org AND c.sender_name IS NOT NULL
    AND c.chatted_at BETWEEN p_at - interval '30 days' AND p_at + interval '1 day'
    AND ((position(' ' IN v_key) > 0 AND position(v_key IN private.followup_name_key(c.sender_name)) > 0)
      OR (position(' ' IN private.followup_name_key(c.sender_name)) > 0
          AND position(private.followup_name_key(c.sender_name) IN v_key) > 0));
  RETURN CASE WHEN v_n = 1 THEN v_id END;
END $$;
REVOKE ALL ON FUNCTION private.ad_chat_for(uuid, uuid, text, timestamptz) FROM PUBLIC, anon, authenticated;

-- 3. Tag a booking when it is saved (new, or its name or branch changed), unless it already has an ad.
CREATE OR REPLACE FUNCTION private.bookings_tag_ad() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_chat uuid;
BEGIN
  IF NEW.ad_id IS NOT NULL THEN RETURN NEW; END IF;
  v_chat := private.ad_chat_for(NEW.organization_id, NEW.branch_id, NEW.client_name, coalesce(NEW.created_at, now()));
  IF v_chat IS NOT NULL THEN
    SELECT c.ad_id, c.ad_title, c.id INTO NEW.ad_id, NEW.ad_title, NEW.ad_chat_id FROM public.ad_chats c WHERE c.id = v_chat;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS bookings_tag_ad ON public.bookings;
CREATE TRIGGER bookings_tag_ad BEFORE INSERT OR UPDATE OF client_name, branch_id ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION private.bookings_tag_ad();

-- 4. Called by hermosaos.com/api/meta/webhook (with the app's shared secret) for each ad chat. Also tags bookings that
-- were saved before the chat arrived (same name, booked in the last 30 days, no ad yet).
CREATE OR REPLACE FUNCTION public.record_ad_chat(p_secret text, p_page text, p_psid text, p_ad text, p_title text,
  p_name text, p_at timestamptz)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_branch uuid; v_org uuid; v_id uuid; v_code text; n integer := 0;
BEGIN
  IF p_secret IS NULL OR p_secret IS DISTINCT FROM (SELECT value FROM private.app_settings WHERE key = 'push_secret') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'FORBIDDEN');
  END IF;
  v_code := CASE p_page WHEN '103117851723422' THEN 'QC_MAIN' WHEN '101404945363588' THEN 'FAIRVIEW'
                        WHEN '112393681804031' THEN 'STA_MARIA' WHEN '257589974108824' THEN 'MARIKINA' END;
  IF v_code IS NULL OR nullif(btrim(coalesce(p_psid, '')), '') IS NULL OR nullif(btrim(coalesce(p_ad, '')), '') IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'BAD_REQUEST');
  END IF;
  SELECT b.id, b.organization_id INTO v_branch, v_org FROM public.branches b WHERE b.code = v_code LIMIT 1;
  IF v_org IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'NO_BRANCH'); END IF;
  INSERT INTO public.ad_chats (organization_id, branch_id, page_id, psid, sender_name, ad_id, ad_title, chatted_at)
  VALUES (v_org, v_branch, p_page, left(p_psid, 64), nullif(left(btrim(coalesce(p_name, '')), 120), ''), left(p_ad, 64),
          nullif(left(btrim(coalesce(p_title, '')), 200), ''), coalesce(p_at, now()))
  ON CONFLICT (page_id, psid, ad_id) DO UPDATE SET chatted_at = greatest(public.ad_chats.chatted_at, EXCLUDED.chatted_at),
    sender_name = coalesce(EXCLUDED.sender_name, public.ad_chats.sender_name), ad_title = coalesce(EXCLUDED.ad_title, public.ad_chats.ad_title)
  RETURNING id INTO v_id;
  -- Bookings saved before this chat came in.
  UPDATE public.bookings bk SET ad_id = c.ad_id, ad_title = c.ad_title, ad_chat_id = c.id
  FROM public.ad_chats c
  WHERE c.id = v_id AND bk.organization_id = v_org AND bk.ad_id IS NULL
    AND bk.created_at >= now() - interval '30 days'
    AND private.ad_chat_for(v_org, bk.branch_id, bk.client_name, bk.created_at) = v_id;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN jsonb_build_object('ok', true, 'tagged', n);
END $$;
REVOKE ALL ON FUNCTION public.record_ad_chat(text, text, text, text, text, text, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_ad_chat(text, text, text, text, text, text, timestamptz) TO anon, authenticated;

SELECT 'update-0118 is installed' AS result;
