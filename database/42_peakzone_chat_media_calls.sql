-- PEAKZONE SQL42: mobile voice/video chat transport, direct-message isolation and RTC call invitations.
-- Apply AFTER SQL36 (chat/images/voice), SQL37 (TURN authorization) and SQL41 (chat polls).
-- No new tables are required; events continue to use public.pz_room_events.
BEGIN;

CREATE OR REPLACE FUNCTION public.pz_room_send(p_token text,p_event text,p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public','pg_temp'
AS $f$
DECLARE
  hsh text;
  m public.pz_lobby_members%ROWTYPE;
  target_m public.pz_lobby_members%ROWTYPE;
  target_ev public.pz_room_events%ROWTYPE;
  pay jsonb;
  v_kind text;
  v_id text;
  v_index integer;
  v_total integer;
  v_data text;
  v_mime text;
  v_mid text;
  v_target text;
  v_target_event bigint;
  v_direct_text text;
  v_direct_id uuid;
  v_reply text;
  v_emoji text;
  v_rtc_type text;
  v_read_through bigint;
BEGIN
  IF p_event NOT IN ('chat','rtc') OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object' THEN
    RETURN jsonb_build_object('status','invalid');
  END IF;
  hsh:=encode(extensions.digest(convert_to(coalesce(p_token,''),'UTF8'),'sha256'),'hex');
  SELECT * INTO m FROM public.pz_lobby_members
   WHERE token_hash=hsh AND left_at IS NULL AND last_seen>now()-interval '3 minutes';
  IF NOT FOUND OR NOT EXISTS(
    SELECT 1 FROM public.guest_sessions g
    WHERE g.id=m.session_id AND g.status='active' AND g.expires_at>now()
      AND g.court_code=m.court_code AND g.room_code=m.room_code
  ) THEN RETURN jsonb_build_object('status','gone'); END IF;
  IF EXISTS(
    SELECT 1 FROM public.pz_lobby_mutes
    WHERE court_code=m.court_code AND room_code=m.room_code AND member_id=m.id AND muted
  ) THEN RETURN jsonb_build_object('status','muted'); END IF;

  IF p_event='rtc' THEN
    v_rtc_type:=coalesce(p_payload->>'type','');
    IF v_rtc_type NOT IN ('hello','media-state','reject','bye','renegotiate','offer','answer','ice',
                          'call-invite','call-accept','call-reject','call-cancel') THEN
      RETURN jsonb_build_object('status','invalid_rtc');
    END IF;
    v_direct_text:=nullif(p_payload->>'to','');
    IF v_direct_text IS NOT NULL THEN
      BEGIN v_direct_id:=v_direct_text::uuid;
      EXCEPTION WHEN others THEN RETURN jsonb_build_object('status','invalid_recipient'); END;
      SELECT * INTO target_m FROM public.pz_lobby_members
       WHERE id=v_direct_id AND court_code=m.court_code AND room_code=m.room_code
         AND left_at IS NULL AND last_seen>now()-interval '3 minutes';
      IF NOT FOUND THEN RETURN jsonb_build_object('status','recipient_not_found'); END IF;
    END IF;
    pay:=p_payload || jsonb_build_object('from',m.id::text,'name',left(m.display_name,60),'sentAt',clock_timestamp());
  ELSE
    v_kind:=coalesce(p_payload->>'kind','text');
    v_direct_text:=nullif(p_payload->>'directTo','');
    v_reply:=nullif(left(coalesce(p_payload->>'replyToId',''),80),'');
    IF v_direct_text IS NOT NULL THEN
      BEGIN v_direct_id:=v_direct_text::uuid;
      EXCEPTION WHEN others THEN RETURN jsonb_build_object('status','invalid_recipient'); END;
      SELECT * INTO target_m FROM public.pz_lobby_members
       WHERE id=v_direct_id AND court_code=m.court_code AND room_code=m.room_code AND left_at IS NULL;
      IF NOT FOUND THEN RETURN jsonb_build_object('status','recipient_not_found'); END IF;
    END IF;

    IF v_kind='recall' THEN
      v_target:=left(coalesce(p_payload->>'targetMessageId',''),80);
      IF v_target='' THEN RETURN jsonb_build_object('status','invalid_recall'); END IF;
      SELECT * INTO target_ev FROM public.pz_room_events
       WHERE court_code=m.court_code AND room_code=m.room_code AND member_id=m.id AND event_type='chat'
         AND payload->>'messageId'=v_target AND coalesce(payload->>'kind','text') NOT IN ('recall','edit','pin')
       ORDER BY id DESC LIMIT 1;
      IF NOT FOUND THEN RETURN jsonb_build_object('status','recall_denied'); END IF;
      pay:=jsonb_strip_nulls(jsonb_build_object('from',m.id::text,'name',left(m.display_name,60),'kind','recall',
        'targetMessageId',v_target,'messageId',gen_random_uuid()::text,'sentAt',clock_timestamp(),
        'directTo',target_ev.payload->>'directTo'));

    ELSIF v_kind='voice_chunk' THEN
      v_id:=coalesce(p_payload->>'voiceId',''); v_data:=coalesce(p_payload->>'audio',''); v_mime:=coalesce(p_payload->>'mime','audio/webm');
      BEGIN v_index:=(p_payload->>'index')::integer; v_total:=(p_payload->>'total')::integer;
      EXCEPTION WHEN others THEN RETURN jsonb_build_object('status','invalid_voice_index'); END;
      IF v_id !~ '^[A-Za-z0-9_-]{8,80}$' OR v_total IS NULL OR v_index IS NULL OR v_total<1 OR v_total>240
        OR v_index<0 OR v_index>=v_total OR length(v_data)<1 OR length(v_data)>450000
        OR v_data !~ '^data:audio/[A-Za-z0-9.+-]+;base64,[A-Za-z0-9+/=]+$'
        OR v_mime !~ '^audio/[A-Za-z0-9.+-]+$' OR length(v_mime)>80 THEN
        RETURN jsonb_build_object('status','invalid_voice_chunk');
      END IF;
      pay:=jsonb_strip_nulls(jsonb_build_object('from',m.id::text,'name',left(m.display_name,60),'kind','voice_chunk',
        'voiceId',v_id,'index',v_index,'total',v_total,'mime',v_mime,'audio',v_data,
        'directTo',v_direct_text,'replyTo',v_reply));

    ELSIF v_kind='voice_done' THEN
      v_id:=coalesce(p_payload->>'voiceId','');
      BEGIN v_total:=(p_payload->>'total')::integer;
      EXCEPTION WHEN others THEN RETURN jsonb_build_object('status','invalid_voice_total'); END;
      v_mime:=coalesce(p_payload->>'mime','audio/webm');
      IF v_id !~ '^[A-Za-z0-9_-]{8,80}$' OR v_total IS NULL OR v_total<1 OR v_total>240
        OR v_mime !~ '^audio/[A-Za-z0-9.+-]+$' OR length(v_mime)>80 THEN
        RETURN jsonb_build_object('status','invalid_voice_done');
      END IF;
      pay:=jsonb_strip_nulls(jsonb_build_object('from',m.id::text,'name',left(m.display_name,60),'kind','voice_done',
        'voiceId',v_id,'total',v_total,'mime',v_mime,'messageId',gen_random_uuid()::text,
        'sentAt',clock_timestamp(),'directTo',v_direct_text,'replyTo',v_reply));

    ELSIF v_kind='video_chunk' THEN
      v_id:=coalesce(p_payload->>'videoId',''); v_data:=coalesce(p_payload->>'data',''); v_mime:=coalesce(p_payload->>'mime','');
      BEGIN v_index:=(p_payload->>'index')::integer; v_total:=(p_payload->>'total')::integer;
      EXCEPTION WHEN others THEN RETURN jsonb_build_object('status','invalid_video_index'); END;
      IF v_id !~ '^[A-Za-z0-9_-]{8,80}$' OR v_total IS NULL OR v_index IS NULL OR v_total<1 OR v_total>24
        OR v_index<0 OR v_index>=v_total OR v_mime NOT IN ('video/mp4','video/webm','video/quicktime')
        OR length(v_data)<1 OR length(v_data)>175000
        OR v_data !~ '^data:video/(mp4|webm|quicktime);base64,[A-Za-z0-9+/=]+$' THEN
        RETURN jsonb_build_object('status','invalid_video_chunk');
      END IF;
      pay:=jsonb_strip_nulls(jsonb_build_object('from',m.id::text,'name',left(m.display_name,60),'kind','video_chunk',
        'videoId',v_id,'index',v_index,'total',v_total,'mime',v_mime,'data',v_data,
        'directTo',v_direct_text,'replyTo',v_reply));

    ELSIF v_kind='video_done' THEN
      v_id:=coalesce(p_payload->>'videoId',''); v_mime:=coalesce(p_payload->>'mime','video/mp4');
      BEGIN v_total:=(p_payload->>'total')::integer;
      EXCEPTION WHEN others THEN RETURN jsonb_build_object('status','invalid_video_total'); END;
      IF v_id !~ '^[A-Za-z0-9_-]{8,80}$' OR v_total IS NULL OR v_total<1 OR v_total>24
        OR v_mime NOT IN ('video/mp4','video/webm','video/quicktime') THEN
        RETURN jsonb_build_object('status','invalid_video_done');
      END IF;
      pay:=jsonb_strip_nulls(jsonb_build_object('from',m.id::text,'name',left(m.display_name,60),'kind','video_done',
        'videoId',v_id,'total',v_total,'mime',v_mime,'messageId',gen_random_uuid()::text,
        'sentAt',clock_timestamp(),'directTo',v_direct_text,'replyTo',v_reply));

    ELSIF v_kind='image' THEN
      v_data:=coalesce(p_payload->>'imageData',''); v_mime:=coalesce(p_payload->>'mime','');
      IF v_mime NOT IN ('image/webp','image/jpeg','image/png')
        OR v_data !~ '^data:image/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$'
        OR length(v_data)<100 OR length(v_data)>380000 THEN
        RETURN jsonb_build_object('status','invalid_image');
      END IF;
      pay:=jsonb_strip_nulls(jsonb_build_object('from',m.id::text,'name',left(m.display_name,60),'kind','image',
        'mime',v_mime,'imageData',v_data,'messageId',gen_random_uuid()::text,'sentAt',clock_timestamp(),
        'directTo',v_direct_text,'replyTo',v_reply));

    ELSIF v_kind='reaction' THEN
      v_target:=left(coalesce(p_payload->>'targetMessageId',''),80); v_emoji:=left(coalesce(p_payload->>'emoji',''),16);
      IF v_target='' OR v_emoji='' THEN RETURN jsonb_build_object('status','invalid_reaction'); END IF;
      SELECT * INTO target_ev FROM public.pz_room_events
       WHERE court_code=m.court_code AND room_code=m.room_code AND event_type='chat' AND payload->>'messageId'=v_target
       ORDER BY id DESC LIMIT 1;
      IF NOT FOUND THEN RETURN jsonb_build_object('status','reaction_denied'); END IF;
      IF target_ev.payload ? 'directTo' AND target_ev.payload->>'directTo' IS NOT NULL
        AND target_ev.member_id<>m.id AND target_ev.payload->>'directTo'<>m.id::text THEN
        RETURN jsonb_build_object('status','reaction_denied');
      END IF;
      v_direct_text:=CASE WHEN target_ev.payload->>'directTo' IS NULL THEN NULL
        WHEN target_ev.member_id=m.id THEN target_ev.payload->>'directTo' ELSE target_ev.member_id::text END;
      pay:=jsonb_strip_nulls(jsonb_build_object('from',m.id::text,'name',left(m.display_name,60),'kind','reaction',
        'targetMessageId',v_target,'emoji',v_emoji,'messageId',gen_random_uuid()::text,'sentAt',clock_timestamp(),
        'directTo',v_direct_text));

    ELSIF v_kind='read' THEN
      BEGIN v_read_through:=greatest(0,coalesce((p_payload->>'readThroughEventId')::bigint,0));
      EXCEPTION WHEN others THEN RETURN jsonb_build_object('status','invalid_read'); END;
      IF v_direct_text IS NULL THEN RETURN jsonb_build_object('status','invalid_read'); END IF;
      pay:=jsonb_strip_nulls(jsonb_build_object('from',m.id::text,'name',left(m.display_name,60),'kind','read',
        'readThroughEventId',v_read_through,'messageId',gen_random_uuid()::text,'sentAt',clock_timestamp(),
        'directTo',v_direct_text));

    ELSIF v_kind='voice' AND length(coalesce(p_payload->>'audio','')) BETWEEN 1 AND 500000
      AND coalesce(p_payload->>'audio','') LIKE 'data:audio/%' THEN
      pay:=jsonb_strip_nulls(jsonb_build_object('from',m.id::text,'name',left(m.display_name,60),'audio',p_payload->>'audio',
        'kind','voice','messageId',gen_random_uuid()::text,'sentAt',clock_timestamp(),'directTo',v_direct_text,'replyTo',v_reply));

    ELSE
      v_mid:=gen_random_uuid()::text;
      v_data:=left(coalesce(p_payload->>'text',''),500);
      IF length(trim(v_data))=0 THEN RETURN jsonb_build_object('status','empty_message'); END IF;
      pay:=jsonb_strip_nulls(jsonb_build_object('from',m.id::text,'name',left(m.display_name,60),'text',v_data,
        'kind',CASE WHEN v_kind IN ('text','sticker') THEN v_kind ELSE 'text' END,
        'messageId',v_mid,'sentAt',clock_timestamp(),'directTo',v_direct_text,'replyTo',v_reply));
    END IF;
  END IF;

  INSERT INTO public.pz_room_events(court_code,room_code,member_id,event_type,payload)
  VALUES(m.court_code,m.room_code,m.id,p_event,pay);
  UPDATE public.pz_lobby_members SET last_seen=now() WHERE id=m.id;
  RETURN jsonb_build_object('status','ok');
END;
$f$;

-- Include the event sequence in the payload. The client uses it to deduplicate media,
-- mark private messages read and ignore stale RTC signalling.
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
 SELECT coalesce(jsonb_agg(jsonb_build_object('event',event_type,'payload',payload||jsonb_build_object(
   'eventId',id,'sentAt',coalesce(payload->'sentAt',to_jsonb(created_at)))) ORDER BY id),'[]'::jsonb)
  INTO ev FROM public.pz_room_events WHERE court_code=m.court_code AND room_code=m.room_code AND id>coalesce(p_after,0);
 UPDATE public.pz_lobby_members SET last_seen=now() WHERE id=m.id;
 RETURN jsonb_build_object('status','ok','cursor',cur,'muted',mu,'events',ev);
END;$f$;

-- Edit and pin RPC used by the existing chat UI (was missing from the shipped migrations).
CREATE OR REPLACE FUNCTION public.pz_room_message_action(
 p_token text,p_action text,p_message_id text,p_value text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp' AS $f$
DECLARE hsh text; m public.pz_lobby_members%ROWTYPE; target_ev public.pz_room_events%ROWTYPE;
        v_kind text; v_text text; v_direct text; v_action text; pay jsonb;
BEGIN
 hsh:=encode(extensions.digest(convert_to(coalesce(p_token,''),'UTF8'),'sha256'),'hex');
 SELECT * INTO m FROM public.pz_lobby_members WHERE token_hash=hsh AND left_at IS NULL AND last_seen>now()-interval '3 minutes';
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM public.guest_sessions g WHERE g.id=m.session_id AND g.status='active' AND g.expires_at>now()
   AND g.court_code=m.court_code AND g.room_code=m.room_code) THEN RETURN jsonb_build_object('status','gone'); END IF;
 IF EXISTS(SELECT 1 FROM public.pz_lobby_mutes WHERE court_code=m.court_code AND room_code=m.room_code AND member_id=m.id AND muted)
   THEN RETURN jsonb_build_object('status','muted'); END IF;
 v_action:=lower(coalesce(p_action,''));
 IF v_action NOT IN ('edit','pin') OR coalesce(p_message_id,'')='' THEN RETURN jsonb_build_object('status','invalid'); END IF;
 SELECT * INTO target_ev FROM public.pz_room_events
  WHERE court_code=m.court_code AND room_code=m.room_code AND event_type='chat' AND payload->>'messageId'=p_message_id
    AND coalesce(payload->>'kind','text') NOT IN ('edit','pin','recall','voice_chunk','voice_done','video_chunk','video_done')
  ORDER BY id DESC LIMIT 1;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','not_found'); END IF;
 v_kind:=coalesce(target_ev.payload->>'kind','text');
 IF v_action='edit' THEN
   IF target_ev.member_id<>m.id OR v_kind<>'text' OR coalesce(trim(p_value),'')='' OR length(p_value)>500 THEN
     RETURN jsonb_build_object('status','edit_denied'); END IF;
   pay:=jsonb_strip_nulls(jsonb_build_object('from',m.id::text,'name',left(m.display_name,60),'kind','edit',
     'targetMessageId',p_message_id,'text',p_value,'messageId',gen_random_uuid()::text,'sentAt',clock_timestamp(),
     'directTo',target_ev.payload->>'directTo'));
 ELSE
   IF p_value NOT IN ('true','false') THEN RETURN jsonb_build_object('status','invalid_pin'); END IF;
   IF target_ev.payload->>'directTo' IS NOT NULL AND target_ev.member_id<>m.id AND target_ev.payload->>'directTo'<>m.id::text
     THEN RETURN jsonb_build_object('status','action_denied'); END IF;
   v_direct:=CASE WHEN target_ev.payload->>'directTo' IS NULL THEN NULL
     WHEN target_ev.member_id=m.id THEN target_ev.payload->>'directTo' ELSE target_ev.member_id::text END;
   pay:=jsonb_strip_nulls(jsonb_build_object('from',m.id::text,'name',left(m.display_name,60),'kind','pin',
     'targetMessageId',p_message_id,'pinned',p_value='true','messageId',gen_random_uuid()::text,'sentAt',clock_timestamp(),
     'directTo',v_direct));
 END IF;
 INSERT INTO public.pz_room_events(court_code,room_code,member_id,event_type,payload)
 VALUES(m.court_code,m.room_code,m.id,'chat',pay);
 UPDATE public.pz_lobby_members SET last_seen=now() WHERE id=m.id;
 RETURN jsonb_build_object('status','ok');
END;$f$;

REVOKE ALL ON FUNCTION public.pz_room_send(text,text,jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.pz_room_pull(text,bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.pz_room_message_action(text,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pz_room_send(text,text,jsonb) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pz_room_pull(text,bigint) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pz_room_message_action(text,text,text,text) TO anon,authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
