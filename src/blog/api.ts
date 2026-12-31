import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js';

export type Post = {
  id: string;
  title: string;
  body: string;
  entry_date: string;
  visibility: 'private' | 'shared' | 'password' | 'public';
  images: string[];
  version: number;
  created_at: string;
  updated_at: string;
};
export type Draft = Omit<Post, 'created_at' | 'updated_at'> & { readers: string[]; readPassword?: string };
export type Account = { email: string; owner: boolean };

const endpoint = import.meta.env.PUBLIC_SUPABASE_URL?.trim() ?? '';
const publicKey = import.meta.env.PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ?? '';
const bucket = 'diary-images';
const fields = 'id,title,body,entry_date,visibility,images,version,created_at,updated_at';
const conflict = '这篇日记已在其他窗口修改或删除，请先复制当前内容，再刷新页面。';
const uuid = '[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}';
const validId = new RegExp('^' + uuid + '$');
const validImage = new RegExp('^' + uuid + '/' + uuid + '[.]webp$');
export const configured = !!endpoint && publicKey.startsWith('sb_publishable_');

let browserClient: SupabaseClient | undefined;
function client(): SupabaseClient {
  if (!configured) throw new Error('日记服务尚未连接 Supabase。');
  if (browserClient) return browserClient;
  try {
    browserClient = createClient(endpoint, publicKey, {
      auth: { flowType: 'pkce', detectSessionInUrl: false, persistSession: true, autoRefreshToken: true },
      global: { fetch: (input, init) => fetch(input, { ...init, cache: 'no-store' }) },
    });
    return browserClient;
  } catch {
    throw new Error('日记服务连接配置有误。');
  }
}

const errors: Record<string, string> = {
  '40001': conflict,
  '42501': '没有执行此操作的权限，请确认登录账号。',
  '22023': '请检查标题、日期、正文、图片和可见范围。',
  '23503': '图片还未上传成功，请重新选择图片并保存。',
  P0002: '这篇日记不存在或你没有阅读权限。',
  PGRST301: '登录已失效，请重新登录。',
  invalid_credentials: '邮箱或密码不正确。',
  email_not_confirmed: '请先完成邮箱验证。',
  over_request_rate_limit: '尝试次数过多，请稍后再试。',
  over_email_send_rate_limit: '已达到邮件发送限额，请稍后再试或改用密码登录。',
  otp_expired: '登录链接已过期或已使用，请重新申请。',
  weak_password: '密码强度不足，请使用更长、更复杂的密码。',
  same_password: '新密码不能与原密码相同。',
  reauthentication_needed: '请先退出并重新用邮件链接登录，再设置密码。',
  session_not_found: '登录已失效，请重新登录。',
};

// Do not return raw database errors: details can contain private fields.
class DiaryError extends Error {
  constructor(message: string, readonly code: string = '') {
    super(message);
  }
}
export async function request<T>(
  message: string,
  operation: (db: SupabaseClient) => PromiseLike<{ data: T; error: null } | { data: unknown; error: object }>,
  messages: Record<string, string> = errors,
): Promise<T> {
  const db = client();
  try {
    const result = await operation(db);
    if (result.error !== null) throw result.error;
    return result.data;
  } catch (error) {
    const code = String((error as {code?: string} | null)?.code ?? '');
    throw new DiaryError(Object.hasOwn(messages, code) ? messages[code] : message, code);
  }
}

async function identify(email: string): Promise<Account> {
  const owner = await request('读取账号权限失败，请刷新重试。', db => db.rpc('diary_is_owner'));
  return { email, owner: owner === true };
}

export async function account(): Promise<Account | null> {
  const state = await request<{ session: Session | null }>('读取登录状态失败，请刷新重试。', db => db.auth.getSession());
  if (!state.session) return null;
  const result = await request('验证登录状态失败，请检查网络后重试。', db => db.auth.getUser());
  return result.user?.email ? identify(result.user.email) : null;
}

let localAuthChanges = 0;
export async function sendLoginLink(email: string): Promise<void> {
  await request('登录邮件发送失败，请确认此邮箱已开通并稍后重试。', db =>
    db.auth.signInWithOtp({ email: email.trim(), options: {
      shouldCreateUser: false, emailRedirectTo: 'https://sin-58.github.io/blog/login/',
    } }));
}

export async function redeemLoginLink(code: string, flowId: string | null): Promise<void> {
  const failure = '链接已失效，或未在申请时的浏览器打开。请在同一浏览器重新申请并打开链接。';
  if (!code) throw new Error(failure);
  const result = await request(failure, db =>
    db.auth.exchangeCodeForSession(code, flowId ? { flowId } : undefined));
  if (!result.session) throw new Error(failure);
}

