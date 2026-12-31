import { account, login, logout, sendLoginLink, redeemLoginLink, setPassword, watchSession, configured, listPosts, getPost, unlockPost, getOwnerPassword, getReaders, getImage, deletePost, savePost, type Post, type Draft, type Account } from './api';
import { calendar } from './calendar';
import { mountMessages } from '../messages';

const host = document.querySelector<HTMLElement>('.journal')!;
const url = host.dataset.root!;
const view = host.dataset.screen!;
const params = new URLSearchParams(location.search);
const id = params.get('id') || '';
const el = <T extends HTMLElement = HTMLElement>(key:string) => document.getElementById(key) as T;
const show = (key: string, on = true) => { el(key).hidden = !on; };
const link = (key: string, path:string) => { el<HTMLAnchorElement>(key).href = path; };
const set = (key: string, text:string) => { el(key).textContent = text; };
const today = () => {
  const d = new Date();
  return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
};
const dateKey = (text:string|null) => /^\d{4}-\d\d-\d\d$/.test(text || '') ? text! : '';
const visibility = {private:'仅自己',shared:'指定读者',password:'凭密码阅读',public:'公开'};
const message = (x:unknown) => x instanceof Error ? x.message : '网络连接失败，请稍后重试。';
const itemURL = (key:string) => url+'post/?id='+encodeURIComponent(key);
const editURL = (key:string) => url+'edit/'+(key?'?id='+encodeURIComponent(key):'');
const media = new Set<string>();
const toURL = (file: Blob) => {
  const ref = URL.createObjectURL(file);
  media.add(ref);
  return ref;
};
function notice(text='',problem=false) {
  set('status',text);
  el('status').classList.toggle('error',problem);
  show('status',!!text);
}
let dirty=false;
window.addEventListener('beforeunload', e => {
  if (dirty) e.preventDefault();
});
window.addEventListener('pagehide', () => {
  host.hidden = true;
  for (const ref of media) URL.revokeObjectURL(ref);
  media.clear();
});
window.addEventListener('pageshow', e => { if (e.persisted) location.reload(); });
function gate(text: string, allowLogin=true) {
  notice();
  show('gate');
  set('gate-text',text);
  show('sign-in',allowLogin);
  const target = view === 'post' ? '?post='+encodeURIComponent(id) : '?write=1';
  link('sign-in', url+'login/'+target);
}

function passwordSettings(email:string, opened:boolean) {
  const settings=el<HTMLDetailsElement>('password-settings');
  const form=el<HTMLFormElement>('password-form');
  const submit=form.querySelector('button')!;
  const error=form.querySelector('.form-error')!;
  form.querySelector<HTMLInputElement>('[name=email]')!.value=email;
  settings.open=opened;
  form.oninput=()=>{error.textContent='';show('password-saved',false);};
  form.onsubmit=async e=>{
    e.preventDefault();
    if(submit.disabled)return;
    const data=new FormData(form);
    const password=String(data.get('password'));
    if(password!==data.get('confirm')){
      error.textContent='两次输入的密码不一致。';return;
    }
    submit.disabled=true;
    error.textContent='';
    try{
      await setPassword(password);
      form.reset();settings.open=false;show('password-saved');
    }catch(err){error.textContent=message(err);}
    finally{submit.disabled=false;}
  };
}

