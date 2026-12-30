-- One-time migration for a dedicated Supabase project. See ../README.md.
-- Enable email confirmation before inviting users. Keep diary_private unexposed.
begin;

create schema diary_private;
revoke all on schema diary_private from public, anon, authenticated;
grant usage on schema diary_private to anon, authenticated;

create table diary_private.owner (
  singleton boolean primary key default true check (singleton),
  expected_email text not null check (expected_email ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'),
  user_id uuid
);
alter table diary_private.owner enable row level security;
revoke all on diary_private.owner from public, anon, authenticated;

-- Bind only the designated, confirmed mailbox, once. A subsequently recreated
-- account with the same email must not take over the original owner's diary.
insert into diary_private.owner (expected_email)
values (lower(btrim('__DIARY_OWNER_EMAIL__')));

create function diary_private.bind_owner() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.email_confirmed_at is not null and new.email is not null then
    update diary_private.owner set user_id = new.id
      where singleton and user_id is null and expected_email = lower(new.email);
  end if;
  return new;
end;
$$;

create trigger bind_diary_owner after insert or update of email, email_confirmed_at on auth.users
  for each row execute function diary_private.bind_owner();

update diary_private.owner o set user_id = u.id
from auth.users u
where o.singleton and o.user_id is null and u.email_confirmed_at is not null
  and u.deleted_at is null and lower(u.email) = o.expected_email;

create table public.diary_posts (
  id uuid primary key,
  title text not null check (char_length(title) between 1 and 160),
  body text not null default '' check (char_length(body) <= 100000),
  entry_date date not null,
  visibility text not null default 'private' check (visibility in ('private','shared','public')),
  images text[] not null default '{}' check (cardinality(images) <= 12),
  version integer not null default 1 check (version >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index diary_posts_timeline on public.diary_posts (entry_date desc, created_at desc);
create index diary_posts_images on public.diary_posts using gin (images);
alter table public.diary_posts enable row level security;
revoke all on public.diary_posts from public, anon, authenticated;
grant select on public.diary_posts to anon, authenticated;

create table diary_private.readers (
  post_id uuid not null references public.diary_posts(id) on delete cascade,
  email text not null,
  primary key (post_id, email)
);
alter table diary_private.readers enable row level security;
revoke all on diary_private.readers from public, anon, authenticated;

-- Resolve identity from Auth's verified records, never editable user metadata.
create function diary_private.verified_email() returns text
language sql stable security definer set search_path = '' as $$
  select lower(u.email) from auth.users u
  where u.id = (select auth.uid()) and u.email_confirmed_at is not null
    and u.deleted_at is null and (u.banned_until is null or u.banned_until < now())
$$;

create function diary_private.is_owner() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from diary_private.owner o
    where o.user_id = (select auth.uid()) and diary_private.verified_email() is not null
  )
$$;

create function diary_private.invited(p_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from diary_private.readers r
    where r.post_id = p_id and r.email = diary_private.verified_email()
  )
$$;

create policy diary_read on public.diary_posts for select to anon, authenticated using (
  visibility = 'public'
  or (select diary_private.is_owner())
  or (visibility = 'shared' and diary_private.invited(id))
);

create function diary_private.list_readers(p_id uuid) returns text[]
language plpgsql stable security definer set search_path = '' as $$
begin
  if not diary_private.is_owner() then
    raise exception 'owner_only' using errcode = '42501';
  end if;
  if not exists (select 1 from public.diary_posts where id = p_id) then
    raise exception 'entry_not_found' using errcode = 'P0002';
  end if;
  return array(select email from diary_private.readers where post_id = p_id order by email);
end;
$$;

create function diary_private.valid_path(path text) returns boolean
language sql immutable strict set search_path = '' as $$
  select path ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.]webp$'
$$;

create function diary_private.bucket_ready() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from storage.buckets
    where id = 'diary-images' and public is false
      and file_size_limit between 1 and 5242880
      and allowed_mime_types = array['image/webp']::text[]
  )
$$;

