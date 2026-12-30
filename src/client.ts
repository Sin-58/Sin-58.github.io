const root = document.documentElement;
const get = (id: string) => document.getElementById(id)!;
const header = get('header'), mode = get('mode'), menu = get('menu');
const nav = Array.from(document.querySelectorAll<HTMLAnchorElement>('nav a'));
const sections = nav.map(a => get(a.hash.slice(1)));
function setTheme() {
  const dark = root.dataset.mode === 'dark';
  mode.setAttribute('aria-label', dark ? '切换到日间模式' : '切换到夜间模式');
  document.querySelector('meta[name="theme-color"]')!.setAttribute('content', dark ? '#030f2c' : '#abe3fc');
}
mode.onclick = () => {
  root.dataset.mode = root.dataset.mode === 'dark' ? 'light' : 'dark';
  setTheme();
  try { localStorage.setItem('sinccy-mode', root.dataset.mode); } catch {}
};
setTheme();

function setMenu(open: boolean) {
  header.classList.toggle('open', open);
  menu.setAttribute('aria-label',open ? '收起导航' : '展开导航');
  menu.setAttribute('aria-expanded',String(open));
}
menu.onclick = () => setMenu(!header.classList.contains('open'));
document.addEventListener('click', e => {
  if (!(e.target as Element).closest('#menu')) setMenu(false);
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && header.classList.contains('open')) {
    setMenu(false);
    menu.focus();
  }
});
header.addEventListener('focusout', e => {
  if (e.relatedTarget instanceof Node && !header.contains(e.relatedTarget)) setMenu(false);
});
window.matchMedia('(max-width:720px)').onchange = () => setMenu(false);
function track() {
  header.classList.toggle('floating', window.scrollY > 14);
  let active = 0;
  sections.forEach((el,i) => { if (el.getBoundingClientRect().top <= header.offsetHeight+35) active = i; });
  if (window.scrollY + innerHeight >= root.scrollHeight-3 && window.scrollY>0) {
    active = location.hash === '#notes' ? 2 : 3;
  }
  nav.forEach((a,i) => {
    if (i === active) a.setAttribute('aria-current','location');
    else a.removeAttribute('aria-current');
  });
}
window.addEventListener('scroll',track,{passive:true});
window.addEventListener('resize',track);
track();

// A dialog has a shareable URL. Follow links inside it without stacking modals.
const dialogs = Array.from(document.querySelectorAll<HTMLDialogElement>('dialog'));
function targetDialog(hash: string) {
  return dialogs.find(item => '#' + item.id === hash);
}
function syncDialog() {
  const next = targetDialog(location.hash);
  for (const dlg of dialogs) {
    if (dlg.open && dlg !== next) dlg.close();
  }
  if (next && !next.open) {
    next.showModal();
    next.scrollTop = 0;
  }
  track();
}
function dismiss() {
  if (history.state?.overlay) history.back();
  else {
    history.replaceState(null,'',location.pathname + location.search);
    syncDialog();
  }
}
for (const dlg of dialogs) {
  dlg.querySelector<HTMLButtonElement>('.close')!.onclick = dismiss;
  dlg.addEventListener('cancel', e => { e.preventDefault(); dismiss(); });
  dlg.onclick = e => { if (e.target === dlg) dismiss(); };
}
for (const link of document.querySelectorAll<HTMLAnchorElement>('a[href^="#"]')) {
  if (!targetDialog(link.hash)) continue;
  link.onclick = e => {
    if (e.ctrlKey || e.shiftKey || e.metaKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    if (targetDialog(location.hash)) history.replaceState(history.state,'',link.hash);
    else history.pushState({overlay:true},'',link.hash);
    syncDialog();
  };
}
window.addEventListener('hashchange',syncDialog);
window.addEventListener('popstate',syncDialog);
syncDialog();

const copy = get('copy');
let reset: number;
copy.onclick = async () => {
  const feedback = get('feedback');
  try {
    await navigator.clipboard.writeText(copy.dataset.address!);
    feedback.textContent = '邮箱地址已复制';
  } catch {
    const range = document.createRange();
    range.selectNodeContents(document.querySelector('#contact a[href^="mailto"] span')!);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    feedback.textContent = '已选中邮箱地址，请手动复制';
  }
  window.clearTimeout(reset);
  reset = window.setTimeout(() => {feedback.textContent = '';},3200);
};
