// All identities and service tables in this test are simulated in RAM.
// Run with Node 24 plus @electric-sql/pglite. No project credentials are used.
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import fs from 'node:fs';
import assert from 'node:assert/strict';

const db = new PGlite({ extensions: { pgcrypto } });
const migration = fs.readFileSync(new URL('../migrations/202612300001_diary.sql', import.meta.url), 'utf8');
const passwordMigration = fs.readFileSync(new URL('../migrations/202612300002_read_password.sql', import.meta.url), 'utf8');
const ownerPasswordMigration = fs.readFileSync(new URL('../migrations/202612310001_owner_read_password.sql', import.meta.url), 'utf8');
const owner = crypto.randomUUID(), reader = crypto.randomUUID(), other = crypto.randomUUID();
const id = crypto.randomUUID();
const path = id + '/' + crypto.randomUUID() + '.webp';
const draft = id + '/' + crypto.randomUUID() + '.webp';
const sql = (text, args = []) => db.query(text, args);
const scalar = async (text, args) => Object.values((await sql(text, args)).rows[0])[0];
const reject = (promise, code = '42501') => assert.rejects(promise, e => e.code === code);
const op = name => sql("select set_config('test.operation',$1,false)", [name]);
async function actAs(user) {
  await db.exec('reset role');
  await sql("select set_config('test.uid',$1,false)", [user || '']);
  await db.exec('set role ' + (user ? 'authenticated' : 'anon'));
  await op('object.get_authenticated');
}
const save = (v, privacy = 'private', emails = [], images = [path], title = 'Journal') =>
  scalar("select public.diary_save($1,$2,'Body','2026-12-30',$3,$4,$5,$6)",
    [id, title, privacy, images, emails, v]);
const upload = filename =>
  sql("insert into storage.objects(bucket_id,name,owner_id) values ('diary-images',$1,auth.uid()::text)",[filename]);
const countPosts = () => scalar('select count(*)::int from public.diary_posts');
const countPhotos = () => scalar('select count(*)::int from storage.objects');
const list = () => scalar('select public.diary_readers($1)',[id]);
const del = v => scalar('select public.diary_delete($1,$2)',[id,v]);
const savePassword = (version, password, title = 'Locked journal', images = [path]) =>
  scalar("select public.diary_save_password($1,$2,'Protected body','2026-12-31','password',$3,'{}',$4,$5)",
    [id,title,images,version,password]);
const unlock = (password, post = id) => scalar('select public.diary_unlock($1,$2)',[post,password]);
const ownerPassword = version => scalar('select public.diary_owner_password($1,$2)',[id,version]);
const photoAllowed = (photo, ticket) => scalar('select public.diary_photo_allowed($1,$2)',[photo,ticket]);

async function checkPasswordUpgrade() {
  // Insert a real hash-only entry using the previous version of the save RPC.
  const original = crypto.randomUUID(), replacement = crypto.randomUUID();
  await actAs(owner);
  await savePassword(0,original,'Before migration',[]);
  await db.exec('reset role');
  // PGlite lacks Supabase Vault. Stand in only for key storage, leaving
  // the migration's actual pgcrypto encryption and authorization in place.
  await db.exec(`
    create schema vault;
    create table vault.secrets (
      id uuid primary key default gen_random_uuid(), name text unique, secret text not null
    );
    create view vault.decrypted_secrets as
      select id, name, secret as decrypted_secret from vault.secrets;
    create function vault.create_secret(new_secret text, new_name text default null, new_description text default '')
    returns uuid language sql as $$
      insert into vault.secrets(name,secret) values ($2,$1) returning id
    $$;
  `);
  await db.exec(ownerPasswordMigration);
  await actAs(owner);
  assert.equal(await ownerPassword(1),null);
  await savePassword(1,'','Edited without resetting',[]);
  assert.equal(await ownerPassword(2),null);
  await actAs(null);
  assert.equal((await unlock(original)).post.version,2);
  await actAs(owner);
  await savePassword(2,replacement,'Reset after migration',[]);
  assert.equal(await ownerPassword(3),replacement);
  await db.exec('reset role');
  assert.equal(await scalar(`
    select position(convert_to($2,'UTF8') in password_ciphertext) = 0
    from diary_private.post_passwords where post_id=$1
  `,[id,replacement]),true);
  await actAs(owner);
  assert.deepEqual(await del(3),[]);
  console.log('PASS: hash-only upgrade, unchanged legacy password, owner-only recovery after reset (mock Vault).');
}