export async function setPassword(password: string): Promise<void> {
  if ([...password].length < 10) throw new Error('日记密码至少需要 10 个字符。');
  await request('密码设置失败，请用邮件链接重新登录后再试。', db =>
    db.auth.updateUser({ password }));
}

export async function login(email: string, password: string): Promise<Account> {
  localAuthChanges++;
  try {
    const result = await request('登录失败，请检查网络和账号信息。', db =>
      db.auth.signInWithPassword({ email: email.trim(), password }));
    if (!result.user?.email || !result.session) throw new Error('未收到登录信息，请重试。');
    return await identify(result.user.email);
  } finally {
    localAuthChanges--;
  }
}

export async function logout(): Promise<void> {
  const db = client();
  localAuthChanges++;
  try {
    const { error } = await db.auth.signOut({ scope: 'local' });
    if (error) throw error;
  } catch {
    throw new Error('退出失败，请检查网络后重试。');
  } finally {
    localAuthChanges--;
  }
}

// A tab regaining focus may emit SIGNED_IN again. Only reload on a real
// identity change, and defer the callback until the auth lock is released.
export function watchSession(fn: () => void): () => void {
  if (!configured) return () => {};
  let identity: string | null | undefined;
  let timer: number | undefined;
  const { data: { subscription } } = client().auth.onAuthStateChange((event, session) => {
    const next = session ? session.user.id + ':' + session.user.email : null;
    const changed = identity !== undefined && identity !== next;
    identity = next;
    if (!changed || event === 'INITIAL_SESSION' || localAuthChanges) return;
    window.clearTimeout(timer);
    timer = window.setTimeout(fn, 0);
  });
  return () => { window.clearTimeout(timer); subscription.unsubscribe(); };
}

export async function listPosts(): Promise<Post[]> {
  const posts: Post[] = [];
  const pageSize = 50;
  let count: number | null = null;
  do {
    const rows = await request<Post[] | null>('读取日记失败，请检查网络后重试。', async db => {
      const page = await db.from('diary_posts').select(fields, { count: 'exact' })
        .order('entry_date', { ascending: false }).order('created_at', { ascending: false })
        .order('id').range(posts.length, posts.length + pageSize - 1);
      count = page.count;
      return page;
    });
    if (!rows?.length) break;
    posts.push(...rows);
  } while (count === null || posts.length < count);
  return posts;
}

export async function getPost(id: string): Promise<Post | null> {
  if (!validId.test(id)) return null;
  return request<Post | null>('读取日记失败，请重试。', db =>
    db.from('diary_posts').select(fields).eq('id', id).maybeSingle<Post>());
}

export async function getReaders(id: string): Promise<string[]> {
  return request('读取分享名单失败，请刷新重试。', db => db.rpc('diary_readers', { p_id: id }));
}

// Keep the secret out of Post, list queries, and reader-facing responses.
export async function getOwnerPassword(id: string, version: number): Promise<string | null> {
  try {
    return await request<string | null>('暂时无法查看阅读密码，请稍后重试。', db =>
      db.rpc('diary_owner_password', { p_id: id, p_version: version }));
  } catch (err) {
    if (err instanceof DiaryError && err.code === 'PGRST202') {
      throw new Error('服务器尚未启用密码查看功能，请先保存好阅读密码。');
    }
    throw err;
  }
}

type Unlock = { post: Post; ticket: string };
export async function unlockPost(id:string, password:string): Promise<Unlock> {
  const denied = '阅读密码不正确，或该链接已失效。';
  if (!validId.test(id) || [...password].length < 8 || [...password].length > 64) throw new Error(denied);
  const result = await request<Unlock | { limited: true } | null>('暂时无法验证阅读密码，请稍后重试。', db =>
    db.rpc('diary_unlock', { p_id: id, p_password: password }));
  if (!result) throw new Error(denied);
  if ('limited' in result) throw new Error('尝试次数过多，请 1 分钟后再试。');
  if (result.post?.id !== id || result.post.visibility !== 'password' || !/^[0-9a-f]{64}$/.test(result.ticket)) {
    throw new Error(denied);
  }
  return result;
}

export async function getImage(path: string, ticket?: string): Promise<Blob> {
  if (!validImage.test(path)) throw new Error('图片路径无效。');
  const image = await request<Blob>('图片不存在或你没有查看权限。', db =>
    db.functions.invoke<Blob>('diary-image', { body: ticket ? { path, ticket } : { path } }));
  if (!(image instanceof Blob) || !image.size) throw new Error('图片载入失败。');
  return image.slice(0, image.size, 'image/webp');
}

