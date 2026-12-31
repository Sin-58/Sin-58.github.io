import { account, configured, request, watchSession } from './blog/api';
import { base } from './data/site';

interface Entry {
  id: string;
  nickname: string;
  body: string;
  created_at: string;
  reply: string | null;
  post_id?: string | null;
  post_title?: string | null;
}
const errors = {
  '22023': '请检查昵称和内容，不能只填写空格。',
  '42501': '当前账号没有操作权限，请重新登录。',
  GB001: '这个昵称为站主保留，请换一个昵称。',
  GB002: '这条内容刚刚提交过，请勿重复提交。',
  GB003: '留言过于频繁，请稍后再试。',
  GB004: '待审核的留言较多，请稍后再试。',
  GB005: '阅读权限已变更或已过期。请先复制未提交的内容，刷新后重新打开日记。',
  P0002: '这条留言已被删除，请刷新页面。',
  PGRST202: '留言服务尚未启用。',
};
const get = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const text = (error: unknown) => error instanceof Error ? error.message : '操作失败，请稍后重试。';
const date = new Intl.DateTimeFormat('zh-CN', {dateStyle:'medium', timeStyle:'short'});
const pageSize = 20;

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, content = '') {
  const item = document.createElement(tag);
  item.className = className;
  item.textContent = content;
  return item;
}

export async function openGuestbook() {
  if (!configured) {
    get('message-status').textContent = '本地预览尚未连接留言服务。';
    return;
  }
  watchSession(() => { get('messages').hidden = true; location.reload(); });
  const user = await account().catch(() => null);
  get('account').querySelector('span')!.textContent = user ? '我的账号' : '登录';
  mountMessages(!!user?.owner);
}

