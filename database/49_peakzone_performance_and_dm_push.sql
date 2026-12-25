-- PEAKZONE SQL49: community feed aggregation, faster first paint, and private-message Web Push support.
-- Additive/idempotent migration. It preserves existing players, messages, posts and match history.
BEGIN;

CREATE INDEX IF NOT EXISTS idx_pz_community_comments_post_created
  ON public.pz_community_comments (post_id, created_at DESC, id DESC)
  WHERE is_deleted = false;

CREATE OR REPLACE FUNCTION public.pz_community_feed_stats(
  p_post_ids uuid[],
  p_profile_id uuid
)
RETURNS TABLE (
  post_id uuid,
  comment_count bigint,
  comments_preview jsonb,
  reaction_counts jsonb,
  my_reaction text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public','pg_temp'
AS $feed$
  WITH requested AS (
    SELECT DISTINCT unnest(COALESCE(p_post_ids, ARRAY[]::uuid[])) AS post_id
  ),
  comment_rows AS (
    SELECT c.post_id, c.id, c.profile_id, c.parent_comment_id, c.content, c.created_at,
      COALESCE(p.display_name, 'Thành viên') AS author_name,
      p.avatar_path,
      COUNT(*) OVER (PARTITION BY c.post_id) AS total_count,
      ROW_NUMBER() OVER (PARTITION BY c.post_id ORDER BY c.created_at DESC, c.id DESC) AS rn
    FROM public.pz_community_comments c
    LEFT JOIN public.pz_community_profile_public p ON p.id = c.profile_id
    WHERE c.post_id = ANY(COALESCE(p_post_ids, ARRAY[]::uuid[]))
      AND c.is_deleted = false
  ),
  comment_summary AS (
    SELECT cr.post_id,
      MAX(cr.total_count)::bigint AS comment_count,
      COALESCE(
        jsonb_agg(jsonb_build_object(
          'id', cr.id,
          'content', cr.content,
          'parent_comment_id', cr.parent_comment_id,
          'created_at', cr.created_at,
          'author_name', cr.author_name,
          'avatar_path', cr.avatar_path
        ) ORDER BY cr.created_at ASC, cr.id ASC) FILTER (WHERE cr.rn <= 2),
        '[]'::jsonb
      ) AS comments_preview
    FROM comment_rows cr
    GROUP BY cr.post_id
  ),
  reaction_summary AS (
    SELECT r.post_id,
      jsonb_object_agg(r.reaction, r.reaction_count) AS reaction_counts
    FROM (
      SELECT x.post_id, x.reaction, COUNT(*)::integer AS reaction_count
      FROM public.pz_community_reactions x
      WHERE x.post_id = ANY(COALESCE(p_post_ids, ARRAY[]::uuid[]))
      GROUP BY x.post_id, x.reaction
    ) r
    GROUP BY r.post_id
  ),
  own_reaction AS (
    SELECT x.post_id, x.reaction
    FROM public.pz_community_reactions x
    WHERE x.post_id = ANY(COALESCE(p_post_ids, ARRAY[]::uuid[]))
      AND x.profile_id = p_profile_id
  )
  SELECT req.post_id,
    COALESCE(cs.comment_count, 0)::bigint,
    COALESCE(cs.comments_preview, '[]'::jsonb),
    COALESCE(rs.reaction_counts, '{}'::jsonb),
    own.reaction::text
  FROM requested req
  LEFT JOIN comment_summary cs ON cs.post_id = req.post_id
  LEFT JOIN reaction_summary rs ON rs.post_id = req.post_id
  LEFT JOIN own_reaction own ON own.post_id = req.post_id;
$feed$;

REVOKE ALL ON FUNCTION public.pz_community_feed_stats(uuid[], uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pz_community_feed_stats(uuid[], uuid) TO service_role;

CREATE TABLE IF NOT EXISTS public.pz_chat_push_deliveries (
  event_id bigint PRIMARY KEY,
  court_code text NOT NULL,
  recipient_phone text NOT NULL,
  status text NOT NULL DEFAULT 'sending' CHECK (status IN ('sending','sent','failed')),
  sent_count integer NOT NULL DEFAULT 0,
  failed_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.pz_chat_push_deliveries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.pz_chat_push_deliveries FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.pz_chat_push_deliveries TO service_role;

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
  v_event_id bigint;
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
       WHERE id=v_direct_id AND court_code=m.court_code AND room_code=m.room_code; -- allow a member who has left the room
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
  VALUES(m.court_code,m.room_code,m.id,p_event,pay)
  RETURNING id INTO v_event_id;
  UPDATE public.pz_lobby_members SET last_seen=now() WHERE id=m.id;
  RETURN jsonb_build_object('status','ok','eventId',v_event_id,'payload',pay || jsonb_build_object('eventId',v_event_id));
END;
$f$;

COMMIT;
