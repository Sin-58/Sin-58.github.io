import './calendar.css';

type View = { focus: string; selected: string | null };
const views = new WeakMap<HTMLElement, View>();
const week = ['一', '二', '三', '四', '五', '六', '日'];
const pad = (n: number) => String(n).padStart(2, '0');
const iso = (d: Date) =>
  [String(d.getFullYear()).padStart(4, '0'), pad(d.getMonth() + 1), pad(d.getDate())].join('-');

// Calendar keys are local civil dates. Parsing YYYY-MM-DD as UTC would shift
// the selected day for visitors west of Greenwich.
function date(year: number, month: number, day: number) {
  const d = new Date(0);
  d.setHours(12, 0, 0, 0);
  d.setFullYear(year, month, day);
  return d;
}

function parse(key: string | null) {
  if (!key || !/^\d{4}-\d{2}-\d{2}$/.test(key)) return null;
  const [y, m, d] = key.split('-').map(Number);
  const result = date(y, m - 1, d);
  return y > 0 && iso(result) === key ? result : null;
}

function shiftMonth(d: Date, by: number) {
  const y = d.getFullYear(), m = d.getMonth() + by;
  const last = date(y, m + 1, 0).getDate();
  return date(y, m, Math.min(d.getDate(), last));
}

function control(text: string, key: string, action: () => void) {
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.dc = key;
  button.textContent = text;
  button.onclick = action;
  return button;
}

export function calendar(
  root: HTMLElement,
  dates: string[],
  selected: string | null,
  change: (value: string | null) => void,
): void {
  const previous = views.get(root);
  const initial = parse(selected);
  const view: View = {
    selected: initial ? selected : null,
    focus: initial && selected !== previous?.selected ? iso(initial) : previous?.focus ?? iso(new Date()),
  };
  views.set(root, view);
  const counts = new Map<string, number>();
  for (const key of dates) counts.set(key, (counts.get(key) ?? 0) + 1);

  function choose(key: string | null) {
    if (key) view.focus = key;
    view.selected = key;
    render(key ?? view.focus);
    change(key);
  }

  function render(restore?: string) {
    const cursor = parse(view.focus)!;
    const y = cursor.getFullYear(), m = cursor.getMonth();
    const first = (date(y, m, 1).getDay() + 6) % 7;
    const length = date(y, m + 1, 0).getDate();
    const today = iso(new Date());
    const title = y + ' 年 ' + (m + 1) + ' 月';
    const host = document.createElement('div');
    host.className = 'diary-calendar';

    function move(to: Date, focus?: string) {
      if (to.getFullYear() < 1 || to.getFullYear() > 9999) return;
      view.focus = iso(to);
      render(focus ?? view.focus);
    }

    function arrow(step: number) {
      const action = step < 0 ? 'prev' : 'next';
      const target = shiftMonth(cursor, step);
      const btn = control('', action, () => move(target, action));
      btn.disabled = target.getFullYear() < 1 || target.getFullYear() > 9999;
      btn.setAttribute('aria-label', step < 0 ? '上个月' : '下个月');
      btn.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="m15 6-6 6 6 6"/></svg>';
      return btn;
    }

    const top = document.createElement('div');
    top.className = 'dc-top';
    const label = document.createElement('strong');
    label.textContent = title;
    label.setAttribute('aria-live', 'polite');
    top.append(arrow(-1), label, arrow(1));
    const grid = document.createElement('table');
    grid.setAttribute('aria-label', title + '日记日历');
    const weekdays = grid.createTHead().insertRow();
    for (const name of week) {
      const th = document.createElement('th');
      th.scope = 'col';
      th.textContent = name;
      th.setAttribute('aria-label', '星期' + name);
      weekdays.append(th);
    }
    const body = grid.createTBody();
    for (let row = 0; row * 7 < first + length; row++) {
      const tr = body.insertRow();
      for (let col = 0; col < 7; col++) {
        const td = tr.insertCell();
        const day = row * 7 + col - first + 1;
        if (day < 1 || day > length) continue;
        const key = iso(date(y, m, day));
        const count = counts.get(key) ?? 0;
        const btn = control(String(day), key, () => {
          view.focus = key;
          choose(key === view.selected ? null : key);
        });
        btn.tabIndex = key === view.focus ? 0 : -1;
        btn.setAttribute('aria-pressed', String(key === view.selected));
        if (key === today) btn.setAttribute('aria-current', 'date');
        if (count) btn.className = 'dc-marked';
        const description = count ? '，' + count + ' 篇日记' : '';
        btn.setAttribute('aria-label', title + day + '日 星期' + week[col] + description);
        btn.onkeydown = e => {
          if (e.altKey || e.metaKey || e.ctrlKey) return;
          const offsets: Record<string, number> = {
            ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7, Home: -col, End: 6 - col,
          };
          if (Object.hasOwn(offsets, e.key)) move(date(y, m, day + offsets[e.key]));
          else if (e.key === 'PageUp' || e.key === 'PageDown') {
            move(shiftMonth(cursor, (e.key === 'PageUp' ? -1 : 1) * (e.shiftKey ? 12 : 1)));
          } else return;
          e.preventDefault();
        };
        td.append(btn);
      }
    }

    const bottom = document.createElement('div');
    bottom.className = 'dc-bottom';
    const legend = document.createElement('span');
    legend.textContent = '有日记';
    const clear = control('清除筛选', 'clear', () => choose(null));
    clear.disabled = !view.selected;
    bottom.append(legend, control('今天', 'today', () => choose(iso(new Date()))), clear);
    host.append(top, grid, bottom);
    root.replaceChildren(host);
    if (restore) {
      const button = host.querySelector<HTMLButtonElement>('[data-dc="' + restore + '"]:enabled')
        ?? host.querySelector<HTMLButtonElement>('tbody button[tabindex="0"]');
      button?.focus({ preventScroll: true });
    }
  }

  const active = document.activeElement;
  render(active instanceof HTMLElement && root.contains(active) ? active.dataset.dc : undefined);
}
