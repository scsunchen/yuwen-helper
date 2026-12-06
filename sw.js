/* ==================================================================
 * Service Worker — 小学语文预习小助手
 * 策略：
 *   - 页面骨架（html/css/js/lib）：stale-while-revalidate，秒开 + 后台更新
 *   - 数据（JSON）：cache-first，教材/笔顺数据基本不变，缓存后离线可用
 *   - 首次访问后，全部已加载资源均可离线使用
 * ================================================================== */

const VERSION = 'v2.28.0';
const STATIC_CACHE = `yw-static-${VERSION}`;
const DATA_CACHE = `yw-data-${VERSION}`;

// 安装时预缓存应用骨架 + 版本清单（体积很小）
const PRECACHE = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './lib/hanzi-writer.min.js',
  './manifest.webmanifest',
  './data/textbook/textbooks.json',
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(STATIC_CACHE)
      .then((c) => c.addAll(PRECACHE))
      .then(() => self.skipWaiting())
      .catch(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          // 音频缓存 yw-audio-* 由前端自行管理，内容哈希命名，不随版本升级清空
          .filter((k) => k !== STATIC_CACHE && k !== DATA_CACHE && !k.startsWith('yw-audio-'))
          .map((k) => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== location.origin) return; // 跨域（如 CDN 兜底）交给浏览器

  // mp3 由前端完整下载并自行缓存（audioBlobUrl）。SW 不拦截，避免把缓存的
  // 200 响应答给带 Range 的媒体请求，或误存 206 片段导致定制 WebView 静默无声。
  // JSON 映射表仍走下面的 cache-first，离线可用。
  if (/\.mp3($|\?)/i.test(url.pathname + url.search)) return;

  const isData = url.pathname.includes('/data/');

  if (isData) {
    // 数据：缓存优先，命中即离线可用
    e.respondWith(
      caches.match(req).then((hit) => {
        if (hit) return hit;
        return fetch(req).then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(DATA_CACHE).then((c) => c.put(req, copy));
          }
          return res;
        }).catch(() => caches.match('./index.html'));
      })
    );
    return;
  }

  // 骨架资源：stale-while-revalidate
  e.respondWith(
    caches.match(req).then((hit) => {
      const net = fetch(req).then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(STATIC_CACHE).then((c) => c.put(req, copy));
        }
        return res;
      }).catch(() => hit);
      return hit || net;
    })
  );
});
