/* NetPulse Service Worker - 仅缓存应用外壳, 不拦截任何跨域测速请求 */
const CACHE_VERSION = "netpulse-v4";
const SCOPE = self.registration.scope;

// 使用相对 scope 的路径, 适配根目录与 GitHub Pages 子路径部署
const SHELL_URLS = [
    "",
    "index.html",
    "css/style.css",
    "css/netpulse.css",
    "js/main.js",
    "js/netpulse.js",
    "js/nodes.js",
    "js/upload.js",
    "js/music-manifest.js",
    "js/pwa.js",
    "upload/index.html",
    "manifest.json",
    "icons/icon-192.png",
    "icons/icon-512.png",
].map((path) => new URL(path, SCOPE).href);

const FILES_PREFIX = new URL("files/", SCOPE).pathname;
const MUSIC_PREFIX = new URL("music/", SCOPE).pathname;
const HOME_URL = new URL("index.html", SCOPE).href;

self.addEventListener("install", (event) => {
    event.waitUntil(
        caches.open(CACHE_VERSION)
            .then((cache) => cache.addAll(SHELL_URLS))
            .then(() => self.skipWaiting())
    );
});

self.addEventListener("activate", (event) => {
    event.waitUntil(
        caches.keys()
            .then((keys) => Promise.all(
                keys.filter((key) => key !== CACHE_VERSION).map((key) => caches.delete(key))
            ))
            .then(() => self.clients.claim())
    );
});

self.addEventListener("fetch", (event) => {
    const request = event.request;
    if (request.method !== "GET") return;

    let url;
    try {
        url = new URL(request.url);
    } catch (e) {
        return;
    }

    // 绝不拦截跨域请求 (测速节点、IP 接口、连通性探测)
    if (url.origin !== self.location.origin) return;

    // 不缓存测试文件与音乐 (体积大), 避免占用空间并影响流量统计
    if (url.pathname.startsWith(FILES_PREFIX) || url.pathname.startsWith(MUSIC_PREFIX)) return;

    // 页面导航: 网络优先, 离线时回退到已缓存的页面 / 主页
    if (request.mode === "navigate") {
        event.respondWith(
            fetch(request).catch(() =>
                caches.match(request).then((cached) => cached || caches.match(HOME_URL))
            )
        );
        return;
    }

    // 应用外壳: 缓存优先, 未命中则请求并回填
    event.respondWith(
        caches.match(request).then((cached) => cached || fetch(request).then((response) => {
            if (response && response.ok && response.type === "basic") {
                const copy = response.clone();
                caches.open(CACHE_VERSION).then((cache) => cache.put(request, copy));
            }
            return response;
        }))
    );
});