create function diary_private.save_post(
  p_id uuid, p_title text, p_body text, p_entry_date date,
  p_visibility text, p_images text[], p_readers text[], p_version integer
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  saved public.diary_posts%rowtype;
  recipients text[];
begin
  if not diary_private.is_owner() then
    raise exception 'owner_only' using errcode = '42501';
  end if;
  if p_id is null or p_title is null or char_length(btrim(p_title)) not between 1 and 160
     or p_body is null or char_length(p_body) > 100000
     or p_entry_date is null or p_entry_date not between date '0001-01-01' and date '9999-12-31'
     or p_visibility is null or p_visibility not in ('private','shared','public')
     or p_version is null or p_version < 0 then
    raise exception 'invalid_entry' using errcode = '22023';
  end if;
  if p_readers is null or cardinality(p_readers) > 50 or array_ndims(p_readers) > 1
     or (p_visibility = 'shared') <> (cardinality(p_readers) > 0)
     or exists (
       select 1 from unnest(p_readers) as t(email)
       where email is null or char_length(email) > 254
          or btrim(email) !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
     ) then
    raise exception 'invalid_readers' using errcode = '22023';
  end if;
  recipients := array(select distinct lower(btrim(email)) from unnest(p_readers) as t(email));
  if p_images is null or cardinality(p_images) > 12 or array_ndims(p_images) > 1
     or (select count(distinct path) from unnest(p_images) as t(path)) <> cardinality(p_images)
     or exists (
       select 1 from unnest(p_images) as t(path)
       where not diary_private.valid_path(path) or split_part(path,'/',1) <> p_id::text
     ) then
    raise exception 'invalid_images' using errcode = '22023';
  end if;
  if cardinality(p_images) > 0 and (
    not diary_private.bucket_ready() or
    (select count(*) from storage.objects so
     where so.bucket_id = 'diary-images' and so.name = any(p_images)
       and so.owner_id = auth.uid()::text) <> cardinality(p_images)
  ) then
    raise exception 'missing_image_or_private_bucket' using errcode = '23503';
  end if;

  if p_version = 0 then
    insert into public.diary_posts(id,title,body,entry_date,visibility,images)
      values(p_id,btrim(p_title),p_body,p_entry_date,p_visibility,p_images)
      on conflict (id) do nothing returning * into saved;
  else
    update public.diary_posts
       set title = btrim(p_title), body = p_body, entry_date = p_entry_date,
           visibility = p_visibility, images = p_images,
           version = version + 1, updated_at = now()
     where id = p_id and version = p_version returning * into saved;
  end if;
  if saved.id is null then
    raise exception 'version_conflict' using errcode = '40001';
  end if;
  delete from diary_private.readers where post_id = p_id;
  insert into diary_private.readers(post_id,email)
    select p_id, email from unnest(recipients) as t(email);
  return to_jsonb(saved);
end;
$$;

create function diary_private.delete_post(p_id uuid, p_version integer) returns text[]
language plpgsql security definer set search_path = '' as $$
declare
  paths text[];
begin
  if not diary_private.is_owner() then
    raise exception 'owner_only' using errcode = '42501';
  end if;
  delete from public.diary_posts where id = p_id and version = p_version returning images into paths;
  if not found then
    raise exception 'version_conflict' using errcode = '40001';
  end if;
  return paths;
end;
$$;

-- Public API endpoints are invoker-only. Privileged code stays in diary_private.
create function public.diary_is_owner() returns boolean
language sql stable security invoker set search_path = '' as $$
  select diary_private.is_owner()
$$;
create function public.diary_readers(p_id uuid) returns text[]
language sql stable security invoker set search_path = '' as $$
  select diary_private.list_readers(p_id)
$$;
create function public.diary_save(
  p_id uuid, p_title text, p_body text, p_entry_date date,
  p_visibility text, p_images text[], p_readers text[], p_version integer
) returns jsonb
language sql security invoker set search_path = '' as $$
  select diary_private.save_post(p_id,p_title,p_body,p_entry_date,p_visibility,p_images,p_readers,p_version)
$$;
create function public.diary_delete(p_id uuid, p_version integer) returns text[]
language sql security invoker set search_path = '' as $$
  select diary_private.delete_post(p_id,p_version)
$$;

revoke all on all functions in schema diary_private from public, anon, authenticated;
revoke all on function public.diary_is_owner(), public.diary_readers(uuid),
  public.diary_save(uuid,text,text,date,text,text[],text[],integer),
  public.diary_delete(uuid,integer) from public, anon, authenticated;
grant execute on function diary_private.is_owner(), diary_private.invited(uuid),
  public.diary_is_owner() to anon, authenticated;
grant execute on function diary_private.list_readers(uuid), diary_private.valid_path(text),
  diary_private.bucket_ready(), diary_private.save_post(uuid,text,text,date,text,text[],text[],integer),
  diary_private.delete_post(uuid,integer), public.diary_readers(uuid),
  public.diary_save(uuid,text,text,date,text,text[],text[],integer),
  public.diary_delete(uuid,integer) to authenticated;

-- Bucket is private and created separately through the Storage API.
-- Only the author accesses Storage directly. Other readers use diary-image,
-- which rechecks post visibility and attachment membership on every request.
create policy diary_image_read on storage.objects for select to authenticated using (
  bucket_id = 'diary-images'
  and (select diary_private.is_owner())
  and storage.allow_any_operation(array['object.get_authenticated','object.get_authenticated_info','object.delete_many','object.upload'])
);
create policy diary_image_upload on storage.objects for insert to authenticated with check (
  bucket_id = 'diary-images' and (select diary_private.is_owner())
  and (select diary_private.bucket_ready()) and storage.allow_only_operation('object.upload')
  and diary_private.valid_path(name) and owner_id = (select auth.uid())::text
);
create policy diary_image_clean on storage.objects for delete to authenticated using (
  bucket_id = 'diary-images' and (select diary_private.is_owner())
  and storage.allow_only_operation('object.delete_many')
  and not exists (select 1 from public.diary_posts p where p.images @> array[storage.objects.name]::text[])
);

notify pgrst, 'reload schema';
commit;
