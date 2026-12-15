// NetPulse Upload - 纯静态上行流量消耗器 (无任何后端函数)
(function () {
    "use strict";

    const $ = (id) => document.getElementById(id);
    const STORAGE_KEY = "netpulse.upload.settings.v1";
    const THEME_KEY = "theme";

    const IDS = [
        "themeToggle", "target", "customUrl", "targetPreview", "threads", "threadsValue",
        "mode", "chunkSize", "speedLimit", "speedUnit", "maxBytes", "maxSeconds", "maxRequests",
        "wakeLock", "startBtn", "stopBtn", "statusText", "runState", "statusDot",
        "statsCard", "trafficCard", "statBytes", "statLimit", "progressFill",
        "statSpeed", "statSpeedSub", "statRequests", "statErrors", "statDuration",
        "statAvg", "statLatency", "statBandwidth", "chartHint", "speedChart", "toast",
    ];
    const els = {};

    const state = {
        running: false,
        bytes: 0,
        requests: 0,
        errors: 0,
        consecutiveErrors: 0,
        latencies: [],
        samples: [],
        startedAt: 0,
        stoppedAt: 0,
        controller: null,
        timer: null,
        wakeLock: null,
        limiter: null,
        chunkByteSize: 0,
        speedEma: 0,
        lastTickTime: 0,
        lastTickBytes: 0,
    };

    // ===== 工具函数 =====

    function sleep(ms) {
        return new Promise((resolve) => setTimeout(resolve, ms));
    }

    function showToast(message) {
        if (!els.toast) return;
        els.toast.textContent = message;
        els.toast.classList.add("show");
        clearTimeout(showToast._timer);
        showToast._timer = setTimeout(() => els.toast.classList.remove("show"), 2200);
    }

    function formatBytes(bytes) {
        if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
        const units = ["B", "KB", "MB", "GB", "TB"];
        let value = bytes;
        let i = 0;
        while (value >= 1024 && i < units.length - 1) {
            value /= 1024;
            i++;
        }
        const digits = i === 0 ? 0 : value < 10 ? 2 : 1;
        return value.toFixed(digits) + " " + units[i];
    }

    function formatDuration(ms) {
        const total = Math.max(0, Math.floor(ms / 1000));
        const pad = (n) => String(n).padStart(2, "0");
        const h = Math.floor(total / 3600);
        const m = Math.floor((total % 3600) / 60);
        const s = total % 60;
        return h > 0 ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
    }

    function clampInt(value, min, max, fallback) {
        const n = parseInt(value, 10);
        return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
    }

    function nonNeg(value) {
        const n = parseFloat(value);
        return Number.isFinite(n) && n > 0 ? n : 0;
    }

    function cssVar(name) {
        try {
            return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
        } catch (e) {
            return "";
        }
    }

    /** 多线程共享的令牌桶限速器 */
    function createLimiter(rateBytes) {
        if (!Number.isFinite(rateBytes) || rateBytes <= 0) return null;
        let tokens = rateBytes;
        let lastRefill = performance.now();
        let queue = Promise.resolve();
        return {
            rate: rateBytes,
            async wait(bytes) {
                if (!(bytes > 0)) return;
                const previous = queue;
                let release;
                queue = new Promise((resolve) => { release = resolve; });
                await previous;
                try {
                    const refill = () => {
                        const now = performance.now();
                        tokens = Math.min(rateBytes, tokens + ((now - lastRefill) / 1000) * rateBytes);
                        lastRefill = now;
                    };
                    refill();
                    if (tokens < bytes) {
                        await sleep(((bytes - tokens) / rateBytes) * 1000);
                        refill();
                    }
                    tokens = Math.max(0, tokens - bytes);
                } finally {
                    release();
                }
            },
        };
    }

    function parseSpeedLimit() {
        const value = parseFloat(els.speedLimit.value);
        if (!Number.isFinite(value) || value <= 0) return 0;
        const unit = els.speedUnit.value;
        if (unit === "MB") return value * 1024 * 1024;
        if (unit === "Mbps") return (value * 1000 * 1000) / 8;
        return value * 1024;
    }

    // ===== 目标与设置 =====

    function resolveTarget(showError) {
        const preset = els.target.value;
        const raw = preset === "custom" ? els.customUrl.value.trim() : preset;
        if (!raw) {
            if (showError) showToast("请先填写上传目标");
            return null;
        }
        let url;
        try {
            url = new URL(raw, window.location.href);
        } catch (e) {
            if (showError) showToast("地址格式不正确");
            return null;
        }
        if (url.protocol !== "http:" && url.protocol !== "https:") {
            if (showError) showToast("仅支持 http / https 地址");
            return null;
        }
        return url;
    }

    function updatePreview() {
        const url = resolveTarget(false);
        els.targetPreview.textContent = url ? url.href : "未设置";
    }

    function syncTargetFields() {
        els.customUrl.hidden = els.target.value !== "custom";
    }

    function loadSettings() {
        let saved = {};
        try {
            saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}") || {};
        } catch (e) {
            saved = {};
        }
        [
            "target", "customUrl", "threads", "mode", "chunkSize", "speedLimit",
            "speedUnit", "maxBytes", "maxSeconds", "maxRequests",
        ].forEach((id) => {
            if (saved[id] !== undefined && saved[id] !== null && els[id]) els[id].value = saved[id];
        });
        if (typeof saved.wakeLock === "boolean") els.wakeLock.checked = saved.wakeLock;
        if (!els.target.value) els.target.value = "https://httpbin.org/post";
        els.threadsValue.textContent = els.threads.value;
        syncTargetFields();
        updatePreview();
    }

    function saveSettings() {
        const data = {};
        [
            "target", "customUrl", "threads", "mode", "chunkSize", "speedLimit",
            "speedUnit", "maxBytes", "maxSeconds", "maxRequests",
        ].forEach((id) => { data[id] = els[id].value; });
        data.wakeLock = els.wakeLock.checked;
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
        } catch (e) { /* ignore */ }
    }

    function applyTheme(theme) {
        document.documentElement.setAttribute("data-theme", theme);
        const meta = document.querySelector('meta[name="theme-color"]');
        if (meta) meta.setAttribute("content", theme === "dark" ? "#0d1117" : "#ffffff");
        drawChart();
    }

    function initTheme() {
        const media = window.matchMedia("(prefers-color-scheme: light)");
        const onSystemChange = (event) => {
            let saved = null;
            try { saved = localStorage.getItem(THEME_KEY); } catch (e) { /* ignore */ }
            if (saved === "light" || saved === "dark") return;
            applyTheme(event.matches ? "light" : "dark");
        };
        if (media.addEventListener) media.addEventListener("change", onSystemChange);
        else if (media.addListener) media.addListener(onSystemChange);

        els.themeToggle.addEventListener("click", () => {
            const current = document.documentElement.getAttribute("data-theme") || "dark";
            const next = current === "dark" ? "light" : "dark";
            applyTheme(next);
            try { localStorage.setItem(THEME_KEY, next); } catch (e) { /* ignore */ }
        });
    }

    // ===== 统计与图表 =====

    function renderStats() {
        els.statBytes.textContent = formatBytes(state.bytes);

        const maxBytes = nonNeg(els.maxBytes.value) * 1024 * 1024;
        if (maxBytes > 0) {
            const pct = Math.min(100, (state.bytes / maxBytes) * 100);
            els.statLimit.textContent = `${pct.toFixed(1)}% / 上限 ${formatBytes(maxBytes)}`;
            els.progressFill.style.width = pct + "%";
        } else {
            els.statLimit.textContent = "未设置上限";
            els.progressFill.style.width = "0%";
        }

        els.statSpeed.textContent = formatBytes(state.speedEma) + "/s";
        els.statSpeedSub.textContent = (state.speedEma * 8 / 1e6).toFixed(1) + " Mbps";
        els.statRequests.textContent = String(state.requests);
        els.statErrors.textContent = "失败 " + state.errors;

        const endAt = state.running ? Date.now() : (state.stoppedAt || Date.now());
        const duration = state.startedAt ? endAt - state.startedAt : 0;
        els.statDuration.textContent = formatDuration(duration);
        els.statAvg.textContent = formatBytes(duration > 0 ? state.bytes / (duration / 1000) : 0) + "/s";

        const latency = state.latencies.length
            ? state.latencies.reduce((a, b) => a + b, 0) / state.latencies.length
            : 0;
        els.statLatency.textContent = latency ? Math.round(latency) + " ms" : "-";

        const rate = parseSpeedLimit();
        els.statBandwidth.textContent = rate > 0 ? formatBytes(rate) + "/s" : "不限速";
    }

    function drawChart() {
        const canvas = els.speedChart;
        const ctx = canvas && canvas.getContext("2d");
        if (!ctx) return;

        const w = canvas.clientWidth || 600;
        const h = canvas.clientHeight || 200;
        const dpr = window.devicePixelRatio || 1;
        const pw = Math.max(1, Math.floor(w * dpr));
        const ph = Math.max(1, Math.floor(h * dpr));
        if (canvas.width !== pw || canvas.height !== ph) {
            canvas.width = pw;
            canvas.height = ph;
        }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, w, h);

        const primary = cssVar("--primary") || "#2f81f7";
        const muted = cssVar("--text-muted") || "#8b949e";
        const grid = cssVar("--border") || "#30363d";
        const padL = 48, padR = 12, padT = 12, padB = 24;
        const plotW = Math.max(10, w - padL - padR);
        const plotH = Math.max(10, h - padT - padB);

        const samples = state.samples;
        const peak = samples.reduce((max, s) => Math.max(max, s.v), 0);
        els.chartHint.textContent = "最近 60 秒 · 峰值 " + formatBytes(peak) + "/s";
        const maxV = Math.max(1, peak) * 1.2;

        ctx.font = "11px system-ui, sans-serif";
        ctx.textAlign = "right";
        ctx.textBaseline = "middle";
        for (let i = 0; i <= 4; i++) {
            const y = padT + (plotH * i) / 4;
            ctx.strokeStyle = grid;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(padL, y);
            ctx.lineTo(padL + plotW, y);
            ctx.stroke();
            ctx.fillStyle = muted;
            ctx.fillText(formatBytes(maxV * (1 - i / 4)) + "/s", padL - 6, y);
        }
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        ctx.fillStyle = muted;
        ctx.fillText("-60s", padL + 2, padT + plotH + 6);
        ctx.fillText("现在", padL + plotW - 2, padT + plotH + 6);

        if (samples.length < 2) {
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText("等待数据…", padL + plotW / 2, padT + plotH / 2);
            return;
        }

        const now = performance.now();
        const points = samples.map((s) => ({
            x: padL + plotW * Math.max(0, 1 - (now - s.t) / 60000),
            y: padT + plotH * (1 - Math.min(1, s.v / maxV)),
        }));

        ctx.beginPath();
        ctx.moveTo(points[0].x, padT + plotH);
        points.forEach((p) => ctx.lineTo(p.x, p.y));
        ctx.lineTo(points[points.length - 1].x, padT + plotH);
        ctx.closePath();
        ctx.globalAlpha = 0.16;
        ctx.fillStyle = primary;
        ctx.fill();
        ctx.globalAlpha = 1;

        ctx.beginPath();
        points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
        ctx.strokeStyle = primary;
        ctx.lineWidth = 2;
        ctx.lineJoin = "round";
        ctx.stroke();

        const last = points[points.length - 1];
        ctx.beginPath();
        ctx.arc(last.x, last.y, 3, 0, Math.PI * 2);
        ctx.fillStyle = primary;
        ctx.fill();
    }

    function tick() {
        if (!state.running) return;
        const now = performance.now();
        const dt = (now - state.lastTickTime) / 1000;
        const deltaBytes = state.bytes - state.lastTickBytes;
        state.lastTickTime = now;
        state.lastTickBytes = state.bytes;
        const instant = dt > 0 ? deltaBytes / dt : 0;
        state.speedEma = state.speedEma ? state.speedEma * 0.6 + instant * 0.4 : instant;
        state.samples.push({ t: now, v: state.speedEma });
        while (state.samples.length && now - state.samples[0].t > 60000) state.samples.shift();
        renderStats();
        drawChart();
    }

    // ===== 控制逻辑 =====

    function setRunningState(running) {
        if (!els.statusDot) return;
        els.statusDot.classList.toggle("running", running);
        els.runState.lastChild.textContent = running ? "运行中" : "就绪";
        els.trafficCard.classList.toggle("stat-active", running);
    }

    function stop(reason) {
        if (!state.running) return true;
        state.running = false;
        state.stoppedAt = Date.now();
        if (state.controller) {
            try { state.controller.abort(); } catch (e) { /* ignore */ }
        }
        if (state.timer) {
            clearInterval(state.timer);
            state.timer = null;
        }
        releaseWakeLock();
        state.limiter = null;
        setRunningState(false);
        els.startBtn.disabled = false;
        els.stopBtn.disabled = true;
        els.statusText.textContent = reason || "已停止";
        if (reason) showToast(reason);
        renderStats();
        drawChart();
        return true;
    }

    function checkStop() {
        const maxBytes = nonNeg(els.maxBytes.value) * 1024 * 1024;
        const maxSeconds = nonNeg(els.maxSeconds.value);
        const maxRequests = nonNeg(els.maxRequests.value);
        if (maxBytes > 0 && state.bytes >= maxBytes) return stop("已达到流量上限,自动停止");
        if (maxSeconds > 0 && (Date.now() - state.startedAt) / 1000 >= maxSeconds) return stop("已达到时长上限,自动停止");
        if (maxRequests > 0 && state.requests >= maxRequests) return stop("已达到请求次数上限,自动停止");
        return false;
    }

    /** 生成随机数据块 (复用同一份 buffer, 避免每次分配大内存) */
    function makeChunk(size) {
        const bytes = new Uint8Array(size);
        const max = 65536;
        for (let offset = 0; offset < size; offset += max) {
            crypto.getRandomValues(bytes.subarray(offset, Math.min(offset + max, size)));
        }
        return bytes;
    }

    function start() {
        const target = resolveTarget(true);
        if (!target) return;

        const threads = clampInt(els.threads.value, 1, 16, 4);
        els.threads.value = String(threads);
        els.threadsValue.textContent = String(threads);

        const mb = parseFloat(els.chunkSize.value);
        if (!Number.isFinite(mb) || mb <= 0) {
            showToast("请填写大于 0 的数据块大小");
            return;
        }
        const chunkSize = Math.max(1, Math.floor(mb * 1024 * 1024));
        const mode = els.mode.value === "nocors" ? "no-cors" : "cors";
        state.limiter = createLimiter(parseSpeedLimit());

        state.bytes = 0;
        state.requests = 0;
        state.errors = 0;
        state.consecutiveErrors = 0;
        state.latencies = [];
        state.samples = [];
        state.speedEma = 0;
        state.startedAt = Date.now();
        state.stoppedAt = 0;
        state.running = true;
        state.controller = new AbortController();
        state.lastTickBytes = 0;
        state.lastTickTime = performance.now();

        let chunk;
        try {
            chunk = makeChunk(chunkSize);
        } catch (e) {
            showToast("生成随机数据失败: " + (e && e.message ? e.message : "未知错误"));
            state.limiter = null;
            return;
        }
        state.chunkByteSize = chunkSize;

        saveSettings();
        els.startBtn.disabled = true;
        els.stopBtn.disabled = false;
        const limitText = state.limiter ? ` · 限速 ${formatBytes(state.limiter.rate)}/s` : " · 不限速";
        els.statusText.textContent = `运行中 · ${threads} 线程 · ${mode}${limitText}`;
        setRunningState(true);
        state.timer = setInterval(tick, 500);
        renderStats();
        drawChart();
        requestWakeLock();

        for (let i = 0; i < threads; i++) runWorker(target, mode, chunk);
    }

    /** CORS 模式: XHR 的 upload.onprogress 可精确统计实际发送的字节数 */
    function uploadWithXhr(url, blob, signal) {
        return new Promise((resolve, reject) => {
            const xhr = new XMLHttpRequest();
            xhr.open("POST", url, true);
            xhr.setRequestHeader("Content-Type", "application/octet-stream");
            let uploaded = 0;
            if (xhr.upload) {
                xhr.upload.onprogress = (event) => {
                    if (event.lengthComputable) uploaded = event.loaded;
                };
            }
            const onAbort = () => xhr.abort();
            signal.addEventListener("abort", onAbort, { once: true });
            const cleanup = () => signal.removeEventListener("abort", onAbort);
            xhr.onload = () => {
                cleanup();
                resolve(Math.max(uploaded, 0));
            };
            xhr.onerror = () => {
                cleanup();
                reject(new Error("网络错误或目标未开放 CORS"));
            };
            xhr.onabort = () => {
                cleanup();
                reject(new Error("已取消"));
            };
            xhr.send(blob);
        });
    }

    /** no-cors 模式: opaque 响应不可读, 按数据块大小估算上传量 */
    async function uploadNoCors(url, blob, signal) {
        await fetch(url, {
            method: "POST",
            mode: "no-cors",
            cache: "no-store",
            body: blob,
            signal: signal,
        });
        return blob.size;
    }

    async function runWorker(target, mode, chunk) {
        const signal = state.controller.signal;
        // Blob 用 text/plain 以兼容 no-cors 的简单请求要求
        const blob = new Blob([chunk], { type: "text/plain" });
        const url = target.href;

        while (state.running && !signal.aborted) {
            if (checkStop()) break;
            const t0 = performance.now();
            try {
                if (state.limiter) await state.limiter.wait(state.chunkByteSize);
                const sent = mode === "cors"
                    ? await uploadWithXhr(url, blob, signal)
                    : await uploadNoCors(url, blob, signal);
                // XHR 若被服务端提前断开, uploaded 可能小于块大小, 以实际进度为准
                state.bytes += sent;
                state.requests++;
                state.latencies.push(performance.now() - t0);
                if (state.latencies.length > 50) state.latencies.shift();
                state.consecutiveErrors = 0;
            } catch (err) {
                if (!state.running || signal.aborted) break;
                state.errors++;
                state.consecutiveErrors++;
                const msg = err && err.message ? err.message : String(err);
                els.statusText.textContent = "上传失败: " + msg;
                if (state.consecutiveErrors >= 8) {
                    stop(mode === "cors"
                        ? "连续失败,目标可能未开放 CORS；可切换 no-cors 模式"
                        : "连续失败,请检查目标地址是否可访问");
                    break;
                }
                await sleep(400 + Math.random() * 400);
            }
        }
    }

    // ===== 防息屏 =====

    async function requestWakeLock() {
        if (!els.wakeLock.checked) return;
        if (!("wakeLock" in navigator)) {
            showToast("当前浏览器不支持防息屏");
            return;
        }
        try {
            const lock = await navigator.wakeLock.request("screen");
            state.wakeLock = lock;
            lock.addEventListener("release", () => {
                if (state.wakeLock === lock) state.wakeLock = null;
            });
        } catch (e) {
            showToast("防息屏启用失败: " + (e && e.message ? e.message : "未知错误"));
        }
    }

    function releaseWakeLock() {
        if (!state.wakeLock) return;
        try { state.wakeLock.release(); } catch (e) { /* ignore */ }
        state.wakeLock = null;
    }

    // ===== 初始化 =====

    document.addEventListener("DOMContentLoaded", () => {
        IDS.forEach((id) => { els[id] = $(id); });

        initTheme();
        loadSettings();

        els.target.addEventListener("change", () => {
            syncTargetFields();
            updatePreview();
            saveSettings();
        });
        els.customUrl.addEventListener("input", () => {
            updatePreview();
            saveSettings();
        });
        els.threads.addEventListener("input", () => {
            els.threadsValue.textContent = els.threads.value;
            saveSettings();
        });
        [
            els.chunkSize, els.speedLimit, els.speedUnit, els.maxBytes,
            els.maxSeconds, els.maxRequests,
        ].forEach((input) => {
            input.addEventListener("input", () => {
                saveSettings();
                renderStats();
            });
        });
        els.wakeLock.addEventListener("change", () => {
            saveSettings();
            if (els.wakeLock.checked) requestWakeLock();
            else releaseWakeLock();
        });

        els.startBtn.addEventListener("click", start);
        els.stopBtn.addEventListener("click", () => stop("已手动停止"));
        els.statsCard.addEventListener("click", () => {
            els.maxBytes.focus();
            els.maxBytes.scrollIntoView({ behavior: "smooth", block: "center" });
        });

        window.addEventListener("resize", drawChart);
        document.addEventListener("visibilitychange", () => {
            if (document.visibilityState === "visible" && state.running) requestWakeLock();
        });

        renderStats();
        drawChart();
    });
})();
