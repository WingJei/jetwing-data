// Web preview helper. The browser database needs a "cross-origin isolated" page, which simple
// hosts such as GitHub Pages can't switch on. This file runs twice:
// - on the page: installs itself as a service worker, then reloads once;
// - as the service worker: adds the two isolation headers to every response from this site.
if (typeof window === 'undefined') {
  self.addEventListener('install', () => self.skipWaiting());
  self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
  self.addEventListener('fetch', (event) => {
    const req = event.request;
    if (req.cache === 'only-if-cached' && req.mode !== 'same-origin') return;
    event.respondWith(
      fetch(req).then((res) => {
        if (res.status === 0) return res;
        const headers = new Headers(res.headers);
        headers.set('Cross-Origin-Embedder-Policy', 'require-corp');
        headers.set('Cross-Origin-Opener-Policy', 'same-origin');
        headers.set('Cross-Origin-Resource-Policy', 'same-origin');
        return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
      }),
    );
  });
} else if (!window.crossOriginIsolated && 'serviceWorker' in navigator && window.isSecureContext) {
  const tried = sessionStorage.getItem('coi-reloaded');
  navigator.serviceWorker.register(document.currentScript.src).then((reg) => {
    const reload = () => {
      if (tried) return; // reload at most once, so a browser that can't isolate never loops
      sessionStorage.setItem('coi-reloaded', '1');
      location.reload();
    };
    if (reg.active && !navigator.serviceWorker.controller) reload();
    navigator.serviceWorker.addEventListener('controllerchange', reload);
  });
}
