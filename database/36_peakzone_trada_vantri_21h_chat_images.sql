-- PEAKZONE SQL36: Trà đá Vân Trì after 21:00, chat images, timestamps and sender-only recall.
-- Apply AFTER the existing lobby migrations SQL21, SQL26 and SQL27; it supersedes the old SQL34/SQL35 cutoff behavior.
-- At/after 21:00 the xé vé queue is stopped, but the lounge, chat, voice and calls remain available.
BEGIN;

CREATE OR REPLACE FUNCTION public.pz_lobby_is_after_21h_vn()
RETURNS boolean LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path TO 'pg_catalog' AS $f$
  SELECT ((clock_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh')::time >= time '21:00');
$f$;

-- Backward compatibility for older frontend/database routines using the old helper name.
CREATE OR REPLACE FUNCTION public.pz_lobby_is_after_23h_vn()
RETURNS boolean LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path TO 'pg_catalog' AS $f$
  SELECT public.pz_lobby_is_after_21h_vn();
$f$;

-- Base join: after 21:00 still grants a social-lounge token, but bypasses xé vé capacity.
CREATE OR REPLACE FUNCTION public.pz_lobby_join(
 p_court text,p_room text,p_phone text,p_name text,p_session_id uuid
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp' AS $f$
DECLARE
 c text:=upper(trim(coalesce(p_court,''))); rcode text:=upper(trim(coalesce(p_room,'')));
 ph text:=regexp_replace(coalesce(p_phone,''),'[^0-9]','','g'); gh public.guest_sessions%ROWTYPE;
 roomj jsonb; slots integer:=20; used integer; tok text; mid uuid; nm text:=left(trim(coalesce(p_name,'Khách')),60);
 social boolean:=public.pz_lobby_is_after_21h_vn();
BEGIN
 IF c='' OR rcode='' OR length(ph)<9 OR length(ph)>15 OR p_session_id IS NULL THEN RETURN jsonb_build_object('status','bad_phone'); END IF;
 SELECT * INTO gh FROM public.guest_sessions WHERE id=p_session_id FOR UPDATE;
 IF NOT FOUND OR gh.status<>'active' OR gh.expires_at IS NULL OR gh.expires_at<=now()
    OR upper(trim(gh.court_code))<>c OR upper(trim(gh.room_code))<>rcode THEN RETURN jsonb_build_object('status','no_room'); END IF;
 IF gh.phone_hash IS NULL OR gh.phone_hash<>encode(extensions.digest(convert_to('peakzone:phone:'||ph,'UTF8'),'sha256'),'hex') THEN
   RETURN jsonb_build_object('status','bad_phone'); END IF;
 SELECT r INTO roomj FROM public.peakzone_state s CROSS JOIN LATERAL jsonb_array_elements(
   CASE WHEN jsonb_typeof(s.data->'rooms')='array' THEN s.data->'rooms' ELSE '[]'::jsonb END) r
  WHERE upper(trim(s.court_code))=c AND upper(trim(r->>'code'))=rcode LIMIT 1;
 IF roomj IS NULL THEN RETURN jsonb_build_object('status','no_room'); END IF;
 IF coalesce(roomj->>'locked','false')='true' THEN RETURN jsonb_build_object('status','locked'); END IF;
 IF coalesce(roomj->'kicked'->>ph,'false')='true' THEN RETURN jsonb_build_object('status','kicked'); END IF;
 IF NOT social THEN
   BEGIN slots:=greatest(1,least(200,coalesce(nullif(roomj->>'maxSlots','')::integer,20))); EXCEPTION WHEN others THEN slots:=20; END;
   SELECT count(*) INTO used FROM public.pz_lobby_members WHERE court_code=c AND room_code=rcode AND left_at IS NULL
     AND last_seen>now()-interval '3 minutes' AND session_id<>p_session_id;
   IF used>=slots THEN RETURN jsonb_build_object('status','full'); END IF;
 END IF;
 tok:=encode(extensions.gen_random_bytes(32),'hex');
 INSERT INTO public.pz_lobby_members(session_id,court_code,room_code,phone,display_name,token_hash,ready,joined_at,last_seen,left_at,time_slots)
 VALUES(p_session_id,c,rcode,ph,coalesce(nullif(nm,''),'Khách'),encode(extensions.digest(convert_to(tok,'UTF8'),'sha256'),'hex'),false,now(),now(),NULL,'[]'::jsonb)
 ON CONFLICT(session_id) DO UPDATE SET court_code=EXCLUDED.court_code,room_code=EXCLUDED.room_code,phone=EXCLUDED.phone,
 display_name=EXCLUDED.display_name,token_hash=EXCLUDED.token_hash,ready=false,joined_at=now(),last_seen=now(),left_at=NULL,time_slots='[]'::jsonb
 RETURNING id INTO mid;
 RETURN jsonb_build_object('status','ok','token',tok,'id',mid,'ready',false,'social',social);
END;$f$;

-- Check-in wrapper: empty time slots are allowed only in social mode.
CREATE OR REPLACE FUNCTION public.pz_lobby_join(
 p_court text,p_room text,p_phone text,p_name text,p_session_id uuid,p_time_slots jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp' AS $f$
DECLARE result jsonb; tok text; slots_count integer; social boolean:=public.pz_lobby_is_after_21h_vn();
BEGIN
 IF jsonb_typeof(p_time_slots) IS DISTINCT FROM 'array' THEN RETURN jsonb_build_object('status','invalid_time_slots'); END IF;
 IF NOT social THEN
   slots_count:=jsonb_array_length(p_time_slots);
   IF slots_count<1 OR slots_count>24
     OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_time_slots) AS t(v) WHERE jsonb_typeof(v)<>'string'
       OR length(v #>> '{}')>32 OR (v #>> '{}') !~ '^([01][0-9]|2[0-3]):[0-5][0-9] - ([01][0-9]|2[0-3]):[0-5][0-9]$')
     OR (SELECT count(DISTINCT v #>> '{}') FROM jsonb_array_elements(p_time_slots) AS t(v))<>slots_count THEN
     RETURN jsonb_build_object('status','invalid_time_slots');
   END IF;
 END IF;
 result:=public.pz_lobby_join(p_court,p_room,p_phone,p_name,p_session_id);
 IF result->>'status'<>'ok' THEN RETURN result; END IF;
 tok:=result->>'token';
 UPDATE public.pz_lobby_members SET time_slots=CASE WHEN social THEN '[]'::jsonb ELSE p_time_slots END,
   ready=false,last_seen=now()
 WHERE session_id=p_session_id AND token_hash=encode(extensions.digest(convert_to(tok,'UTF8'),'sha256'),'hex') AND left_at IS NULL;
 RETURN result||jsonb_build_object('time_slots',CASE WHEN social THEN '[]'::jsonb ELSE p_time_slots END,'social',social);
END;$f$;

-- Keep social members online after 21:00; only clear their xé vé ready state.
CREATE OR REPLACE FUNCTION public.pz_lobby_ping(p_token text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp' AS $f$
DECLARE hsh text; m public.pz_lobby_members%ROWTYPE; social boolean:=public.pz_lobby_is_after_21h_vn();
BEGIN
 hsh:=encode(extensions.digest(convert_to(coalesce(p_token,''),'UTF8'),'sha256'),'hex');
 SELECT * INTO m FROM public.pz_lobby_members WHERE token_hash=hsh AND left_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','gone'); END IF;
 IF NOT EXISTS(SELECT 1 FROM public.guest_sessions g WHERE g.id=m.session_id AND g.status='active' AND g.expires_at>now()
   AND g.court_code=m.court_code AND g.room_code=m.room_code) THEN
   UPDATE public.pz_lobby_members SET left_at=now(),ready=false,last_seen=now() WHERE id=m.id;
   RETURN jsonb_build_object('status','gone');
 END IF;
 UPDATE public.pz_lobby_members SET ready=CASE WHEN social THEN false ELSE ready END,last_seen=now() WHERE id=m.id;
 RETURN jsonb_build_object('status','ok','ready',CASE WHEN social THEN false ELSE m.ready END,'social',social);
END;$f$;

-- Never allow xé vé ready or time-slot edits after 21:00, but do not eject the member.
CREATE OR REPLACE FUNCTION public.pz_lobby_ready(p_token text,p_ready boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp' AS $f$
DECLARE hsh text; mid uuid;
BEGIN
 hsh:=encode(extensions.digest(convert_to(coalesce(p_token,''),'UTF8'),'sha256'),'hex');
 IF public.pz_lobby_is_after_21h_vn() THEN
   UPDATE public.pz_lobby_members SET ready=false,last_seen=now() WHERE token_hash=hsh AND left_at IS NULL;
   RETURN jsonb_build_object('status','closed','social',true,'ready',false);
 END IF;
 UPDATE public.pz_lobby_members m SET ready=coalesce(p_ready,false),last_seen=now()
  WHERE m.token_hash=hsh AND m.left_at IS NULL AND m.last_seen>now()-interval '3 minutes'
  AND EXISTS(SELECT 1 FROM public.guest_sessions g WHERE g.id=m.session_id AND g.status='active' AND g.expires_at>now()
    AND g.court_code=m.court_code AND g.room_code=m.room_code) RETURNING m.id INTO mid;
 IF mid IS NULL THEN RETURN jsonb_build_object('status','gone'); END IF;
 RETURN jsonb_build_object('status','ok');
END;$f$;

CREATE OR REPLACE FUNCTION public.pz_lobby_set_time_slots(p_token text,p_time_slots jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp' AS $f$
DECLARE hsh text; slots_count integer; mid uuid;
BEGIN
 hsh:=encode(extensions.digest(convert_to(coalesce(p_token,''),'UTF8'),'sha256'),'hex');
 IF public.pz_lobby_is_after_21h_vn() THEN
   UPDATE public.pz_lobby_members SET ready=false,last_seen=now() WHERE token_hash=hsh AND left_at IS NULL;
   RETURN jsonb_build_object('status','closed','social',true);
 END IF;
 IF jsonb_typeof(p_time_slots) IS DISTINCT FROM 'array' THEN RETURN jsonb_build_object('status','invalid_time_slots'); END IF;
 slots_count:=jsonb_array_length(p_time_slots);
 IF slots_count<1 OR slots_count>24
   OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_time_slots) AS t(v) WHERE jsonb_typeof(v)<>'string'
     OR length(v #>> '{}')>32 OR (v #>> '{}') !~ '^([01][0-9]|2[0-3]):[0-5][0-9] - ([01][0-9]|2[0-3]):[0-5][0-9]$')
   OR (SELECT count(DISTINCT v #>> '{}') FROM jsonb_array_elements(p_time_slots) AS t(v))<>slots_count THEN
   RETURN jsonb_build_object('status','invalid_time_slots');
 END IF;
 UPDATE public.pz_lobby_members m SET time_slots=p_time_slots,last_seen=now()
  WHERE m.token_hash=hsh AND m.left_at IS NULL AND m.last_seen>now()-interval '3 minutes'
  AND EXISTS(SELECT 1 FROM public.guest_sessions g WHERE g.id=m.session_id AND g.status='active' AND g.expires_at>now()
    AND g.court_code=m.court_code AND g.room_code=m.room_code) RETURNING m.id INTO mid;
 IF mid IS NULL THEN RETURN jsonb_build_object('status','gone'); END IF;
 RETURN jsonb_build_object('status','ok');
END;$f$;

-- Chat: server timestamps, sender-only recall, legacy voice and chunked preview-before-send voice.
CREATE OR REPLACE FUNCTION public.pz_room_send(p_token text,p_event text,p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp' AS $f$
DECLARE hsh text; m public.pz_lobby_members%ROWTYPE; pay jsonb; v_kind text; v_id text; v_index integer; v_total integer;
        v_audio text; v_mime text; v_mid text; v_target text; v_target_event bigint; v_image text;
BEGIN
 IF p_event NOT IN('chat','rtc') OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object' THEN RETURN jsonb_build_object('status','invalid'); END IF;
 hsh:=encode(extensions.digest(convert_to(coalesce(p_token,''),'UTF8'),'sha256'),'hex');
 SELECT * INTO m FROM public.pz_lobby_members WHERE token_hash=hsh AND left_at IS NULL AND last_seen>now()-interval '3 minutes';
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM public.guest_sessions g WHERE g.id=m.session_id AND g.status='active' AND g.expires_at>now()
   AND g.court_code=m.court_code AND g.room_code=m.room_code) THEN RETURN jsonb_build_object('status','gone'); END IF;
 IF EXISTS(SELECT 1 FROM public.pz_lobby_mutes WHERE court_code=m.court_code AND room_code=m.room_code AND member_id=m.id AND muted) THEN RETURN jsonb_build_object('status','muted'); END IF;
 IF p_event='chat' THEN
  v_kind:=coalesce(p_payload->>'kind','text');
  IF v_kind='recall' THEN
   v_target:=left(coalesce(p_payload->>'targetMessageId',''),80);
   IF v_target='' THEN RETURN jsonb_build_object('status','invalid_recall'); END IF;
   SELECT id INTO v_target_event FROM public.pz_room_events
    WHERE court_code=m.court_code AND room_code=m.room_code AND member_id=m.id AND event_type='chat'
      AND payload->>'messageId'=v_target AND coalesce(payload->>'kind','text')<>'recall'
    ORDER BY id DESC LIMIT 1;
   IF v_target_event IS NULL THEN RETURN jsonb_build_object('status','recall_denied'); END IF;
   pay:=jsonb_build_object('from',m.id,'name',left(m.display_name,60),'kind','recall','targetMessageId',v_target,
     'messageId',gen_random_uuid()::text,'sentAt',clock_timestamp());
  ELSIF v_kind='voice_chunk' THEN
   v_id:=coalesce(p_payload->>'voiceId',''); v_audio:=coalesce(p_payload->>'audio',''); v_mime:=coalesce(p_payload->>'mime','audio/webm');
   BEGIN v_index:=(p_payload->>'index')::integer; v_total:=(p_payload->>'total')::integer; EXCEPTION WHEN others THEN RETURN jsonb_build_object('status','invalid_voice_index'); END;
   IF v_id !~ '^[A-Za-z0-9_-]{8,80}$' OR v_total IS NULL OR v_index IS NULL OR v_total<1 OR v_total>50000 OR v_index<0 OR v_index>=v_total
     OR length(v_audio)<1 OR length(v_audio)>450000 OR v_audio NOT LIKE 'data:audio/%' OR v_mime NOT LIKE 'audio/%' OR length(v_mime)>80 THEN
     RETURN jsonb_build_object('status','invalid_voice_chunk'); END IF;
   pay:=jsonb_build_object('from',m.id,'name',left(m.display_name,60),'kind','voice_chunk','voiceId',v_id,'index',v_index,'total',v_total,'mime',v_mime,'audio',v_audio);
  ELSIF v_kind='voice_done' THEN
   v_id:=coalesce(p_payload->>'voiceId','');
   BEGIN v_total:=(p_payload->>'total')::integer; EXCEPTION WHEN others THEN RETURN jsonb_build_object('status','invalid_voice_total'); END;
   IF v_id !~ '^[A-Za-z0-9_-]{8,80}$' OR v_total IS NULL OR v_total<1 OR v_total>50000 THEN RETURN jsonb_build_object('status','invalid_voice_done'); END IF;
   pay:=jsonb_build_object('from',m.id,'name',left(m.display_name,60),'kind','voice_done','voiceId',v_id,'total',v_total,
     'mime',coalesce(p_payload->>'mime','audio/webm'),'messageId',gen_random_uuid()::text,'sentAt',clock_timestamp());
  ELSIF v_kind='voice' AND length(coalesce(p_payload->>'audio','')) BETWEEN 1 AND 500000 AND coalesce(p_payload->>'audio','') LIKE 'data:audio/%' THEN
   pay:=jsonb_build_object('from',m.id,'name',left(m.display_name,60),'audio',p_payload->>'audio','kind','voice',
     'messageId',gen_random_uuid()::text,'sentAt',clock_timestamp());
  ELSIF v_kind='image' THEN
   v_image:=coalesce(p_payload->>'imageData',''); v_mime:=coalesce(p_payload->>'mime','');
   IF v_mime NOT IN ('image/webp','image/jpeg','image/png')
      OR v_image !~ '^data:image/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+'
      OR length(v_image)<100 OR length(v_image)>380000 THEN
     RETURN jsonb_build_object('status','invalid_image');
   END IF;
   pay:=jsonb_build_object('from',m.id,'name',left(m.display_name,60),'kind','image','mime',v_mime,
     'imageData',v_image,'messageId',gen_random_uuid()::text,'sentAt',clock_timestamp());
  ELSE
   v_mid:=gen_random_uuid()::text;
   pay:=jsonb_build_object('from',m.id,'name',left(m.display_name,60),'text',left(coalesce(p_payload->>'text',''),500),
     'kind','text','messageId',v_mid,'sentAt',clock_timestamp());
  END IF;
 ELSE pay:=p_payload||jsonb_build_object('from',m.id,'name',left(m.display_name,60)); END IF;
 INSERT INTO public.pz_room_events(court_code,room_code,member_id,event_type,payload) VALUES(m.court_code,m.room_code,m.id,p_event,pay);
 UPDATE public.pz_lobby_members SET last_seen=now() WHERE id=m.id;
 RETURN jsonb_build_object('status','ok');
END;$f$;

CREATE OR REPLACE FUNCTION public.pz_room_pull(p_token text,p_after bigint DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp' AS $f$
DECLARE hsh text; m public.pz_lobby_members%ROWTYPE; ev jsonb; mu jsonb; cur bigint;
BEGIN
 hsh:=encode(extensions.digest(convert_to(coalesce(p_token,''),'UTF8'),'sha256'),'hex');
 SELECT * INTO m FROM public.pz_lobby_members WHERE token_hash=hsh AND left_at IS NULL AND last_seen>now()-interval '3 minutes';
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM public.guest_sessions g WHERE g.id=m.session_id AND g.status='active' AND g.expires_at>now()
   AND g.court_code=m.court_code AND g.room_code=m.room_code) THEN
  RETURN jsonb_build_object('status','gone','cursor',coalesce(p_after,0),'muted','[]'::jsonb,'events','[]'::jsonb); END IF;
 SELECT coalesce(jsonb_agg(member_id::text),'[]'::jsonb) INTO mu FROM public.pz_lobby_mutes WHERE court_code=m.court_code AND room_code=m.room_code AND muted;
 SELECT coalesce(max(id),coalesce(p_after,0)) INTO cur FROM public.pz_room_events WHERE court_code=m.court_code AND room_code=m.room_code;
 SELECT coalesce(jsonb_agg(jsonb_build_object('event',event_type,'payload',payload||jsonb_build_object('sentAt',coalesce(payload->'sentAt',to_jsonb(created_at)))) ORDER BY id),'[]'::jsonb)
  INTO ev FROM public.pz_room_events WHERE court_code=m.court_code AND room_code=m.room_code AND id>coalesce(p_after,0);
 UPDATE public.pz_lobby_members SET last_seen=now() WHERE id=m.id;
 RETURN jsonb_build_object('status','ok','cursor',cur,'muted',mu,'events',ev);
END;$f$;

REVOKE ALL ON FUNCTION public.pz_lobby_is_after_21h_vn() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.pz_lobby_is_after_23h_vn() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.pz_lobby_join(text,text,text,text,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.pz_lobby_join(text,text,text,text,uuid,jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.pz_lobby_ping(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.pz_lobby_ready(text,boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.pz_lobby_set_time_slots(text,jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.pz_room_send(text,text,jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.pz_room_pull(text,bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pz_lobby_join(text,text,text,text,uuid) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pz_lobby_join(text,text,text,text,uuid,jsonb) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pz_lobby_ping(text) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pz_lobby_ready(text,boolean) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pz_lobby_set_time_slots(text,jsonb) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pz_room_send(text,text,jsonb) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pz_room_pull(text,bigint) TO anon,authenticated;

-- Hard server-side guard: even manual/client state sync cannot add a new court match after 21:00.
-- Existing matches may still be updated/finished; only newly added match IDs are blocked.
CREATE OR REPLACE FUNCTION public.pz_block_new_matches_after_21h_vn()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public','pg_temp'
AS $guard$
DECLARE has_new_match boolean := false;
BEGIN
  IF NOT public.pz_lobby_is_after_21h_vn() THEN RETURN NEW; END IF;
  SELECT EXISTS (
    SELECT 1
      FROM jsonb_array_elements(CASE WHEN jsonb_typeof(NEW.data->'matches')='array' THEN NEW.data->'matches' ELSE '[]'::jsonb END) AS n(match_row)
     WHERE NOT EXISTS (
       SELECT 1
         FROM jsonb_array_elements(CASE WHEN jsonb_typeof(OLD.data->'matches')='array' THEN OLD.data->'matches' ELSE '[]'::jsonb END) AS o(match_row)
        WHERE (o.match_row->>'id') = (n.match_row->>'id')
           OR (o.match_row = n.match_row)
     )
  ) INTO has_new_match;
  IF has_new_match THEN
    RAISE EXCEPTION 'Sau 21:00, PEAKZONE chỉ mở Trà đá Vân Trì và không nhận trận sân mới.' USING ERRCODE='P0001';
  END IF;
  RETURN NEW;
END;
$guard$;
DROP TRIGGER IF EXISTS pz_block_new_matches_after_21h_vn ON public.peakzone_state;
CREATE TRIGGER pz_block_new_matches_after_21h_vn
BEFORE UPDATE OF data ON public.peakzone_state
FOR EACH ROW EXECUTE FUNCTION public.pz_block_new_matches_after_21h_vn();
REVOKE ALL ON FUNCTION public.pz_block_new_matches_after_21h_vn() FROM PUBLIC;

NOTIFY pgrst,'reload schema';
COMMIT;

SELECT public.pz_lobby_is_after_21h_vn() AS social_lounge_mode_now;
