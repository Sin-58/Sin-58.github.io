import { defineConfig } from 'astro/config';

// PUBLIC_ variables are embedded in browser assets. Reject a server key
// before Vite can expose it, and fail deployment on incomplete configuration.
const key = process.env.PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();
const endpoint = process.env.PUBLIC_SUPABASE_URL?.trim();
if ((key || endpoint || (process.env.GITHUB_ACTIONS && process.env.SITE_URL)) &&
    (!/^sb_publishable_[A-Za-z0-9_-]+$/.test(key || '') || !/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(endpoint || ''))) {
  throw new Error('Check PUBLIC_SUPABASE_URL and PUBLIC_SUPABASE_PUBLISHABLE_KEY.');
}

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
