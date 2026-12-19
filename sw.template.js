// Generated into dist/sw.js at build time. Its scope is the folder it is served from.
// Caches are per scope: other deployments on the same origin (another subpath) keep theirs.
const PREFIX = `flunkyball ${self.registration.scope} `;
const CACHE = `${PREFIX}__VERSION__`;
const FILES = __FILES__;

// cache: 'reload' skips the HTTP cache, so a fresh deploy never precaches a stale index.html
// next to the new hashed files.
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE)
    .then((c) => c.addAll(FILES.map((u) => new Request(u, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Only this build's cache answers, so a cache left by an older build can never be served.
// Pages: network first, so a new deploy shows up; offline falls back to the cached page.
// Everything else: cache first, since built files are content-hashed.
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).catch(() => caches.open(CACHE).then((c) => c.match('./', { ignoreSearch: true }))));
    return;
  }
  e.respondWith(caches.open(CACHE).then((c) => c.match(req)).then((hit) => hit || fetch(req)));
});
