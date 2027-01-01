// Pati Raf PWA Service Worker (v0.4.2.2)
// Persistent dual-cache strategy:
// - pati-raf-static-v1: WASM, JS loader, icons, manifest (preserved across releases; HTTP 304 revalidation)
// - pati-raf-archive-v1: game archive pieces (validated by ETag / archive_files.json; unchanged files are NOT re-downloaded)
const SHELL_CACHE = "pati-raf-shell-v0.4.2.2";
const STATIC_CACHE = "pati-raf-static-v1";
const ARCHIVE_CACHE = "pati-raf-archive-v1";
const KEEP_CACHES = new Set([SHELL_CACHE, STATIC_CACHE, ARCHIVE_CACHE]);

const PRECACHE = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icon_192.png",
  "./icon_512.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => !KEEP_CACHES.has(k))
          .map((k) => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

function isArchivePiece(pathname) {
  return pathname.includes("/archive/") && !pathname.endsWith("/archive_files.json");
}

function isEngineAsset(pathname) {
  return pathname.endsWith(".wasm") ||
    pathname.endsWith("_wasm.js") ||
    pathname.endsWith("/dmloader.js") ||
    pathname.endsWith(".png");
}

async function networkFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  try {
    const res = await fetch(request, { cache: "no-cache" });
    if (res && res.ok) {
      cache.put(request, res.clone());
      return res;
    }
    const cached = await cache.match(request);
    return cached || res;
  } catch (err) {
    const cached = await cache.match(request);
    if (cached) return cached;
    throw err;
  }
}

async function revalidateOrCache(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) {
    // Serve immediately for fast startup and check ETag in background;
    // GitHub Pages returns 304 Not Modified for unchanged files (0 bytes downloaded).
    fetch(request, { cache: "no-cache" })
      .then((res) => {
        if (res && res.ok && res.status === 200) {
          cache.put(request, res.clone());
        }
      })
      .catch(() => {});
    return cached;
  }
  const res = await fetch(request);
  if (res && res.ok) {
    cache.put(request, res.clone());
  }
  return res;
}

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  const isNav = event.request.mode === "navigate" ||
    url.pathname.endsWith("/index.html") ||
    url.pathname.endsWith("/archive_files.json") ||
    url.pathname.endsWith("/manifest.webmanifest");

  if (isNav) {
    event.respondWith(networkFirst(event.request, SHELL_CACHE));
    return;
  }

  if (isArchivePiece(url.pathname)) {
    // Compare against current ETag via no-cache: unchanged pieces return 304 instantly,
    // only modified game*.arcd pieces download fresh bytes.
    event.respondWith(networkFirst(event.request, ARCHIVE_CACHE));
    return;
  }

  if (isEngineAsset(url.pathname)) {
    event.respondWith(revalidateOrCache(event.request, STATIC_CACHE));
    return;
  }

  event.respondWith(revalidateOrCache(event.request, SHELL_CACHE));
});