const MiB = 1024 * 1024;
function validateImage(file: File) {
  if (!['image/jpeg', 'image/png', 'image/webp', 'image/avif'].includes(file.type)) {
    throw new Error('请选择 JPEG、PNG、WebP 或 AVIF 图片。');
  }
  if (!file.size || file.size > 20 * MiB) throw new Error('图片为空或超过 20 MiB。');
}

// Re-encode even small files to strip EXIF (including location information).
async function webp(file: File): Promise<Blob> {
  const source = new Image();
  const canvas = document.createElement('canvas');
  const url = URL.createObjectURL(file);
  try {
    source.src = url;
    await source.decode();
    const scale = Math.min(1, 2400 / Math.max(source.naturalWidth, source.naturalHeight));
    canvas.width = Math.max(1, Math.round(source.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(source.naturalHeight * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error();
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.86, 0.68, 0.5]) {
      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/webp', quality));
      if (blob?.type !== 'image/webp') throw new DiaryError('当前浏览器无法生成 WebP 图片，请更换浏览器。');
      if (blob.size <= 5 * MiB) return blob;
    }
    throw new DiaryError('压缩后的图片仍超过 5 MiB，请缩小尺寸后重试。');
  } catch (error) {
    if (error instanceof DiaryError) throw error;
    throw new Error('无法读取图片，请确认文件完好且浏览器支持这种格式。');
  } finally {
    URL.revokeObjectURL(url);
    canvas.width = canvas.height = 0;
  }
}

// Storage RLS also rejects deletion of a file still referenced by any post.
// A cleanup failure must not cause a committed save to be retried.
async function removeUnused(paths: string[]) {
  if (!paths.length) return;
  try { await client().storage.from(bucket).remove(paths); } catch { /* best effort */ }
}

export async function savePost(draft: Draft, newFiles: File[]): Promise<Post> {
  client();
  const { id, version, entry_date, body, visibility } = draft;
  const title = draft.title.trim();
  const keep = [...draft.images];
  const readers = visibility === 'shared'
    ? [...new Set(draft.readers.map(value => value.trim().toLowerCase()).filter(Boolean))] : [];
  if (!validId.test(id)) throw new Error('日记编号无效，请刷新后再试。');
  if (!title || [...title].length > 160) throw new Error('标题应为 1 至 160 个字符。');
  if ([...body].length > 100000) throw new Error('正文不能超过 100000 个字符。');
  if (visibility === 'shared' && (!readers.length || readers.length > 50)) {
    throw new Error('请填写 1 至 50 个分享邮箱。');
  }
  if (keep.length + newFiles.length > 12) throw new Error('每篇日记最多添加 12 张图片。');
  newFiles.forEach(validateImage);
  const previous = version ? await getPost(id) : null;
  if (version && previous?.version !== version) throw new DiaryError(conflict, '40001');
  const pass = draft.readPassword ?? '';
  if (visibility === 'password' && !(pass === '' && previous?.visibility === 'password') &&
      (!pass.trim() || [...pass].length < 8 || [...pass].length > 64)) {
    throw new Error('请设置 8 至 64 个字符的独立阅读密码。');
  }
  if (keep.some(path => !previous?.images.includes(path))) throw new Error('请重新选择要保留的图片。');

  const uploaded: string[] = [];
  let submitted = false;
  try {
    for (const file of newFiles) {
      const image = await webp(file);
      const path = id + '/' + crypto.randomUUID() + '.webp';
      uploaded.push(path);
      await request('图片上传失败，请检查网络后重试。', db =>
        db.storage.from(bucket).upload(path, image, {
          contentType: 'image/webp', cacheControl: '0', upsert: false,
        }));
    }
    submitted = true;
    const args = {
      p_id: id, p_title: title, p_body: body, p_entry_date: entry_date,
      p_visibility: visibility, p_images: [...keep, ...uploaded], p_readers: readers, p_version: version,
    };
    const saved = await request<Post>('无法确认保存结果，请刷新核对后再重试。', db =>
      visibility === 'password' ? db.rpc('diary_save_password', { ...args, p_password: pass }) : db.rpc('diary_save', args));
    await removeUnused(previous?.images.filter(path => !keep.includes(path)) ?? []);
    return saved;
  } catch (error) {
    // A lost response can mean the database already committed the transaction.
    // Only clean up immediately on a local failure or a definitive SQL rejection.
    if (!submitted || (error instanceof DiaryError && /^[0-9A-Z]{5}$/.test(error.code))) {
      await removeUnused(uploaded);
    }
    throw error;
  }
}

export async function deletePost(post: Post): Promise<void> {
  const retired = await request<string[]>('删除日记失败，请刷新核对后重试。', db =>
    db.rpc('diary_delete', { p_id: post.id, p_version: post.version }));
  await removeUnused(retired);
}
