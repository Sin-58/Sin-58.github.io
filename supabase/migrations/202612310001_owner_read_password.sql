-- Apply once after 202612300002_read_password.sql. Requires Supabase Vault.
-- Existing hashes remain valid. Only newly supplied reading passwords get a copy.
begin;

alter table diary_private.post_passwords add column password_ciphertext bytea;

do $$
begin
  if has_table_privilege('anon', 'vault.decrypted_secrets', 'select')
     or has_table_privilege('authenticated', 'vault.decrypted_secrets', 'select') then
    raise exception 'vault_must_be_private';
  end if;
  perform vault.create_secret(encode(extensions.gen_random_bytes(32),'hex'),
    'diary_read_password_key_v1','Private key for diary sharing passwords');
end;
$$;

-- Only called within the owner-checked definer functions below.
create function diary_private.read_password_key() returns text
language plpgsql security invoker set search_path = '' as $$
declare
  key_text text;
begin
  select decrypted_secret into strict key_text from vault.decrypted_secrets
    where name = 'diary_read_password_key_v1';
  if key_text is null or length(key_text) <> 64 then
    raise exception 'diary_key_unavailable';
  end if;
  return key_text;
end;
$$;
revoke all on function diary_private.read_password_key() from public, anon, authenticated;

create or replace function diary_private.save_password(
  p_id uuid, p_title text, p_body text, p_entry_date date,
  p_visibility text, p_images text[], p_readers text[], p_version integer, p_password text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  saved public.diary_posts%rowtype;
  verifier text;
  encrypted bytea;
begin
  if not diary_private.is_owner() then
    raise exception 'owner_only' using errcode = '42501';
  end if;
  if p_visibility is distinct from 'password' or cardinality(p_readers) is distinct from 0
     or p_password is null then
    raise exception 'invalid_entry' using errcode = '22023';
  end if;
  if p_password = '' then
    -- save_post below fires the visibility trigger, so retain both values.
    select k.password_hash, k.password_ciphertext into verifier, encrypted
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
    encrypted := extensions.pgp_sym_encrypt(p_password, diary_private.read_password_key(),
                                            'cipher-algo=aes256, unicode-mode=1');
  end if;

  -- Reuse existing ownership, attachment, version and ACL checks. Both writes
  -- are in one transaction. No intermediate visibility is exposed.
  perform diary_private.save_post(p_id,p_title,p_body,p_entry_date,'private',p_images,p_readers,p_version);
  insert into diary_private.post_passwords(post_id,password_hash,password_ciphertext)
    values(p_id,verifier,encrypted);
  update public.diary_posts set visibility='password' where id=p_id returning * into saved;
  return to_jsonb(saved);
end;
$$;

create function diary_private.owner_password(p_id uuid,p_version integer) returns text
language plpgsql security definer set search_path = '' as $$
declare
  encrypted bytea;
begin
  if not diary_private.is_owner() then
    raise exception 'owner_only' using errcode = '42501';
  end if;
  select k.password_ciphertext into encrypted
    from public.diary_posts p join diary_private.post_passwords k on k.post_id = p.id
    where p.id = p_id and p.visibility = 'password' and p.version = p_version;
  if not found then
    raise exception 'version_conflict' using errcode = '40001';
  end if;
  if encrypted is null then return null; end if;
  return extensions.pgp_sym_decrypt(encrypted, diary_private.read_password_key());
end;
$$;

-- Volatile RPC requires POST. No password data in feeds, shares or unlock responses.
create function public.diary_owner_password(p_id uuid,p_version integer) returns text
language sql volatile security invoker set search_path = '' as $$
  select diary_private.owner_password(p_id,p_version)
$$;
revoke all on function diary_private.owner_password(uuid,integer),
  public.diary_owner_password(uuid,integer) from public,anon,authenticated;
grant execute on function diary_private.owner_password(uuid,integer),
  public.diary_owner_password(uuid,integer) to authenticated;

notify pgrst,'reload schema';
commit;
