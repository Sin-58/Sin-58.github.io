const root = document.documentElement;
const get = (id: string) => document.getElementById(id)!;
const header = get('header'), mode = get('mode'), menu = get('menu');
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

const home = document.body.dataset.page === 'home';
const homeLink = document.querySelector<HTMLAnchorElement>('[data-nav="home"]')!;
const aboutLink = document.querySelector<HTMLAnchorElement>('[data-nav="about"]')!;

function track() {
  header.classList.toggle('floating', window.scrollY > 14 || !document.querySelector('.hero'));
  if (!home) return;
  const atEnd = window.scrollY + innerHeight >= root.scrollHeight - 3;
  const about = atEnd && (window.scrollY > 0 || ['#about', '#contact'].includes(location.hash));
  if (about) {
    aboutLink.setAttribute('aria-current', 'location');
    homeLink.removeAttribute('aria-current');
  } else {
    homeLink.setAttribute('aria-current', 'page');
    aboutLink.removeAttribute('aria-current');
  }
}
function syncPage() {
  // Keep existing bookmarks to the two sections usable.
  if (home && (location.hash === '#projects' || location.hash === '#notes')) {
    const link = document.querySelector<HTMLAnchorElement>('[data-nav="' + location.hash.slice(1) + '"]')!;
    location.replace(link.href);
    return;
  }
  try { root.dataset.mode = localStorage.getItem('sinccy-mode') === 'dark' ? 'dark' : 'light'; } catch {}
  setTheme();
  setMenu(false);
  track();
}
window.addEventListener('scroll', track, { passive: true });
window.addEventListener('resize', track);
window.addEventListener('pageshow', syncPage);
window.addEventListener('hashchange', syncPage);
syncPage();

const copy = document.getElementById('copy');
let reset: number;
if (copy) copy.onclick = async () => {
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
