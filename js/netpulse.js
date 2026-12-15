// NetPulse - 纯静态多线程流量消耗器 (无任何后端函数)
(function () {
    "use strict";

    const $ = (id) => document.getElementById(id);
    const STORAGE_KEY = "netpulse.settings.v1";
    const THEME_KEY = "theme"; // 与 /dl/ 共用主题偏好

    // 预设资源的大致大小 (MB), 用于 no-cors 模式的流量估算
    const PRESET_MB = {
        "files/1KB.bin": 0.001,
        "files/10KB.bin": 0.01,
        "files/100KB.bin": 0.1,
        "files/512KB.bin": 0.5,
        "files/1MB.bin": 1,
        "files/5MB.bin": 5,
        "files/10MB.bin": 10,
        "files/15MB.bin": 15,
        "files/20MB.bin": 20,
        "files/25MB.bin": 25,
        "https://speed.cloudflare.com/__down?bytes=10485760": 10,
        "https://cdn.jsdelivr.net/npm/vue@3.5.13/dist/vue.global.prod.js": 0.15,
        "https://unpkg.com/react@18.3.1/umd/react.production.min.js": 0.01,
    };

    // 闲云博客公开测速节点 (由 js/nodes.js 提供)
    const NODE_GROUPS = window.NETPULSE_NODES || [];

    const IDS = [
        "themeToggle", "preset", "customUrl", "targetPreview", "threads", "threadsValue",
        "mode", "expectedMB", "maxBytes", "maxSeconds", "maxRequests",
        "speedLimit", "speedUnit",
        "wakeLock", "startBtn", "stopBtn", "statusText", "runState", "statusDot",
        "statsCard", "trafficCard", "statBytes",
        "statLimit", "progressFill", "statSpeed", "statSpeedSub", "statRequests",
        "statErrors", "statDuration", "statAvg", "statLatency", "statBandwidth",
        "chartHint", "speedChart", "toast",
        "ipRefresh", "ipCn4", "ipCn6", "ipG4", "ipG6", "pingBaidu", "pingCf",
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
        expectedBytes: 0,
        speedEma: 0,
        lastTickTime: 0,
        lastTickBytes: 0,
        limiter: null,
    };

    /**
     * 多线程共享的令牌桶限速器。
     * rate: 字节/秒; 0 或负数表示不限速。
     */
    function createLimiter(rateBytes) {
        if (!Number.isFinite(rateBytes) || rateBytes <= 0) return null;
        let tokens = rateBytes; // 初始允许 1 秒突发
        let lastRefill = performance.now();
        let queue = Promise.resolve();
        return {
            rate: rateBytes,
            async wait(bytes) {
                if (!(bytes > 0)) return;
                // 串行化, 保证多线程按序扣减令牌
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

    /** 解析速度上限输入为字节/秒 */
    function parseSpeedLimit() {
        const value = parseFloat(els.speedLimit.value);
        if (!Number.isFinite(value) || value <= 0) return 0;
        const unit = els.speedUnit.value;
        if (unit === "MB") return value * 1024 * 1024;
        if (unit === "Mbps") return (value * 1000 * 1000) / 8;
        return value * 1024; // KB/s
    }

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

    // ===== 目标链接 =====

    function resolveTarget(showError) {
        const preset = els.preset.value;
        const raw = preset === "custom" ? els.customUrl.value.trim() : preset;
        if (!raw) {
            if (showError) showToast("请先填写目标链接");
            return null;
        }
        let url;
        try {
            url = new URL(raw, window.location.href);
        } catch (e) {
            if (showError) showToast("链接格式不正确");
            return null;
        }
        if (url.protocol !== "http:" && url.protocol !== "https:") {
            if (showError) showToast("仅支持 http / https 链接");
            return null;
        }
        return url;
    }

    function updatePreview() {
        const url = resolveTarget(false);
        els.targetPreview.textContent = url ? url.href : "未设置";
    }

    /** 把 nodes.js 中的公开节点按厂商分组追加到下拉框 (静态数据, 不发起额外请求) */
    function populatePresets() {
        const existing = new Set(
            Array.from(els.preset.options)
                .map((option) => option.value)
                .filter(Boolean)
        );
        NODE_GROUPS.forEach((group) => {
            const optgroup = document.createElement("optgroup");
            optgroup.label = group.group;
            (group.items || []).forEach((item) => {
                if (!item.url || existing.has(item.url)) return;
                existing.add(item.url);
                const option = document.createElement("option");
                option.value = item.url;
                option.textContent = item.name + (item.cors ? " [CORS]" : " [需no-cors]");
                optgroup.appendChild(option);
                if (item.mb > 0) PRESET_MB[item.url] = item.mb;
            });
            if (optgroup.children.length) els.preset.appendChild(optgroup);
        });
    }

    function cacheBusted(url) {
        const u = new URL(url.href);
        // 本站 /files/*.bin 使用稳定 URL, 让 Cloudflare 边缘缓存命中, 下载更快
        // (文件带 .bin 扩展名, 属于 CF 默认缓存扩展名, 已在 _headers 设置 s-maxage)
        const isLocalFile = u.origin === window.location.origin
            && u.pathname.includes("/files/")
            && u.pathname.endsWith(".bin");
        if (isLocalFile) return u.href;
        // 外部测速节点仍加随机参数绕过缓存, 确保消耗真实流量
        u.searchParams.set("_np", Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 9));
        return u.toString();
    }

    // ===== 设置持久化 =====

    function syncModeFields() {
        els.customUrl.hidden = els.preset.value !== "custom";
    }

    function loadSettings() {
        let saved = {};
        try {
            saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}") || {};
        } catch (e) {
            saved = {};
        }
        [
            "preset", "customUrl", "threads", "mode", "expectedMB", "maxBytes",
            "maxSeconds", "maxRequests", "speedLimit", "speedUnit",
        ].forEach((id) => {
            if (saved[id] !== undefined && saved[id] !== null && els[id]) els[id].value = saved[id];
        });
        if (typeof saved.wakeLock === "boolean") els.wakeLock.checked = saved.wakeLock;
        if (!els.preset.value) els.preset.value = "files/25MB.bin";
        els.threadsValue.textContent = els.threads.value;
        syncModeFields();
        updatePreview();
    }

    function saveSettings() {
        const data = {};
        [
            "preset", "customUrl", "threads", "mode", "expectedMB", "maxBytes",
            "maxSeconds", "maxRequests", "speedLimit", "speedUnit",
        ].forEach((id) => { data[id] = els[id].value; });
        data.wakeLock = els.wakeLock.checked;
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
        } catch (e) {
            // 隐私模式下 localStorage 可能不可用, 忽略即可
        }
    }

    function applyTheme(theme) {
        document.documentElement.setAttribute("data-theme", theme);
        const meta = document.querySelector('meta[name="theme-color"]');
        if (meta) meta.setAttribute("content", theme === "dark" ? "#0d1117" : "#ffffff");
        drawChart();
    }

    function initTheme() {
        // 未手动设置时跟随系统主题; 系统主题变化后自动同步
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

    // ===== 实时统计与图表 =====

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

        const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
        els.statBandwidth.textContent = conn && conn.downlink ? conn.downlink + " Mbps" : "-";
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
            ctx.fillText(formatBytes((maxV * (1 - i / 4)) / 1) + "/s", padL - 6, y);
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

    function start() {
        const target = resolveTarget(true);
        if (!target) return;

        const threads = clampInt(els.threads.value, 1, 32, 8);
        els.threads.value = String(threads);
        els.threadsValue.textContent = String(threads);

        const mode = els.mode.value === "nocors" ? "no-cors" : "cors";
        if (mode === "no-cors") {
            const mb = parseFloat(els.expectedMB.value);
            if (!Number.isFinite(mb) || mb <= 0) {
                showToast("请填写大于 0 的预计大小");
                return;
            }
            state.expectedBytes = mb * 1024 * 1024;
        }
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

        for (let i = 0; i < threads; i++) runWorker(target, mode);
    }

    async function runWorker(target, mode) {
        const signal = state.controller.signal;
        while (state.running && !signal.aborted) {
            if (checkStop()) break;
            const t0 = performance.now();
            try {
                const res = await fetch(cacheBusted(target), {
                    method: "GET",
                    mode: mode,
                    cache: "no-store",
                    redirect: "follow",
                    signal: signal,
                });
                if (mode === "cors" && !res.ok) throw new Error("HTTP " + res.status);

                if (mode === "cors") {
                    if (res.body && typeof res.body.getReader === "function") {
                        const reader = res.body.getReader();
                        while (true) {
                            const { done, value } = await reader.read();
                            if (done) break;
                            if (state.limiter) await state.limiter.wait(value.byteLength);
                            state.bytes += value.byteLength;
                            if (checkStop()) {
                                try { await reader.cancel(); } catch (e) { /* ignore */ }
                                break;
                            }
                        }
                    } else {
                        const buf = await res.arrayBuffer();
                        if (state.limiter) await state.limiter.wait(buf.byteLength);
                        state.bytes += buf.byteLength;
                        if (checkStop()) break;
                    }
                } else {
                    // no-cors: 响应体不可读, 按预计大小估算 (传输本身仍由浏览器完成)
                    if (state.limiter) await state.limiter.wait(state.expectedBytes);
                    state.bytes += state.expectedBytes;
                }

                state.requests++;
                state.latencies.push(performance.now() - t0);
                if (state.latencies.length > 50) state.latencies.shift();
                state.consecutiveErrors = 0;
            } catch (err) {
                if (!state.running || signal.aborted) break;
                state.errors++;
                state.consecutiveErrors++;
                const msg = err && err.message ? err.message : String(err);
                els.statusText.textContent = "请求失败: " + msg;
                if (state.consecutiveErrors >= 8) {
                    stop(mode === "cors"
                        ? "连续失败,目标可能未开放 CORS；可切换 no-cors 模式"
                        : "连续失败,请检查目标链接是否可访问");
                    break;
                }
                await sleep(400 + Math.random() * 400);
            }

            if (mode === "no-cors" && state.running) {
                // 给响应体传输留出时间, 文件越大等待越久 (上限 2 秒)
                await sleep(Math.min(2000, 200 + (state.expectedBytes / 1024 / 1024) * 30));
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

    // ===== 出口地址与连通性检测 (纯前端, 无函数) =====

    const IP_ENDPOINTS = [
        { id: "ipCn4", url: "https://v4.ipgg.cn" },
        { id: "ipCn6", url: "https://v6.ipgg.cn" },
        { id: "ipG4", url: "https://v4.wuxie.de" },
        { id: "ipG6", url: "https://v6.wuxie.de" },
    ];
    const PING_TARGETS = [
        { id: "pingBaidu", url: "https://www.baidu.com" },
        { id: "pingCf", url: "https://www.cloudflare.com" },
    ];

    async function refreshIpPanel() {
        if (!els.ipCn4) return;
        IP_ENDPOINTS.forEach((item) => { els[item.id].textContent = "检测中…"; });
        PING_TARGETS.forEach((item) => { els[item.id].textContent = "检测中…"; });

        IP_ENDPOINTS.forEach(async (item) => {
            try {
                const res = await fetch(item.url, { cache: "no-store" });
                if (!res.ok) throw new Error("HTTP " + res.status);
                const text = (await res.text()).trim();
                els[item.id].textContent = text || "无 IPv6";
            } catch (e) {
                els[item.id].textContent = item.id.endsWith("6") ? "无 IPv6 / 不可用" : "不可用";
            }
        });

        PING_TARGETS.forEach(async (item) => {
            const started = performance.now();
            try {
                const u = new URL(item.url);
                u.searchParams.set("_np", Date.now().toString(36));
                // no-cors 只测到达延迟, 不读取响应内容
                await fetch(u.toString(), { mode: "no-cors", cache: "no-store" });
                els[item.id].textContent = Math.round(performance.now() - started) + " ms";
            } catch (e) {
                els[item.id].textContent = "不可用";
            }
        });
    }

    // ===== 初始化 =====

    document.addEventListener("DOMContentLoaded", () => {
        IDS.forEach((id) => { els[id] = $(id); });

        initTheme();
        populatePresets();
        loadSettings();

        els.preset.addEventListener("change", () => {
            syncModeFields();
            const mb = PRESET_MB[els.preset.value];
            if (mb && els.preset.value !== "custom") els.expectedMB.value = String(mb);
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
        els.mode.addEventListener("change", () => {
            syncModeFields();
            saveSettings();
        });
        [
            els.expectedMB, els.maxBytes, els.maxSeconds, els.maxRequests,
            els.speedLimit, els.speedUnit,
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

        els.ipRefresh.addEventListener("click", refreshIpPanel);

        window.addEventListener("resize", drawChart);
        document.addEventListener("visibilitychange", () => {
            if (document.visibilityState !== "visible") return;
            if (state.running) requestWakeLock();
            refreshIpPanel();
        });

        renderStats();
        drawChart();
        refreshIpPanel();
    });
})();
