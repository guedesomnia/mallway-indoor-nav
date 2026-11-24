// Service worker do Por Aqui: o app abre e navega sem internet depois da primeira visita.
// - código do app (/assets, hash no nome): cache primeiro, nunca muda;
// - página (navegação): rede primeiro, cópia guardada se a rede falhar;
// - mapa publicado (/p/.../latest.json): rede primeiro, cópia guardada se a rede falhar;
// - plantas e versões (/p/.../floors, /p/.../vN.json): cache primeiro (o nome muda quando o conteúdo muda);
// - /api e /auth: nunca guardados (dados da equipe e sessão).
const CACHE = 'mallway-app-v1';

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (key.startsWith('mallway-app-') && key !== CACHE) await caches.delete(key);
      }
      await self.clients.claim();
    })(),
  );
});

async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) cache.put(request, res.clone());
  return res;
}

async function networkFirst(request, fallbackUrl) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(request);
    if (res.ok) cache.put(fallbackUrl ?? request, res.clone());
    return res;
  } catch (err) {
    const hit = await cache.match(fallbackUrl ?? request);
    if (hit) return hit;
    throw err;
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/auth/')) return;

  if (request.mode === 'navigate') {
    // Todas as rotas do app são a mesma página; guarda uma cópia só de "/".
    event.respondWith(networkFirst(request, '/'));
    return;
  }
  if (url.pathname.startsWith('/assets/') || /^\/p\/[^/]+\/(floors\/|v\d+\.json$)/.test(url.pathname)) {
    event.respondWith(cacheFirst(request));
    return;
  }
  if (/^\/p\/[^/]+\/latest\.json$/.test(url.pathname)) {
    event.respondWith(networkFirst(request));
  }
});
