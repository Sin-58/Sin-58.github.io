// All identities and service tables in this test are simulated in RAM.
// Run with Node 24 plus @electric-sql/pglite. No project credentials are used.
import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';
import assert from 'node:assert/strict';

const db = new PGlite();
const migration = fs.readFileSync(new URL('../migrations/202612300001_diary.sql', import.meta.url), 'utf8');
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

async function run() {
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    create schema storage;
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
