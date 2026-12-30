// Public (browser) address and key of the game's own Supabase project. The key opens nothing by itself:
// every table is locked, and the functions in supabase/001_ops.sql decide what a caller may do.
const local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? new URLSearchParams(location.search).get('api') : null;
export const SB_URL = local ?? 'https://wiseszamoeumcbfujzfe.supabase.co';
export const SB_KEY = 'sb_publishable_s41yM441QYFETWtZ9W0iOg_sF6_wj3b';
export const VERSION = '3.0';
