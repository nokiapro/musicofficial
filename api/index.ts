import { createServerApp } from '../server.ts';

let appPromise: ReturnType<typeof createServerApp> | null = null;

function getApp() {
  if (!appPromise) {
    appPromise = createServerApp();
  }
  return appPromise;
}

export default async function handler(req: any, res: any) {
  // Defensive path restoration if Vercel rewrote /:slug/:code.html to /api/index?slug=...&code=...
  if (typeof req?.url === 'string' && req.url.startsWith('/api/index')) {
    try {
      const parsed = new URL(req.url, 'http://localhost');
      const slug = (parsed.searchParams.get('slug') || req?.query?.slug || '').toString().trim();
      const code = (parsed.searchParams.get('code') || req?.query?.code || '').toString().trim();
      if (slug && code) {
        parsed.searchParams.delete('slug');
        parsed.searchParams.delete('code');
        const qs = parsed.searchParams.toString();
        req.url = `/${slug}/${code}.html${qs ? `?${qs}` : ''}`;
      }
    } catch {
      // Ignore URL parse error
    }
  }

  const app = await getApp();
  return app(req, res);
}
