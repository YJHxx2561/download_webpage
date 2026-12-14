// NetPulse PWA 注册 (纯前端, Service Worker 在 HTTPS 或 localhost 下生效)
(function () {
    "use strict";
    if (!("serviceWorker" in navigator)) return;
    const swUrl = new URL("sw.js", document.baseURI).href;
    window.addEventListener("load", () => {
        navigator.serviceWorker.register(swUrl).catch((err) => {
            console.warn("[NetPulse] Service Worker 注册失败:", err);
        });
    });
})();