function sessionPage(user: Account|null, fromLink:boolean) {
  if (user) {
    show('signed-in');
    set('role',user.owner ? '作者账号' : '读者账号');
    set('email',user.email);
    show('write',user.owner);
    passwordSettings(user.email,fromLink);
    el('logout').onclick = async () => {
      try { await logout();location.replace(url); }
      catch(err) { notice(message(err),true); }
    };
    return;
  }
  const form = el<HTMLFormElement>('login-form');
  const submit = form.querySelector<HTMLButtonElement>('button[type=submit]')!;
  const password=form.querySelector<HTMLInputElement>('[name=password]')!;
  const email=form.querySelector<HTMLInputElement>('[name=email]')!;
  const send=el<HTMLButtonElement>('via-link'), usePassword=el<HTMLButtonElement>('via-password');
  const error=form.querySelector('.form-error')!;
  const cooldownKey='diary-link-retry';
  let until=0, busy=false, byLink=true;
  try{until=Number(localStorage.getItem(cooldownKey))||0;}catch{}
  let timer:number;
  function refresh(){
    window.clearTimeout(timer);
    const seconds=Math.max(0,Math.ceil((until-Date.now())/1000));
    submit.disabled=busy||(byLink&&seconds>0);
    send.disabled=usePassword.disabled=busy;
    email.readOnly=password.readOnly=busy;
    submit.textContent=busy?(byLink?'正在发送…':'正在登录…'):!byLink?'登录':
      seconds?seconds+' 秒后可重新发送':'发送登录链接';
    if(byLink&&seconds)timer=window.setTimeout(refresh,1000);
  }
  function switchTo(useLink:boolean){
    byLink=useLink;
    send.setAttribute('aria-pressed',String(byLink));
    usePassword.setAttribute('aria-pressed',String(!byLink));
    show('link-help',byLink);show('password-help',!byLink);
    show('login-password',!byLink);show('link-sent',false);
    password.disabled=byLink;
    password.value='';error.textContent='';refresh();
  }
  send.onclick=()=>switchTo(true);
  usePassword.onclick=()=>switchTo(false);
  email.oninput=()=>{show('link-sent',false);error.textContent='';};
  refresh();
  form.hidden = false;
  form.onsubmit = async e => {
    e.preventDefault();
    if(submit.disabled) return;
    busy=true;refresh();error.textContent='';show('link-sent',false);
    try {
      if(byLink){
        await sendLoginLink(email.value);
        until=Date.now()+60000;
        try{localStorage.setItem(cooldownKey,String(until));}catch{}
        show('link-sent');busy=false;refresh();return;
      }
      const me=await login(email.value,password.value);
      form.reset();
      const post=params.get('post');
      const day=dateKey(params.get('date'));
      const redirect=post ? itemURL(post) : params.has('write') && me.owner ? editURL('')+(day?'?date='+day:'') : url;
      location.replace(redirect);
    } catch (err) {
      error.textContent=message(err);
      busy=false;refresh();
    }
  };
}

function timeline(posts: Post[],user:Account|null) {
  const dates=posts.map(p=>p.entry_date);
  const list=el('entries');
  function display(day:string|null) {
    const subset=day ? posts.filter(p=>p.entry_date===day) : posts;
    set('list-heading',day ? day.replaceAll('-',' / ') : '全部日记');
    const search=day?'date='+day:'';
    link('write',user?.owner ? url+'edit/'+(day?'?'+search:'') : url+'login/?write=1'+(day?'&'+search:''));
    show('write',configured && (!user || user.owner));
    show('empty',!subset.length);
    show('list-login',configured && !user);
    set('empty-text',day?'这一天没有可见的日记。':user?.owner?'还没有日记。':user?'暂时没有可读的日记。':'暂时没有公开的日记。');
    list.replaceChildren();
    let group='';
    for(const post of subset) {
      const month=post.entry_date.slice(0,7);
      if(!day && group!==month) {
        const h=document.createElement('h3');
        h.textContent=month.slice(0,4)+' 年 '+Number(month.slice(5))+' 月';
        list.append(h);group=month;
      }
      const a=document.createElement('a');
      a.href=itemURL(post.id);
      const date=document.createElement('time');
      date.dateTime=post.entry_date;
      date.textContent=post.entry_date.slice(5).replace('-',' / ');
      const info=document.createElement('div');
      const heading=document.createElement('strong');
      heading.textContent=post.title;
      info.append(heading);
      const excerpt=document.createElement('p');
      excerpt.textContent=post.body.slice(0,120);
      if(excerpt.textContent)info.append(excerpt);
      const badge=document.createElement('small');
      badge.textContent=visibility[post.visibility];
      a.append(date,info,badge);
      list.append(a);
    }
  }
  const selected=dateKey(params.get('date'))||null;
  calendar(el('calendar'),dates,selected,day=>{
    if(location.protocol!=='file:') history.replaceState(null,'',url+(day?'?date='+day:''));
    display(day);
  });
  display(selected);
}

function readingPassword(inputId:string,buttonId:string) {
  const input=el<HTMLInputElement>(inputId);
  const toggle=el<HTMLButtonElement>(buttonId);
  function reveal(visible:boolean) {
    input.type=visible?'text':'password';
    toggle.textContent=visible?'隐藏':'显示';
    toggle.setAttribute('aria-label',toggle.textContent+'阅读密码');
  }
  function clear(){input.value='';reveal(false);}
  toggle.onclick=()=>reveal(input.type==='password');
  clear();
  window.addEventListener('pagehide',clear);
  return {input,reveal,clear};
}
function validReadingPassword(value:string) {
  const size=[...value].length;
  return !!value.trim() && size>=8 && size<=64;
}
const passwordLengthError='阅读密码应为 8 至 64 个字符。';

