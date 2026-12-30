-- Serialize seat changes per event and prevent duplicate registrations.
-- This migration intentionally does not change existing RLS policies.

DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM public.registrations
        GROUP BY user_id, event_id
        HAVING count(*) > 1
    ) THEN
        RAISE EXCEPTION 'Duplicate user/event registrations exist. Resolve them before applying this migration.';
    END IF;
END;
$$;

CREATE UNIQUE INDEX IF NOT EXISTS registrations_user_event_unique
    ON public.registrations (user_id, event_id);

CREATE OR REPLACE FUNCTION public.campusconnect_register(
    p_user_id uuid,
    p_event_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_event public.events%ROWTYPE;
    v_registration public.registrations%ROWTYPE;
    v_registered_count bigint;
BEGIN
    PERFORM pg_advisory_xact_lock(hashtextextended(p_event_id::text, 0));
    SELECT * INTO v_event
    FROM public.events
    WHERE id = p_event_id
    ;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'EVENT_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    IF lower(trim(coalesce(v_event.status, ''))) IN
        ('closed', 'cancelled', 'canceled', 'completed', 'full') THEN
        RAISE EXCEPTION 'EVENT_CLOSED' USING ERRCODE = 'P0001';
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.registrations
        WHERE user_id = p_user_id AND event_id = p_event_id
    ) THEN
        RAISE EXCEPTION 'ALREADY_REGISTERED' USING ERRCODE = '23505';
    END IF;

    SELECT count(*) INTO v_registered_count
    FROM public.registrations
    WHERE event_id = p_event_id;

    IF v_event.capacity IS NOT NULL AND v_registered_count >= v_event.capacity THEN
        RAISE EXCEPTION 'EVENT_FULL' USING ERRCODE = 'P0001';
    END IF;

    INSERT INTO public.registrations (user_id, event_id)
    VALUES (p_user_id, p_event_id)
    RETURNING * INTO v_registration;

    RETURN to_jsonb(v_registration);
END;
$$;

CREATE OR REPLACE FUNCTION public.campusconnect_unregister(
    p_user_id uuid,
    p_event_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_registration public.registrations%ROWTYPE;
BEGIN
    PERFORM pg_advisory_xact_lock(hashtextextended(p_event_id::text, 0));
    PERFORM 1 FROM public.events WHERE id = p_event_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'EVENT_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    DELETE FROM public.registrations
    WHERE user_id = p_user_id AND event_id = p_event_id
    RETURNING * INTO v_registration;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'REGISTRATION_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    RETURN to_jsonb(v_registration);
END;
$$;

CREATE OR REPLACE FUNCTION public.campusconnect_update_event(
    p_event_id uuid,
    p_title text DEFAULT NULL,
    p_capacity integer DEFAULT NULL,
    p_status text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_event public.events%ROWTYPE;
    v_registration_count bigint;
    v_capacity integer;
BEGIN
    PERFORM pg_advisory_xact_lock(hashtextextended(p_event_id::text, 0));
    SELECT * INTO v_event
    FROM public.events
    WHERE id = p_event_id
    ;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'EVENT_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    v_capacity := coalesce(p_capacity, v_event.capacity);
    IF v_capacity IS NOT NULL AND v_capacity < 1 THEN
        RAISE EXCEPTION 'CAPACITY_MUST_BE_POSITIVE' USING ERRCODE = 'P0001';
    END IF;

    SELECT count(*) INTO v_registration_count
    FROM public.registrations
    WHERE event_id = p_event_id;

    IF v_capacity IS NOT NULL AND v_capacity < v_registration_count THEN
        RAISE EXCEPTION 'CAPACITY_BELOW_CURRENT_REGISTRATIONS' USING ERRCODE = 'P0001';
    END IF;

    UPDATE public.events
    SET title = coalesce(nullif(trim(p_title), ''), title),
        capacity = v_capacity,
        status = coalesce(nullif(lower(trim(p_status)), ''), status)
    WHERE id = p_event_id
    RETURNING * INTO v_event;

    RETURN to_jsonb(v_event);
END;
$$;

CREATE OR REPLACE FUNCTION public.campusconnect_delete_event(p_event_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
    PERFORM pg_advisory_xact_lock(hashtextextended(p_event_id::text, 0));
    PERFORM 1 FROM public.events WHERE id = p_event_id;
    IF NOT FOUND THEN
        RETURN false;
    END IF;

    DELETE FROM public.registrations WHERE event_id = p_event_id;
    DELETE FROM public.events WHERE id = p_event_id;
    RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.campusconnect_register(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.campusconnect_unregister(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.campusconnect_update_event(uuid, text, integer, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.campusconnect_delete_event(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.campusconnect_register(uuid, uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.campusconnect_unregister(uuid, uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.campusconnect_update_event(uuid, text, integer, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.campusconnect_delete_event(uuid) TO anon, authenticated;