async function checkPasswordPosts() {
  // Synthetic passwords are scoped to the in-memory database, never real accounts.
  const initial = crypto.randomUUID(), changed = '海边的冬日手记。'.repeat(8);
  await actAs(owner);
  await op('object.upload');
  await upload(path);
  await upload(draft);
  await reject(save(0,'password'),'22023');
  await reject(savePassword(0,''),'22023');
  await reject(savePassword(0,'short'),'22023');
  await reject(savePassword(0,' '.repeat(8)),'22023');
  await reject(savePassword(0,'x'.repeat(65)),'22023');
  const saved = await savePassword(0,initial);
  assert.equal(saved.visibility,'password');
  assert.equal(saved.version,1);
  assert.equal(await ownerPassword(1),initial);
  await reject(ownerPassword(2),'40001');
  await reject(sql('select * from vault.decrypted_secrets'));
  assert.equal(await countPosts(),1);
  assert.deepEqual(await list(),[]);
  assert.deepEqual(Object.keys(saved).sort(), [
    'body','created_at','entry_date','id','images','title','updated_at','version','visibility',
  ]);
  for(const person of [null,reader,other]) {
    await actAs(person);
    assert.equal(await countPosts(),0);
    assert.equal(await countPhotos(),0);
    await reject(savePassword(1,changed));
    await reject(ownerPassword(1));
    await reject(sql('select * from vault.decrypted_secrets'));
    await reject(sql('select * from diary_private.post_passwords'));
    await reject(sql('select * from diary_private.photo_tickets'));
    assert.equal(await photoAllowed(path,''),false);
    assert.equal(await photoAllowed(path,crypto.randomUUID()),false);
  }

  await actAs(null);
  assert.equal(await unlock(initial,crypto.randomUUID()),null);
  assert.equal(await unlock('wrong-password'),null);
  const first = await unlock(initial);
  assert.deepEqual(Object.keys(first).sort(),['post','ticket']);
  assert.deepEqual(first.post,saved);
  assert.ok(first.ticket);
  assert.equal(await photoAllowed(path,first.ticket),true);
  assert.equal(await photoAllowed(draft,first.ticket),false);
  assert.equal(await countPosts(),0);
  assert.equal(await countPhotos(),0);
  await actAs(reader);
  const second = await unlock(initial);
  await reject(ownerPassword(1));
  assert.deepEqual(second.post,saved);
  assert.notEqual(second.ticket,first.ticket);
  assert.equal(await photoAllowed(path,second.ticket),true);

  // A rejected edit must not invalidate existing grants. Successful edits do.
  await actAs(owner);
  await reject(savePassword(2,changed),'40001');
  assert.equal(await ownerPassword(1),initial);
  await actAs(null);
  assert.equal(await photoAllowed(path,first.ticket),true);
  await actAs(owner);
  const edit = await savePassword(1,'','Revised');
  assert.equal(edit.version,2);
  await reject(ownerPassword(1),'40001');
  assert.equal(await ownerPassword(2),initial);
  await actAs(null);
  assert.equal(await photoAllowed(path,first.ticket),false);
  assert.equal(await photoAllowed(path,second.ticket),false);
  const afterEdit = await unlock(initial);
  assert.deepEqual(afterEdit.post,edit);
  assert.equal(await photoAllowed(path,afterEdit.ticket),true);

  await actAs(owner);
  const rotated = await savePassword(2,changed);
  assert.equal(await ownerPassword(3),changed);
  await actAs(reader);
  assert.equal(await photoAllowed(path,afterEdit.ticket),false);
  assert.equal(await unlock(initial),null);
  const current = await unlock(changed);
  assert.deepEqual(current.post,rotated);
  assert.equal(await photoAllowed(path,current.ticket),true);
  // Model five minutes passing without waiting in real time.
  await db.exec("reset role; update diary_private.photo_tickets set expires_at=now()-interval '1 second'");
  await actAs(reader);
  assert.equal(await photoAllowed(path,current.ticket),false);
  const renewed = await unlock(changed);
  assert.equal(await photoAllowed(path,renewed.ticket),true);
  await actAs(owner);
  await save(3);
  await reject(ownerPassword(4),'40001');
  await db.exec('reset role');
  assert.equal(await scalar('select count(*)::int from diary_private.post_passwords'),0);
  await actAs(null);
  assert.equal(await unlock(changed),null);
  assert.equal(await photoAllowed(path,renewed.ticket),false);
  assert.equal(await countPosts(),0);

  await actAs(owner);
  await reject(savePassword(4,''),'40001');
  await savePassword(4,initial);
  await actAs(null);
  const beforeDelete = await unlock(initial);
  assert.equal(await photoAllowed(path,beforeDelete.ticket),true);
  for (let i=0;i<5;i++) {
    const result = await unlock('wrong-password');
    if(i < 4) assert.equal(result,null);
    else assert.deepEqual(result,{limited:true});
  }
  assert.deepEqual(await unlock(initial),{limited:true});
  await actAs(reader);
  assert.deepEqual(await unlock(initial),{limited:true});
  await db.exec("reset role; update diary_private.post_passwords set retry_after=now()-interval '1 second'");
  await actAs(null);
  const afterCooldown = await unlock(initial);
  assert.equal(await photoAllowed(path,afterCooldown.ticket),true);
  await actAs(owner);
  assert.deepEqual(await del(5),[path]);
  await reject(ownerPassword(5),'40001');
  await actAs(null);
  assert.equal(await photoAllowed(path,beforeDelete.ticket),false);
  assert.equal(await photoAllowed(path,afterCooldown.ticket),false);
  assert.equal(await unlock(initial),null);
  await db.exec('reset role');
  for (const table of ['post_passwords','photo_tickets']) {
    assert.equal(await scalar('select count(*)::int from diary_private.' + table),0);
  }
  await actAs(owner);
  await op('object.delete_many');
  assert.equal((await sql('delete from storage.objects')).affectedRows,2);
  console.log('PASS: password protection, edits, rotation, lockout, photo tickets, revocation and deletion.');
}

