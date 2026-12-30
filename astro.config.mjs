import { defineConfig } from 'astro/config';

// GitHub Actions supplies the actual Pages origin and project path at build time.
const site = process.env.SITE_URL || 'https://sin-58.github.io';
const path = (process.env.BASE_PATH || '').replace(/^\/+|\/+$/g, '');

export default defineConfig({
  output: 'static',
  site,
  base: path ? `/${path}/` : '/',
  trailingSlash: 'always',
  devToolbar: { enabled: false },
});
