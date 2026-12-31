-- Apply after the diary migrations. Anonymous messages require owner moderation.
begin;

-- A successful unlock also permits comments for one hour, even on text-only
-- articles. Keep the existing 5-minute photo grants completely separate.
create table diary_private.comment_tickets (
  digest bytea primary key,
  post_id uuid not null references diary_private.post_passwords(post_id) on delete cascade,
  version integer not null,
  expires_at timestamptz not null
);
create index comment_tickets_post on diary_private.comment_tickets(post_id);
create index comment_tickets_expiry on diary_private.comment_tickets(expires_at);
alter table diary_private.comment_tickets enable row level security;
revoke all on diary_private.comment_tickets from public,anon,authenticated;

create function diary_private.unlock_with_comments(p_id uuid,p_password text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  result jsonb := diary_private.unlock_post(p_id,p_password);
begin
  if result ? 'ticket' then
    delete from diary_private.comment_tickets where expires_at <= now();
    insert into diary_private.comment_tickets(digest,post_id,version,expires_at)
      values(extensions.digest(result->>'ticket','sha256'),p_id,
        (result->'post'->>'version')::integer,clock_timestamp()+interval '1 hour');
  end if;
  return result;
end;
$$;
create or replace function public.diary_unlock(p_id uuid,p_password text) returns jsonb
language sql volatile security invoker set search_path = '' as $$
  select diary_private.unlock_with_comments(p_id,p_password)
$$;

create table diary_private.guestbook (
  id uuid primary key default gen_random_uuid(),
  post_id uuid references public.diary_posts(id) on delete cascade,
  nickname text not null check (char_length(nickname) between 1 and 24),
  body text not null check (char_length(body) between 1 and 500),
  created_at timestamptz not null default clock_timestamp(),
  -- NULL means pending. Approval is specific to the visibility at review time.
  approved_for text,
  reply text check (char_length(reply) between 1 and 500)
);
create index guestbook_by_post on diary_private.guestbook(post_id,approved_for,created_at desc,id desc);
create index guestbook_pending on diary_private.guestbook(created_at desc,id desc) where approved_for is null;
create index guestbook_recent on diary_private.guestbook(created_at desc);
alter table diary_private.guestbook enable row level security;
revoke all on diary_private.guestbook from public,anon,authenticated;

-- A password save temporarily goes through private. Compare only the final
-- visibility so that ordinary edits keep moderation decisions in place.
create function diary_private.review_on_visibility_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update diary_private.guestbook g set approved_for=null
    from public.diary_posts p
    where p.id=new.id and g.post_id=p.id and g.approved_for<>p.visibility;
  return null;
end;
$$;
create constraint trigger guestbook_visibility after update on public.diary_posts
  deferrable initially deferred for each row
  when (old.visibility is distinct from new.visibility)
  execute function diary_private.review_on_visibility_change();

-- Definer functions must enforce the diary's read policy explicitly. Lock the
-- post for the duration of a request to serialize writes with access changes.
create function diary_private.guestbook_scope(p_post_id uuid,p_ticket text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  scope text;
  revision integer;
begin
  if p_post_id is null then return 'board'; end if;
  select visibility,version into scope,revision
    from public.diary_posts where id=p_post_id for share;
  if found and (scope='public' or diary_private.is_owner()
      or (scope='shared' and diary_private.invited(p_post_id))
      or (scope='password' and length(p_ticket)=64 and exists (
        select 1 from diary_private.comment_tickets
        where digest=extensions.digest(p_ticket,'sha256') and post_id=p_post_id
          and version=revision and expires_at>clock_timestamp()
      ))) then
    return scope;
  end if;
  raise exception 'post_unavailable' using errcode = 'GB005';
end;
$$;

-- Handle Unicode spaces and invisible-only input consistently across database locales.
create function diary_private.guestbook_trim(value text) returns text
language sql immutable strict security invoker set search_path = '' as $$
  select btrim(value, E' \t\n\r\f' || chr(11) ||
    U&'\0085\00a0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200a\200b\200c\200d\2028\2029\202f\205f\2060\3000\feff')
$$;

create function diary_private.guestbook_submit(p_nickname text,p_body text,p_post_id uuid,p_ticket text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  nick text := diary_private.guestbook_trim(p_nickname);
  content text := diary_private.guestbook_trim(p_body);
  cutoff timestamptz;
  duplicates boolean;
  per_minute integer;
  per_hour integer;
begin
  if nick is null or char_length(nick) not between 1 and 24
     or nick ~ U&'[[:cntrl:]\200b-\200f\2028-\202e\2060-\206f\feff]'
     or content is null or char_length(content) not between 1 and 500 then
    raise exception 'invalid_message' using errcode = '22023';
  end if;
  if regexp_replace(lower(normalize(nick,NFKC)), '[[:space:][:punct:]]', '', 'g')
      ~ '(sinccy|站主|站长|博主|管理员|作者|admin|owner|webmaster)' then
    raise exception 'reserved_nickname' using errcode = 'GB001';
  end if;

  -- Serialize quota checks and insertion. Limits are site-wide, without storing
  -- IP addresses, browser identifiers or account details alongside messages.
  perform diary_private.guestbook_scope(p_post_id,p_ticket);
  perform pg_advisory_xact_lock(20261231,2);
  cutoff := clock_timestamp();
  select bool_or(created_at > cutoff - interval '10 minutes'
                 and post_id is not distinct from p_post_id and lower(nickname) = lower(nick) and body = content),
         count(*) filter (where created_at > cutoff - interval '1 minute'),
         count(*)
    into duplicates, per_minute, per_hour
    from diary_private.guestbook where created_at > cutoff - interval '1 hour';
  if duplicates then
    raise exception 'duplicate_message' using errcode = 'GB002';
  end if;
  if per_minute >= 12 or per_hour >= 100 then
    raise exception 'message_rate_limit' using errcode = 'GB003';
  end if;
  if exists (select 1 from diary_private.guestbook where approved_for is null offset 199) then
    raise exception 'moderation_queue_full' using errcode = 'GB004';
  end if;
  insert into diary_private.guestbook(nickname,body,post_id) values (nick,content,p_post_id);
end;
$$;

create function diary_private.guestbook_list(p_pending boolean,p_offset integer,p_post_id uuid,p_ticket text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  scope text;
begin
  if p_pending is null or p_offset is null or p_offset < 0 then
    raise exception 'invalid_page' using errcode = '22023';
  end if;
  if p_pending and not diary_private.is_owner() then
    raise exception 'owner_only' using errcode = '42501';
  end if;
  scope := diary_private.guestbook_scope(p_post_id,p_ticket);
  return (
    select coalesce(jsonb_agg(m order by m.created_at desc,m.id desc),'[]'::jsonb)
    from (
      select id,nickname,body,created_at,reply from diary_private.guestbook
      where post_id is not distinct from p_post_id
        and approved_for is not distinct from (case when not p_pending then scope end)
      order by created_at desc,id desc limit 21 offset p_offset
    ) m
  );
end;
$$;

create function diary_private.guestbook_pending(p_offset integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not diary_private.is_owner() then
    raise exception 'owner_only' using errcode = '42501';
  end if;
  if p_offset is null or p_offset < 0 then
    raise exception 'invalid_page' using errcode = '22023';
  end if;
  return (
    select coalesce(jsonb_agg(m order by m.created_at desc,m.id desc),'[]'::jsonb)
    from (
      select g.id,g.nickname,g.body,g.created_at,g.reply,g.post_id,p.title as post_title
        from diary_private.guestbook g left join public.diary_posts p on p.id=g.post_id
        where g.approved_for is null
        order by g.created_at desc,g.id desc limit 21 offset p_offset
    ) m
  );
end;
$$;

create function diary_private.guestbook_manage(p_id uuid,p_action text,p_reply text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  response text;
  approval text;
begin
  if not diary_private.is_owner() then
    raise exception 'owner_only' using errcode = '42501';
  end if;
  if p_action in ('approve','hide') then
    if p_action='approve' then
      select diary_private.guestbook_scope(post_id,null) into approval
        from diary_private.guestbook where id=p_id;
    end if;
    update diary_private.guestbook set approved_for=approval where id=p_id;
  elsif p_action = 'delete' then
    delete from diary_private.guestbook where id=p_id;
  elsif p_action = 'reply' then
    response := diary_private.guestbook_trim(p_reply);
    if p_reply is null or (p_reply <> '' and char_length(response) not between 1 and 500) then
      raise exception 'invalid_reply' using errcode = '22023';
    end if;
    update diary_private.guestbook set reply=nullif(response,'') where id=p_id;
  else
    raise exception 'invalid_action' using errcode = '22023';
  end if;
  if not found then
    raise exception 'message_not_found' using errcode = 'P0002';
  end if;
end;
$$;

create function public.guestbook_submit(p_nickname text,p_body text,p_post_id uuid default null,p_ticket text default null) returns void
language sql security invoker set search_path = '' as $$
  select diary_private.guestbook_submit(p_nickname,p_body,p_post_id,p_ticket)
$$;
create function public.guestbook_list(p_pending boolean,p_offset integer,p_post_id uuid default null,p_ticket text default null) returns jsonb
language sql security invoker set search_path = '' as $$
  select diary_private.guestbook_list(p_pending,p_offset,p_post_id,p_ticket)
$$;
create function public.guestbook_pending(p_offset integer) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select diary_private.guestbook_pending(p_offset)
$$;
create function public.guestbook_manage(p_id uuid,p_action text,p_reply text) returns void
language sql security invoker set search_path = '' as $$
  select diary_private.guestbook_manage(p_id,p_action,p_reply)
$$;

revoke all on function diary_private.guestbook_trim(text),
  diary_private.unlock_with_comments(uuid,text), diary_private.unlock_post(uuid,text),
  diary_private.review_on_visibility_change(), diary_private.guestbook_scope(uuid,text),
  diary_private.guestbook_submit(text,text,uuid,text), diary_private.guestbook_list(boolean,integer,uuid,text),
  diary_private.guestbook_pending(integer), diary_private.guestbook_manage(uuid,text,text),
  public.guestbook_submit(text,text,uuid,text), public.guestbook_list(boolean,integer,uuid,text),
  public.guestbook_pending(integer), public.guestbook_manage(uuid,text,text)
  from public,anon,authenticated;
grant execute on function diary_private.unlock_with_comments(uuid,text),
  diary_private.guestbook_submit(text,text,uuid,text), diary_private.guestbook_list(boolean,integer,uuid,text),
  public.guestbook_submit(text,text,uuid,text), public.guestbook_list(boolean,integer,uuid,text) to anon,authenticated;
grant execute on function diary_private.guestbook_manage(uuid,text,text),
  diary_private.guestbook_pending(integer), public.guestbook_manage(uuid,text,text),
  public.guestbook_pending(integer) to authenticated;

notify pgrst,'reload schema';
commit;