async function run() {
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    create schema storage;
    create schema extensions;
    create extension pgcrypto with schema extensions;
    grant usage on schema public, storage, auth to anon, authenticated;
    create table auth.users(id uuid primary key, email text, email_confirmed_at timestamptz,
      banned_until timestamptz, deleted_at timestamptz);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('test.uid',true),'')::uuid $$;
    create table storage.buckets(id text primary key, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects(bucket_id text, name text, owner_id text, primary key(bucket_id,name));
    alter table storage.objects enable row level security;
    grant select, insert, update, delete on storage.objects to anon, authenticated;
    create function storage.allow_only_operation(op text) returns boolean language sql stable as
      $$ select current_setting('test.operation',true) = op $$;
    create function storage.allow_any_operation(ops text[]) returns boolean language sql stable as
      $$ select current_setting('test.operation',true) = any(ops) $$;
    insert into storage.buckets values ('diary-images',false,5242880,array['image/webp']);
    alter default privileges in schema public grant all on tables to anon,authenticated;
    alter default privileges in schema public grant execute on functions to anon,authenticated;
  `);
  await sql("insert into auth.users(id,email,email_confirmed_at) values ($1,'stranger@example.test',now())",[other]);
  await db.exec(migration.replace('__DIARY_OWNER_EMAIL__', 'Author@example.test'));
  await db.exec(passwordMigration);
  await sql("insert into auth.users(id,email) values ($1,'author@example.test'),($2,'friend@example.test')",[owner,reader]);
  for (const person of [null, owner, reader, other]) {
    await actAs(person);
    assert.equal(await scalar('select public.diary_is_owner()'),false);
    await reject(save(0));
    await reject(list());
  }
  await db.exec("reset role; update auth.users set email_confirmed_at=now() where email='author@example.test'");
  await actAs(owner);
  assert.equal(await scalar('select public.diary_is_owner()'),true);
  await reject(sql("insert into public.diary_posts(id,title,entry_date) values ($1,'Bypass',current_date)",[id]));
  await reject(save(0),'23503');
  await op('object.upload');
  await reject(upload('invalid.webp'));
  await upload(path);
  await upload(draft);
  await reject(save(0,'private',[],[path,path]),'22023');
  await reject(save(0,'shared',[]),'22023');
  await reject(save(0,'private',['friend@example.test']),'22023');
  await reject(save(0,'private',[],[crypto.randomUUID()+'/'+crypto.randomUUID()+'.webp']),'22023');
  await reject(save(0,'private',[],[],' '),'22023');
  assert.equal((await save(0)).version,1);
  await reject(save(0),'40001');
  await reject(save(2),'40001');
  assert.equal(await countPosts(),1);
  await op('object.delete_many');
  assert.equal((await sql("delete from storage.objects where name=$1",[path])).affectedRows,0);
  assert.equal((await sql("delete from storage.objects where name=$1",[draft])).affectedRows,1);
  await op('object.upload');
  await upload(draft);
  for(const person of [null,reader,other]) {
    await actAs(person);
    assert.equal(await countPosts(),0);
    assert.equal(await countPhotos(),0);
    await reject(save(1,'public'));
    await reject(del(1));
    await reject(list());
    await reject(sql('select * from diary_private.readers'));
    await reject(sql('select * from diary_private.owner'));
    await op('object.upload');
    await reject(upload(id + '/' + crypto.randomUUID() + '.webp'));
  }
  await actAs(owner);
  const next = await save(1,'shared',[' Friend@example.test ','friend@example.test']);
  assert.deepEqual(next.images,[path]);
  assert.equal(next.version,2);
  assert.deepEqual(await list(),['friend@example.test']);
  await actAs(reader);
  assert.equal(await countPosts(),0); // unverified
  await db.exec("reset role; update auth.users set email_confirmed_at=now() where email='friend@example.test'");
  for(const person of [null,reader,other,owner]) {
    await actAs(person);
    const allowed = [reader,owner].includes(person);
    assert.equal(await countPosts(), allowed ? 1 : 0);
    for (const action of ['object.get_authenticated','object.get_authenticated_info','object.delete_many','object.upload']) {
      await op(action);
      assert.equal(await countPhotos(), person===owner ? 2 : 0);
    }
    if (person!==owner) await reject(list());
    for(const forbidden of ['object.list','object.sign','object.sign_many']) {
      await op(forbidden);
      assert.equal(await countPhotos(),0);
    }
  }
  await reject(save(1,'public'),'40001');
  assert.deepEqual(await list(),['friend@example.test']);
  await save(2,'public');
  assert.deepEqual(await list(),[]);
  for(const person of [null,reader,other]) {
    await actAs(person);
    assert.equal(await countPosts(),1);
    // Public posts grant read access to the entry, never to Storage directly.
    assert.equal(await countPhotos(),0);
    await op('object.get_authenticated_info');
    assert.equal(await countPhotos(),0);
    await reject(sql("update public.diary_posts set visibility='private'"));
    await op('object.delete_many');
    assert.equal((await sql('delete from storage.objects')).affectedRows,0);
    await op('object.upload_update');
    assert.equal((await sql("update storage.objects set name='test'")).affectedRows,0);
  }
  await actAs(owner);
  await save(3);
  await actAs(reader);
  assert.equal(await countPosts(),0);
  assert.equal(await countPhotos(),0);
  await op('object.get_authenticated_info');
  assert.equal(await countPhotos(),0);
  await actAs(owner);
  await reject(del(3),'40001');
  assert.deepEqual(await del(4),[path]);
  await reject(list(),'P0002');
  await op('object.delete_many');
  assert.equal((await sql('delete from storage.objects')).affectedRows,2);
  await checkPasswordUpgrade();
  await checkPasswordPosts();
  await db.exec("reset role; delete from auth.users where email='author@example.test'");
  const replacement = crypto.randomUUID();
  await sql("insert into auth.users(id,email,email_confirmed_at) values ($1,'author@example.test',now())",[replacement]);
  await actAs(replacement);
  assert.equal(await scalar('select public.diary_is_owner()'),false);
  console.log('PASS: owner binding, anonymous/public, verified sharing, revocation, version conflicts, private images, cleanup.');
}
try {
  await run();
} catch (error) {
  console.error(error.code, error.message, error.position, error.where, error.detail, error.stack?.split('\n').slice(-7));
  process.exitCode = 1;
} finally {
  await db.close();
}