// Only fetch on demand. Never put a saved password into the editable field.
function savedPassword(post: Post) {
  const toggle=el<HTMLButtonElement>('reveal-saved');
  const label=toggle.querySelector('span')!;
  const copy=el<HTMLButtonElement>('copy-saved');
  const value=el('saved-value');
  const closedLabel=view==='edit'?'查看已保存的密码':'查看阅读密码';
  let generation=0, timer:number;
  function hide() {
    generation++;
    window.clearTimeout(timer);
    value.textContent='';
    set('saved-hint','');
    show('saved-value',false);
    show('copy-saved',false);
    show('saved-detail',false);
    toggle.setAttribute('aria-expanded','false');
    label.textContent=closedLabel;
  }
  hide();
  show('saved-password');
  toggle.onclick=async()=>{
    if(!el('saved-detail').hidden)return hide();
    const current=++generation;
    show('saved-detail');
    label.textContent='隐藏阅读密码';
    toggle.setAttribute('aria-expanded','true');
    set('saved-hint','正在读取…');
    try {
      const secret=await getOwnerPassword(post.id,post.version);
      if(current!==generation || document.hidden || host.hidden)return;
      if(secret===null) {
        set('saved-hint',view==='edit'?'旧密码仍有效。重新输入密码并保存后，即可回看。':
          '旧密码仍有效。请点「编辑日记」，重新输入密码并保存后即可回看。');
        return;
      }
      value.textContent=secret;
      show('saved-value');
      show('copy-saved');
      set('saved-hint','仅作者可见，30 秒后自动隐藏。');
      timer=window.setTimeout(hide,30000);
    } catch(err) {
      if(current===generation)set('saved-hint',message(err));
    }
  };
  copy.onclick=async()=>{
    const current=generation;
    if(!value.textContent)return;
    try {
      await navigator.clipboard.writeText(value.textContent);
      if(current===generation)set('saved-hint','密码已复制，请与链接分开发送。');
    } catch {
      if(current===generation)set('saved-hint','请选中上方密码手动复制。');
    }
  };
  document.addEventListener('visibilitychange',()=>{if(document.hidden)hide();});
  window.addEventListener('pagehide',hide);
  return hide;
}

async function read(user:Account|null) {
  const post=await getPost(id);
  if(post)return showPost(post,!!user?.owner);
  gate(user?'请输入作者分享的阅读密码。':'请输入作者分享的阅读密码，或使用已获授权的账号登录。',!user);
  const form=el<HTMLFormElement>('unlock-form');
  const submit=el<HTMLButtonElement>('unlock');
  const error=form.querySelector('.form-error')!;
  const password=readingPassword('unlock-password','show-unlock-password');
  form.oninput=()=>{error.textContent='';};
  form.onsubmit=async e=>{
    e.preventDefault();
    if(submit.disabled)return;
    if(!validReadingPassword(password.input.value)){
      error.textContent=passwordLengthError;password.input.focus();return;
    }
    submit.disabled=password.input.readOnly=true;
    submit.textContent='正在验证…';error.textContent='';
    try {
      const result=await unlockPost(id,password.input.value);
      password.clear();show('gate',false);
      showPost(result.post,false,result.ticket);
    } catch(err) {
      error.textContent=message(err);
      submit.disabled=password.input.readOnly=false;
      submit.textContent='阅读日记';password.input.select();
    }
  };
}

function showPost(post:Post,owner:boolean,ticket?:string) {
  show('article');
  mountMessages(owner,post.id,ticket);
  set('post-title',post.title);
  set('post-date',post.entry_date);
  set('post-body',post.body);
  set('post-visibility',visibility[post.visibility]);
  show('share',post.visibility!=='private');
  el('share').onclick=async()=>{
    const label=el('share').querySelector('span')!;
    try {await navigator.clipboard.writeText(itemURLAbsolute(post.id));label.textContent='已复制';}
    catch {label.textContent='请复制地址栏链接';}
  };
  for(const [index,path] of post.images.entries()) {
    const slot=document.createElement('figure');
    el('post-photos').append(slot);
    const image=document.createElement('img');
    image.alt='日记配图 '+(index+1);
    slot.textContent='图片加载中…';
    getImage(path,ticket).then(blob=>{image.src=toURL(blob);slot.replaceChildren(image);})
      .catch(err=>{slot.textContent=message(err);});
  }
  if(!owner)return;
  if(post.visibility==='password')savedPassword(post);
  show('manage');
  link('edit',editURL(post.id));
  el('delete').onclick=()=>{show('confirm');el('cancel-delete').focus();};
  el('cancel-delete').onclick=()=>{show('confirm',false);el('delete').focus();};
  el('remove').onclick=async()=>{
    const b=el<HTMLButtonElement>('remove');
    b.disabled=true;
    try {await deletePost(post);location.replace(url);}
    catch(err){notice(message(err),true);b.disabled=false;el('status').scrollIntoView();}
  };
}
function itemURLAbsolute(key:string) {return new URL(itemURL(key),location.origin).href;}

