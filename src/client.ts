const root = document.documentElement;
const get = (id: string) => document.getElementById(id)!;
const header = get('header'), mode = get('mode'), menu = get('menu');
function setTheme() {
  const dark = root.dataset.mode === 'dark';
  mode.setAttribute('aria-label', dark ? '切换到日间模式' : '切换到夜间模式');
  document.querySelector('meta[name="theme-color"]')!.setAttribute('content', dark ? '#091424' : '#0e2035');
}
mode.onclick = () => {
  root.dataset.mode = root.dataset.mode === 'dark' ? 'light' : 'dark';
  setTheme();
  try { localStorage.setItem('sinccy-mode', root.dataset.mode); } catch {}
};
setTheme();

function setupMusic() {
  const player = get('soundtrack') as HTMLAudioElement;
  const button = get('music'), feedback = get('music-feedback');
  const key = 'sinccy-music';
  let timeout: number;
  function indicate(playing: boolean) {
    button.classList.toggle('playing', playing);
    button.title = playing ? '暂停背景音乐' : '播放背景音乐';
    button.setAttribute('aria-label', button.title);
  }
  function notify(text: string) {
    window.clearTimeout(timeout);
    feedback.textContent = text;
    timeout = window.setTimeout(() => { feedback.textContent = ''; }, 3500);
  }
  async function play() {
    feedback.textContent = '';
    if (player.error) player.load();
    try {
      await player.play();
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      indicate(false);
      notify(error instanceof DOMException && error.name === 'NotAllowedError'
        ? '点按音符继续播放' : '音乐加载失败，请稍后重试');
    }
  }
  player.onplaying = () => indicate(true);
  player.onpause = () => indicate(false);
  player.onerror = () => {
    indicate(false);
    notify('音乐加载失败，请稍后重试');
  };
  button.onclick = () => {
    if (player.paused || player.error) void play();
    else player.pause();
  };

  // Carry an explicit play or pause across page loads in this tab only.
  window.addEventListener('pagehide', () => {
    try {
      sessionStorage.setItem(key, JSON.stringify({
        time: player.currentTime, playing: !player.paused && !player.error,
      }));
    } catch {}
    player.pause();
  });
  window.addEventListener('pageshow', () => {
    try {
      const state = JSON.parse(sessionStorage.getItem(key) || 'null');
      sessionStorage.removeItem(key);
      if (Number.isFinite(state?.time) && state.time > 0) player.currentTime = state.time;
      if (state?.playing === true) void play();
    } catch {}
  });
}
setupMusic();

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

const sky = document.querySelector<HTMLElement>('.sky:not(.landing)');
const section = document.querySelector<HTMLElement>('.sky:not(.landing) + .wrap');
let fadeDistance = 0;

function measureSky() {
  if (!sky || !section) return;
  // Even an empty list should be able to scroll up to the fixed header.
  fadeDistance = Math.max(1, section.offsetTop - header.offsetHeight);
  document.body.style.setProperty('--sky-travel', fadeDistance + 'px');
  sky.classList.add('scrolling');
}

function track() {
  header.classList.toggle('floating', window.scrollY > 24);
  if (sky && fadeDistance) {
    const progress = Math.min(1, Math.max(0, window.scrollY / fadeDistance));
    sky.style.setProperty('--fade', String(progress));
  }
}
function syncPage() {
  if (document.body.dataset.page === 'home' && ['#projects','#notes','#blog'].includes(location.hash)) {
    const link = document.querySelector<HTMLAnchorElement>('[data-nav="' + location.hash.slice(1) + '"]')!;
    location.replace(link.href);
    return;
  }
  try { root.dataset.mode = localStorage.getItem('sinccy-mode') === 'dark' ? 'dark' : 'light'; } catch {}
  setTheme();
  setMenu(false);
  measureSky();
  track();
}
window.addEventListener('resize', () => {
  measureSky();
  track();
});
window.addEventListener('scroll', track, {passive:true});
window.addEventListener('pageshow',syncPage);
window.addEventListener('hashchange',syncPage);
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
if (import.meta.env.PUBLIC_SUPABASE_URL && !['blog','guestbook'].includes(document.body.dataset.page ?? '') && location.protocol !== 'file:') {
  import('./blog/api').then(async api => {
    const update = async () => {
      const user = await api.account().catch(()=>null);
      get('account').querySelector('span')!.textContent = user ? '我的账号' : '登录';
    };
    api.watchSession(update);
    window.addEventListener('pageshow',update);
    await update();
  }).catch(()=>{});
}