// Diary pages mount only after getPost or unlockPost has returned the article.
// The ticket remains in this closure. It never goes in a URL or browser storage.
export function mountMessages(owner: boolean, postId?: string, ticket?: string) {
  const root = get('messages');
  const form = get<HTMLFormElement>('message-form');
  const nameInput = get<HTMLInputElement>('message-name');
  const body = get<HTMLTextAreaElement>('message-body');
  const send = get<HTMLButtonElement>('message-send');
  const result = get('message-result'), status = get('message-status'), list = get('message-list');
  const approved = get('message-public'), queue = get('message-pending');
  const prev = get('message-prev'), next = get('message-next'), retry = get('message-retry');
  const target = {p_post_id:postId ?? null, p_ticket:ticket ?? null};
  let pending = false, offset = 0, revision = 0;
  root.hidden = false;
  get('message-filters').hidden = !owner;
  send.disabled = nameInput.disabled = body.disabled = false;
  function clear() {
    revision++;
    root.hidden = true;
    list.replaceChildren();
    form.reset();
  }
  window.addEventListener('pagehide', clear);
  if (!postId) window.addEventListener('pageshow', e => { if (e.persisted) location.reload(); });

  function count() { get('message-count').textContent = body.value.length + ' / 500'; }
  body.oninput = () => { count(); result.textContent = ''; };
  nameInput.oninput = () => { result.textContent = ''; };
  form.onsubmit = async event => {
    event.preventDefault();
    if (send.disabled) return;
    const nickname = nameInput.value.trim(), content = body.value.trim();
    result.classList.add('problem');
    if (!nickname || !content) {
      result.textContent = '请填写昵称和内容。';
      (nickname ? body : nameInput).focus();
      return;
    }
    result.textContent = '正在提交…';
    send.disabled = nameInput.readOnly = body.readOnly = true;
    try {
      await request('无法确认提交结果，请稍后再试。', db => db.rpc('guestbook_submit', {
        ...target, p_nickname:nickname, p_body:content,
      }), errors);
      body.value = '';
      count();
      result.classList.remove('problem');
      result.textContent = '已提交，等待站主审核。';
      if (pending) void load(0);
    } catch (err) {
      result.textContent = text(err);
      if (result.textContent === errors.GB005) list.replaceChildren();
    } finally {
      send.disabled = nameInput.readOnly = body.readOnly = false;
    }
  };

  function render(entry: Entry) {
    const item = element('article', 'visitor-entry');
    if (pending && !postId) {
      if (entry.post_id) {
        const link = element('a','entry-source text-link','日记 · ' + entry.post_title);
        link.href = base + 'blog/post/?id=' + encodeURIComponent(entry.post_id);
        item.append(link);
      } else item.append(element('span','entry-source','留言板'));
    }
    const heading = element('div','entry-byline');
    const time = element('time','',date.format(new Date(entry.created_at)));
    time.dateTime = entry.created_at;
    heading.append(element('bdi','',entry.nickname), time);
    item.append(heading, element('p','entry-text',entry.body));
    if (entry.reply) {
      const reply = element('div','owner-reply');
      reply.append(element('strong','','站主回复'), element('p','entry-text',entry.reply));
      item.append(reply);
    }
    if (!owner) return item;

    const tools = element('div','entry-tools');
    const error = element('p','problem');
    error.setAttribute('role','alert');
    const editor = element('form','reply-editor');
    editor.hidden = true;
    editor.method = 'post';
    const input = element('textarea','');
    input.maxLength = 500;
    input.rows = 3;
    input.setAttribute('aria-label','回复 ' + entry.nickname);
    input.placeholder = entry.reply ? '清空后保存可移除回复' : '写给 ' + entry.nickname + ' 的回复';
    const save = element('button','btn primary','保存回复');
    save.type = 'submit';
    const cancel = element('button','btn','取消');
    cancel.type = 'button';
    cancel.onclick = () => { editor.hidden = true; };
    editor.append(input,save,cancel);
    const confirm = element('div','entry-confirm');
    confirm.hidden = true;
    const remove = element('button','btn','确认删除');
    const keep = element('button','btn','取消');
    remove.type = keep.type = 'button';
    keep.onclick = () => { confirm.hidden = true; tools.querySelector<HTMLButtonElement>('[data-action=delete]')!.focus(); };
    confirm.append(element('p','','确定删除这条留言和回复吗？删除后无法恢复。'),remove,keep);
    remove.onclick = () => void manage('delete');
    const start = revision;
    async function manage(action: string, reply = '') {
      const controls = item.querySelectorAll('button,textarea');
      controls.forEach(control => control.setAttribute('disabled',''));
      error.textContent = '';
      try {
        await request('管理留言失败，请稍后重试。', db => db.rpc('guestbook_manage', {
          p_id:entry.id, p_action:action, p_reply:reply,
        }), errors);
        if (revision !== start) return;
        if (action === 'reply') item.replaceWith(render({...entry,reply:reply || null}));
        else await load(list.childElementCount === 1 ? Math.max(0,offset-pageSize) : offset);
      } catch (err) {
        error.textContent = text(err);
      } finally {
        controls.forEach(control => control.removeAttribute('disabled'));
      }
    }
    function actionButton(action: string, label: string) {
      const b = element('button','text-link',label);
      b.type = 'button';
      b.dataset.action = action;
      b.onclick = () => {
        confirm.hidden = action !== 'delete';
        if (action === 'delete') {
          keep.focus();
          return;
        }
        if (action === 'reply') {
          input.value = entry.reply ?? '';
          save.textContent = '保存回复';
          editor.hidden = false;
          input.focus();
        } else void manage(action);
      };
      tools.append(b);
    }
    actionButton(pending ? 'approve':'hide', pending ? '通过审核':'撤回');
    actionButton('reply', entry.reply ? '修改回复':'回复');
    actionButton('delete','删除');
    input.oninput = () => { save.textContent = '保存回复'; };
    editor.onsubmit = event => {
      event.preventDefault();
      const reply = input.value.trim();
      if (!reply && !entry.reply) { input.focus(); return; }
      if (!reply && save.textContent !== '确认移除回复') {
        save.textContent = '确认移除回复';
        return;
      }
      void manage('reply',reply);
    };
    item.append(tools,editor,confirm,error);
    return item;
  }

  async function load(start: number) {
    const current = ++revision;
    offset = start;
    approved.setAttribute('aria-pressed',String(!pending));
    queue.setAttribute('aria-pressed',String(pending));
    prev.hidden = next.hidden = retry.hidden = true;
    list.replaceChildren();
    status.textContent = '正在加载…';
    try {
      const rows = await request<Entry[]>('加载失败，请重试。', db => pending && !postId
        ? db.rpc('guestbook_pending', {p_offset:start})
        : db.rpc('guestbook_list', {...target, p_offset:start, p_pending:pending}), errors);
      if (current !== revision) return;
      list.replaceChildren(...rows.slice(0,pageSize).map(render));
      prev.hidden = !start;
      next.hidden = rows.length <= pageSize;
      status.textContent = rows.length ? '' : pending ? '没有待审核的内容。' :
        postId ? '还没有评论。' : '还没有留言，欢迎写下第一条。';
    } catch (err) {
      if (current !== revision) return;
      status.textContent = text(err);
      retry.hidden = false;
    }
  }
  function page(start: number) {
    get('message-title').focus();
    void load(start);
  }
  approved.onclick = () => { pending = false; void load(0); };
  queue.onclick = () => { pending = true; void load(0); };
  prev.onclick = () => page(Math.max(0,offset-pageSize));
  next.onclick = () => page(offset+pageSize);
  retry.onclick = () => void load(offset);
  void load(0);
}
