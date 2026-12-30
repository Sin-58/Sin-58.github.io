-- Per-entry password access. Apply after 202612300001_diary.sql.
begin;
create extension if not exists pgcrypto with schema extensions;

alter table public.diary_posts drop constraint diary_posts_visibility_check;
alter table public.diary_posts add constraint diary_posts_visibility_check
  check (visibility in ('private','shared','password','public'));
-- Keep the original diary_read policy: password posts only appear in the
-- author's normal list, never in a visitor's feed or calendar.

create table diary_private.post_passwords (
  post_id uuid primary key references public.diary_posts(id) on delete cascade,
  password_hash text not null,
  failures integer not null default 0,
  retry_after timestamptz
);
create table diary_private.photo_tickets (
  digest bytea primary key,
  post_id uuid not null references diary_private.post_passwords(post_id) on delete cascade,
  version integer not null,
  expires_at timestamptz not null
);
create index diary_photo_ticket_post on diary_private.photo_tickets(post_id);
create index diary_photo_ticket_expiry on diary_private.photo_tickets(expires_at);
alter table diary_private.post_passwords enable row level security;
alter table diary_private.photo_tickets enable row level security;
revoke all on diary_private.post_passwords, diary_private.photo_tickets from public, anon, authenticated;

-- A change of visibility or version invalidates every issued ticket. Deleting
-- the article removes both the password and its tickets by cascade.
create function diary_private.invalidate_password() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.visibility <> 'password' then
    delete from diary_private.post_passwords where post_id = old.id;
  else
    delete from diary_private.photo_tickets where post_id = old.id;
  end if;
  return new;
end;
$$;
create trigger diary_reset_access after update on public.diary_posts for each row
  when (old.visibility = 'password') execute function diary_private.invalidate_password();

create function diary_private.save_password(
  p_id uuid, p_title text, p_body text, p_entry_date date,
  p_visibility text, p_images text[], p_readers text[], p_version integer, p_password text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  saved public.diary_posts%rowtype;
  verifier text;
begin
  if not diary_private.is_owner() then
    raise exception 'owner_only' using errcode = '42501';
  end if;
  if p_visibility is distinct from 'password' or cardinality(p_readers) is distinct from 0
     or p_password is null then
    raise exception 'invalid_entry' using errcode = '22023';
  end if;
  if p_password = '' then
    select k.password_hash into verifier
    from public.diary_posts p join diary_private.post_passwords k on k.post_id=p.id
    where p.id=p_id and p.visibility='password' and p.version=p_version for update of p;
    if verifier is null then
      if p_version > 0 then
        raise exception 'version_conflict' using errcode = '40001';
      end if;
      raise exception 'password_required' using errcode = '22023';
    end if;
  else
    if char_length(p_password) not between 8 and 64 or p_password !~ '[^[:space:]]' then
      raise exception 'invalid_read_password' using errcode = '22023';
    end if;
    -- A fixed-length printable input avoids bcrypt's byte limit for Unicode.
    verifier := extensions.crypt(encode(extensions.digest(convert_to(p_password,'UTF8'),'sha256'),'hex'),
                                 extensions.gen_salt('bf',11));
  end if;

  -- Reuse existing ownership, attachment, version and ACL checks. Both writes
  -- are in one transaction. No intermediate visibility is exposed.
  perform diary_private.save_post(p_id,p_title,p_body,p_entry_date,'private',p_images,p_readers,p_version);
  insert into diary_private.post_passwords(post_id,password_hash) values(p_id,verifier);
  update public.diary_posts set visibility='password' where id=p_id returning * into saved;
  return to_jsonb(saved);
end;
$$;

create function diary_private.unlock_post(p_id uuid,p_password text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  entry public.diary_posts%rowtype;
  rule diary_private.post_passwords%rowtype;
  key_text text;
  tries integer;
begin
  if p_password is null or char_length(p_password) not between 8 and 64 then return null; end if;
  -- Use a consistent lock order with save/delete. Serialize attempts for the
  -- same post, including anonymous visitors using different devices.
  select * into entry from public.diary_posts where id=p_id and visibility='password' for share;
  if not found then return null; end if;
  select * into rule from diary_private.post_passwords where post_id=p_id for update;
  if not found then return null; end if;
  if rule.retry_after > clock_timestamp() then return jsonb_build_object('limited',true); end if;
  if extensions.crypt(encode(extensions.digest(convert_to(p_password,'UTF8'),'sha256'),'hex'),
                      rule.password_hash) is distinct from rule.password_hash then
    tries := case when rule.retry_after is null then rule.failures + 1 else 1 end;
    update diary_private.post_passwords
       set failures=tries,
           retry_after=case when tries>=5 then clock_timestamp()+interval '1 minute' end
     where post_id=p_id;
    -- Return normally so failed-attempt counters commit.
    if tries>=5 then return jsonb_build_object('limited',true); end if;
    return null;
  end if;
  update diary_private.post_passwords set failures=0,retry_after=null where post_id=p_id;
  delete from diary_private.photo_tickets where expires_at <= now();
  key_text := encode(extensions.gen_random_bytes(32),'hex');
  if cardinality(entry.images)>0 then
    insert into diary_private.photo_tickets(digest,post_id,version,expires_at)
      values(extensions.digest(key_text,'sha256'),p_id,entry.version,clock_timestamp()+interval '5 minutes');
  end if;
  return jsonb_build_object('post',to_jsonb(entry),'ticket',key_text);
end;
$$;

create function diary_private.photo_allowed(p_path text,p_ticket text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from diary_private.photo_tickets t join public.diary_posts p on p.id=t.post_id
    where t.digest=extensions.digest(p_ticket,'sha256') and t.expires_at>now()
      and t.version=p.version and p.visibility='password' and p.id::text=split_part(p_path,'/',1)
      and p.images @> array[p_path]::text[] and diary_private.valid_path(p_path)
  )
$$;

create function public.diary_save_password(
  p_id uuid, p_title text, p_body text, p_entry_date date,
  p_visibility text, p_images text[], p_readers text[], p_version integer, p_password text
) returns jsonb
language sql security invoker set search_path = '' as $$
  select diary_private.save_password(p_id,p_title,p_body,p_entry_date,p_visibility,p_images,p_readers,p_version,p_password)
$$;
create function public.diary_unlock(p_id uuid,p_password text) returns jsonb
language sql volatile security invoker set search_path = '' as $$
  select diary_private.unlock_post(p_id,p_password)
$$;
create function public.diary_photo_allowed(p_path text,p_ticket text) returns boolean
language sql stable security invoker set search_path = '' as $$
  select diary_private.photo_allowed(p_path,p_ticket)
$$;

revoke all on function diary_private.invalidate_password(),
  diary_private.save_password(uuid,text,text,date,text,text[],text[],integer,text),
  diary_private.unlock_post(uuid,text), diary_private.photo_allowed(text,text),
  public.diary_save_password(uuid,text,text,date,text,text[],text[],integer,text),
  public.diary_unlock(uuid,text),public.diary_photo_allowed(text,text) from public,anon,authenticated;
grant execute on function
  diary_private.save_password(uuid,text,text,date,text,text[],text[],integer,text),
  public.diary_save_password(uuid,text,text,date,text,text[],text[],integer,text) to authenticated;
grant execute on function diary_private.unlock_post(uuid,text),diary_private.photo_allowed(text,text),
  public.diary_unlock(uuid,text),public.diary_photo_allowed(text,text) to anon,authenticated;
notify pgrst,'reload schema';
commit;
