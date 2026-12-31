/**
 * Bundle the static home, projects and notes for file:// navigation.
 * Blog, account and guestbook links stay online.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('../', import.meta.url));
const output = path.join(here, 'dist');
const target = path.resolve(process.argv[3] || 'dist/offline.html');
const { dir, name } = path.parse(target);
const pagesDir = path.join(dir, name + '-pages');
const type = {
  '.mp3': 'audio/mpeg',
  '.woff2': 'font/woff2', '.webp': 'image/webp', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.avif': 'image/avif',
};

function read(file) {
  const fullPath = path.join(output, file);
  if (!fullPath.startsWith(output + path.sep)) throw new Error('Invalid resource: ' + file);
  return fs.readFileSync(fullPath);
}

function dataURL(file) {
  const mime = type[path.extname(file)];
  if (!mime) throw new Error('Unexpected resource: ' + file);
  return 'data:' + mime + ';base64,' + read(file).toString('base64');
}

if (process.env.BASE_PATH?.replaceAll('/', '')) {
  throw new Error('This command packages the root domain. Clear BASE_PATH and rebuild.');
}

// Collect the site routes before writing anything. Skip previous offline builds.
const routes = new Map([['/', target]]);
for (const section of ['projects', 'notes']) {
  for (const file of fs.globSync(section + '/**/index.html', { cwd: output })) {
    const route = '/' + file.split(path.sep).join('/').slice(0, -'index.html'.length);
    routes.set(route, path.join(pagesDir, file));
  }
}

function localLink(from, href) {
  const [, pathname, suffix] = href.match(/^([^?#]*)(.*)$/);
  const route = decodeURIComponent(pathname).replace(/(?:\/index\.html|\/)?$/, '/');
  if (route.startsWith('/blog/') || route.startsWith('/guestbook/')) return 'https://sin-58.github.io' + href;
  const destination = routes.get(route);
  if (!destination) return href;
  if (destination === from && suffix.startsWith('#')) return suffix;
  const relative = path.relative(path.dirname(from), destination);
  return relative.split(path.sep).map(encodeURIComponent).join('/') + suffix;
}

const license = read('Lora-OFL.txt').toString().replaceAll('--', '- -');
for (const [route, destination] of routes) {
  let html = read(route + 'index.html').toString();
  html = html.replace(/(<a\b[^>]*?\shref=")(\/(?!\/)[^"]*)"/g,
    (_, before, href) => before + localLink(destination, href) + '"');
  html = html.replace(/<link rel="stylesheet" href="(\/[^"]+)">/g,
    (_, file) => '<style>' + read(file).toString() + '</style>');
  html = html.replace(/url\(["']?(\/(?!\/)[^)"']+)["']?\)/g,
    (_, file) => 'url(' + dataURL(file) + ')');
  html = html.replace(/<script type="module" src="(\/[^"]+)"><\/script>/g,
    (_, file) => '<script type="module">' + read(file).toString() + '</script>');
  html = html.replace(/(src|href)="(\/(?!\/)[^"]+\.(?:svg|webp|png|jpe?g|avif|woff2|mp3))"/gi,
    (_, attr, file) => attr + '="' + dataURL(file) + '"');
  if (html.includes('/_astro/')) throw new Error('Unresolved build assets in ' + route);
  html = html.replace('</head>', '<!--\n' + license + '\n--></head>');
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.writeFileSync(destination, '<!-- Generated from src/ by npm run offline. -->\n' + html);
  console.log('Saved', destination);
}
