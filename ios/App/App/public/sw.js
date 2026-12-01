const CACHE_NAME = 'ghosti-pwa-v20261201-v32';
const IMMUTABLE_HASHED_ASSET_RX = /^\/assets\/.+-[A-Za-z0-9_-]{6,}\.(?:js|css|wasm|png|jpg|jpeg|webp|svg|woff2?)$/i;

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  // [시크릿 창·신규 방문자 10초 2중 로딩 근본 해결]:
  // 최초 SW 활성화 시 client.navigate(client.url)로 멀쩡히 로드된 페이지를 강제 리로드하던 동작을 제거합니다.
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (
    url.hostname === '127.0.0.1' ||
    url.hostname === 'localhost' ||
    url.pathname.startsWith('/__') ||
    url.hostname.includes('huggingface.co')
  ) {
    return;
  }
  // [ERR_FAILED 근본 해결 — 2026-12-01]:
  // HTML navigate 요청은 이미 Netlify Cache-Control: no-cache,no-store,must-revalidate 헤더로 최신 배포본이 보장되므로
  // SW가 event.respondWith(fetch(..., { cache: 'no-store' }).catch(() => caches.match(...)))로 가로채
  // undefined를 반환하며 크롬 ERR_FAILED 화면으로 뻗는 사고를 원천 차단하기 위해 브라우저 순정 네트워크로 통과시킵니다.
  if (
    event.request.mode === 'navigate' ||
    url.pathname === '/' ||
    url.pathname.endsWith('.html')
  ) {
    return;
  }
  // Content-hashed immutable Vite bundles (/assets/*-<hash>.js|css) -> Cache-First for <2ms --app startup
  // (배포 교체 직후 구 해시 청크가 SPA fallback(text/html)으로 내려올 때는 절대 캐시 오염시키지 않고 404 반환해 자동 리로드 복구가 작동하게 보장)
  if (url.origin === self.location.origin && IMMUTABLE_HASHED_ASSET_RX.test(url.pathname)) {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        cache.match(event.request).then((hit) => {
          if (hit) {
            const hitType = (hit.headers.get('content-type') || '').toLowerCase();
            if (!hitType.includes('text/html')) return hit;
            void cache.delete(event.request);
          }
          return fetch(event.request)
            .then((res) => {
              if (!res) return Response.error();
              const ct = (res.headers.get('content-type') || '').toLowerCase();
              if (ct.includes('text/html')) {
                // 배포 직후 CDN 엣지 전파 찰나에 SPA HTML이 immutable HTTP 디스크 캐시에 잘못 박힌 경우,
                // { cache: 'reload' }로 브라우저 디스크 캐시를 즉시 우회·덮어써서 실제 JS/CSS 청크가 있으면 무오류 복구!
                return fetch(event.request, { cache: 'reload' })
                  .then((freshRes) => {
                    if (!freshRes) {
                      return new Response('', { status: 404, statusText: 'Stale Chunk' });
                    }
                    const freshCt = (freshRes.headers.get('content-type') || '').toLowerCase();
                    if (freshCt.includes('text/html')) {
                      return new Response('', { status: 404, statusText: 'Stale Chunk' });
                    }
                    if (freshRes.ok) {
                      cache.put(event.request, freshRes.clone());
                    }
                    return freshRes;
                  })
                  .catch(() => new Response('', { status: 404, statusText: 'Stale Chunk' }));
              }
              if (res.ok) {
                cache.put(event.request, res.clone());
              }
              return res;
            })
            .catch(() => Response.error());
        })
      )
    );
    return;
  }
  // 그 외 일반 리소스 요청도 불필요하게 SW가 가로채 undefined(ERR_FAILED)를 반환하지 않도록 브라우저 순정 통과
  return;
});