async function edit(user:Account|null) {
  if(!user) {
    gate('登录作者账号后，可以写日记、添加照片和选择读者。');
    const day=dateKey(params.get('date'));
    link('sign-in',url+'login/?write=1'+(day?'&date='+day:''));
    return;
  }
  if(!user.owner)return gate('只有作者可以编辑日记。',false);
  const existing=id?await getPost(id):null;
  if(id&&!existing)return gate('日记不存在，可能已被删除。',false);
  const original:Draft=existing ? {...existing,readers:existing.visibility==='shared'?await getReaders(existing.id):[]} : {
    id:crypto.randomUUID(),title:'',body:'',entry_date:dateKey(params.get('date'))||today(),
    visibility:'private',images:[],readers:[],version:0
  };
  const form=el<HTMLFormElement>('editor');
  const field=(name:string)=>form.elements.namedItem(name) as HTMLInputElement;
  const error=form.querySelector<HTMLElement>('.form-error')!;
  const filePicker=el<HTMLInputElement>('files');
  const keep=[...original.images], files:File[]=[];
  const previews = new Map<string|File,string>();
  const scope=field('visibility');
  const password=readingPassword('read-password','show-password');
  const copyPassword=el<HTMLButtonElement>('copy-password');
  let copyHint:number;
  const resetCopy=()=>{
    window.clearTimeout(copyHint);
    copyPassword.textContent='复制密码';
    copyPassword.disabled=!validReadingPassword(password.input.value);
  };
  password.input.oninput=resetCopy;
  copyPassword.onclick=async()=>{
    if(!validReadingPassword(password.input.value))return;
    try{
      await navigator.clipboard.writeText(password.input.value);
      copyPassword.textContent='已复制';
    }catch{
      password.reveal(true);password.input.select();
      copyPassword.textContent='请手动复制';
    }
    copyHint=window.setTimeout(resetCopy,2200);
  };
  const canKeepPassword=original.visibility==='password';
  const hideSaved=existing?.visibility==='password'?savedPassword(existing):undefined;
  if(canKeepPassword)password.input.placeholder='留空保留原密码';
  el('generate-password').onclick=()=>{
    const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    const bytes=crypto.getRandomValues(new Uint8Array(16));
    password.input.value=Array.from(bytes,n=>alphabet[n&63]).join('');
    password.reveal(true);password.input.select();resetCopy();
    dirty=true;error.textContent='';
  };
  field('title').value=original.title;field('date').value=original.entry_date;
  field('body').value=original.body;scope.value=original.visibility;
  field('readers').value=original.readers.join(', ');
  set('editor-heading',id?'编辑日记':'新日记');
  const scopeHints={
    private:'只有你能看到这篇日记和图片。',
    shared:'请填写已开通日记账号的邮箱。仅你和这些读者可见，不会自动发信。',
    password:(canKeepPassword?'留空保留原密码，或输入 8 至 64 个字符更换密码。':'凭链接和阅读密码即可查看，无需账号。')+
      '请勿使用账号密码。保存后可查看阅读密码，请与链接分开发送。',
    public:'所有访客都能阅读正文和查看图片。',
  };
  const saveLabels={private:'私密保存',shared:'保存并分享',password:'保存日记',public:'公开发布'};
  function renderScope() {
    const choice=scope.value as Post['visibility'];
    show('access',choice==='shared');
    field('readers').required=choice==='shared';
    show('reading-access',choice==='password');
    password.input.disabled=choice!=='password';
    if(choice!=='password'){password.clear();hideSaved?.();}
    resetCopy();
    set('access-hint',scopeHints[choice]);
    set('save',saveLabels[choice]);
    set('save-hint',visibility[choice]);
  }
  const count=()=>set('counter',(keep.length+files.length)+' / 12 张 · '+field('body').value.length+' 字');
  function images() {
    const block=el('thumbs');block.replaceChildren();
    for (const [i,key] of [...keep,...files].entries()){
      const part=document.createElement('div'),img=document.createElement('img');
      img.alt='配图 '+(i+1);
      const drop=document.createElement('button');
      drop.type='button';drop.textContent='×';drop.setAttribute('aria-label','移除配图 '+(i+1));
      drop.onclick=()=>{
        if(typeof key==='string')keep.splice(keep.indexOf(key),1);
        else files.splice(files.indexOf(key),1);
        const src=previews.get(key);
        if(src){URL.revokeObjectURL(src);media.delete(src);previews.delete(key);}
        dirty=true;images();
      };
      part.append(img,drop);block.append(part);
      const cached=previews.get(key);
      if(cached)img.src=cached;
      else if(typeof key!=='string') {img.src=toURL(key);previews.set(key,img.src);}
      else getImage(key).then(b=>{
        if(!img.isConnected)return;
        img.src=toURL(b);previews.set(key,img.src);
      }).catch(()=>{img.alt='图片暂不可用';});
    }
    count();
  }
  form.oninput=()=>{dirty=true;count();error.textContent='';};
  scope.onchange=renderScope;
  el('pick').onclick=()=>filePicker.click();
  filePicker.onchange=()=>{
    const added=Array.from(filePicker.files||[]);filePicker.value='';
    if(added.length+files.length+keep.length>12){error.textContent='每篇日记最多添加 12 张图片。';return;}
    if(added.some(f=>!['image/png','image/jpeg','image/webp','image/avif'].includes(f.type)||f.size>20971520||!f.size)){
      error.textContent='支持不超过 20 MiB 的 JPEG、PNG、WebP、AVIF 图片。';return;
    }
    files.push(...added);dirty=true;images();
  };
  function preview(on:boolean){
    hideSaved?.();
    show('preview-text',on);show('writer',!on);show('pick-row',!on);
    form.classList.toggle('previewing',on);
    el('preview').querySelector('span')!.textContent=on?'继续编辑':'预览';
    const target=el('preview-text').children;
    target[0].textContent=field('title').value||'未命名日记';
    target[1].textContent=field('date').value;
    target[2].textContent=field('body').value;
  }
  el('preview').onclick=()=>preview(el('preview-text').hidden);
  form.addEventListener('invalid',()=>preview(false),true);
  form.onsubmit=async e=>{
    e.preventDefault();
    const controls=el<HTMLFieldSetElement>('fields');
    if(controls.disabled)return;
    const readers = scope.value==='shared' ? field('readers').value.split(/[\s,，;；]+/).filter(Boolean) : [];
    if(scope.value==='shared' && (!readers.length || readers.length>50 || readers.some(x=>!/^\S+@[^@\s]+\.[^@\s]+$/.test(x)))){
      preview(false);error.textContent='请填写 1 至 50 个有效邮箱。';field('readers').focus();return;
    }
    const draft:Draft={...original, title:field('title').value,entry_date:field('date').value,body:field('body').value,
      visibility:scope.value as Post['visibility'],readers,images:keep};
    if(draft.visibility==='password'&&(!canKeepPassword||password.input.value)){
      if(!validReadingPassword(password.input.value)){
        preview(false);error.textContent=passwordLengthError;password.input.focus();return;
      }
      draft.readPassword=password.input.value;
    }
    hideSaved?.();
    error.textContent='';controls.disabled=true;set('save','正在保存…');
    try {
      const saved=await savePost(draft,files);
      password.clear();dirty=false;location.replace(itemURL(saved.id));
    }catch(err){controls.disabled=false;error.textContent=message(err);renderScope();}
  };
  renderScope();images();show('editor');
}

async function main() {
  const callback=view==='login' && (params.has('code') || params.has('error') ||
    params.has('error_code') || /(?:^#|&)(?:error|error_code|access_token)=/.test(location.hash));
  if(callback) history.replaceState(null,'',location.pathname);
  if(!configured) {
    if(view==='list'){
      timeline([],null);
      notice();
    } else notice('日记服务尚未开通，暂时无法登录或读写日记。');
    return;
  }
  let failed='';
  if(callback){
    try {await redeemLoginLink(params.get('code')||'',params.get('sb_flow_id'));}
    catch(err){failed=message(err);}
  }
  watchSession(()=>{dirty=false;host.hidden=true;location.reload();});
  const user=await account();
  el('account').querySelector('span')!.textContent=user?'我的账号':'登录';
  notice(failed,!!failed);
  if(view==='login') sessionPage(user,callback&&!failed);
  if(view==='list') timeline(await listPosts(),user);
  if(view==='post') await read(user);
  if(view==='edit') await edit(user);
}
main().catch(err=>{ notice(message(err),true); });
