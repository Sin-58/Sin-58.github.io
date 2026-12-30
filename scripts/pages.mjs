/**
 * Package the static output as a single, offline HTML preview.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('../', import.meta.url));
const output = path.join(here, 'dist');
const read = name => fs.readFileSync(path.join(output, name));
const type = { '.woff2': 'font/woff2', '.webp': 'image/webp', '.svg': 'image/svg+xml' };

function dataURL(file) {
  const mime = type[path.extname(file)];
  if (!mime) throw new Error('Unexpected resource: ' + file);
  return 'data:' + mime + ';base64,' + read(file).toString('base64');
}

let html = read('index.html').toString();
if (!html.includes('src="/images/day.webp"')) {
  throw new Error('This command packages the root domain. Clear BASE_PATH and rebuild.');
}
html = html.replace(/<link rel="stylesheet" href="(\/[^"]+)">/g, (_, file) => {
  const css = read(file).toString().replace(/url\(["']?(\/[^)"']+\.woff2)["']?\)/g, (_, f) => 'url(' + dataURL(f) + ')');
  return '<style>' + css + '</style>';
});
html = html.replace(/<script type="module" src="(\/[^"]+)"><\/script>/g,
  (_, file) => '<script type="module">' + read(file).toString() + '</script>');
html = html.replace(/(src|href)="\/(cat\.svg|images\/[a-z]+\.webp)"/g, (_, attr, name) =>
  attr + '="' + dataURL(name) + '"');
if (html.includes('/_astro/')) throw new Error('Unresolved build assets in index.html');
const license = read('Pixelify-Sans-OFL.txt').toString().replaceAll('--', '- -');
html = html.replace('</head>', '<!--\n' + license + '\n--></head>');
const target = path.resolve(process.argv[3] || 'dist/offline.html');
fs.writeFileSync(target, '<!-- Generated from src/ by npm run offline. -->\n' + html);
console.log('Saved', target);
