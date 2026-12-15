// /dl/ 下载页 - 分类折叠文件清单
// 每项: { name: 显示名, path: 相对 /dl/ 的 URL, bytes: 字节数 }
// 音乐清单由 js/music-manifest.js 提供 (自动生成)
const MUSIC_FILES = window.NETPULSE_MUSIC || [];

const CATEGORIES = [
    {
        id: "binary",
        title: "二进制测试文件",
        icon: "🧱",
        desc: "随机字节 · 不可压缩 · .bin 命中 CDN 缓存",
        files: [
            { name: "1KB.bin",  path: "../files/1KB.bin",  bytes: 1 * 1024 },
            { name: "10KB.bin", path: "../files/10KB.bin", bytes: 10 * 1024 },
            { name: "100KB.bin", path: "../files/100KB.bin", bytes: 100 * 1024 },
            { name: "512KB.bin", path: "../files/512KB.bin", bytes: 512 * 1024 },
            { name: "1MB.bin",  path: "../files/1MB.bin",  bytes: 1 * 1024 * 1024 },
            { name: "5MB.bin",  path: "../files/5MB.bin",  bytes: 5 * 1024 * 1024 },
            { name: "10MB.bin", path: "../files/10MB.bin", bytes: 10 * 1024 * 1024 },
            { name: "15MB.bin", path: "../files/15MB.bin", bytes: 15 * 1024 * 1024 },
            { name: "20MB.bin", path: "../files/20MB.bin", bytes: 20 * 1024 * 1024 },
            { name: "25MB.bin", path: "../files/25MB.bin", bytes: 25 * 1024 * 1024 },
        ],
    },
    {
        id: "image",
        title: "图片测试文件",
        icon: "🖼️",
        desc: "随机像素 · PNG / WebP · 命中 CDN 缓存",
        files: [
            { name: "1KB.png",  path: "../files/1KB.png",  bytes: 1 * 1024 },
            { name: "1KB.webp", path: "../files/1KB.webp", bytes: 1 * 1024 },
            { name: "10KB.png",  path: "../files/10KB.png",  bytes: 10 * 1024 },
            { name: "10KB.webp", path: "../files/10KB.webp", bytes: 10 * 1024 },
            { name: "100KB.png",  path: "../files/100KB.png",  bytes: 100 * 1024 },
            { name: "100KB.webp", path: "../files/100KB.webp", bytes: 100 * 1024 },
            { name: "512KB.png",  path: "../files/512KB.png",  bytes: 512 * 1024 },
            { name: "512KB.webp", path: "../files/512KB.webp", bytes: 512 * 1024 },
            { name: "1MB.png",  path: "../files/1MB.png",  bytes: 1 * 1024 * 1024 },
            { name: "1MB.webp", path: "../files/1MB.webp", bytes: 1 * 1024 * 1024 },
            { name: "5MB.png",  path: "../files/5MB.png",  bytes: 5 * 1024 * 1024 },
            { name: "5MB.webp", path: "../files/5MB.webp", bytes: 5 * 1024 * 1024 },
            { name: "10MB.png",  path: "../files/10MB.png",  bytes: 10 * 1024 * 1024 },
            { name: "10MB.webp", path: "../files/10MB.webp", bytes: 10 * 1024 * 1024 },
            { name: "15MB.png",  path: "../files/15MB.png",  bytes: 15 * 1024 * 1024 },
            { name: "15MB.webp", path: "../files/15MB.webp", bytes: 15 * 1024 * 1024 },
            { name: "20MB.png",  path: "../files/20MB.png",  bytes: 20 * 1024 * 1024 },
            { name: "20MB.webp", path: "../files/20MB.webp", bytes: 20 * 1024 * 1024 },
            { name: "25MB.png",  path: "../files/25MB.png",  bytes: 25 * 1024 * 1024 },
            { name: "25MB.webp", path: "../files/25MB.webp", bytes: 25 * 1024 * 1024 },
        ],
    },
    {
        id: "music",
        title: "音乐文件",
        icon: "🎵",
        desc: "真实 mp3 · 1–25MB · 歌手-歌名命名",
        files: MUSIC_FILES,
    },
];

const ALL_FILES = CATEGORIES.reduce((acc, c) => acc.concat(c.files), []);

// ===== 工具函数 =====

/** 将字节数格式化为人类可读字符串 */
function formatSize(bytes) {
    if (bytes < 1024) return bytes + " B";
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
    return (bytes / 1024 / 1024).toFixed(2) + " MB";
}

/** 显示 toast 提示 */
function showToast(message) {
    const toast = document.getElementById("toast");
    toast.textContent = message;
    clearTimeout(showToast._timer);
    toast.classList.add("show");
    showToast._timer = setTimeout(() => toast.classList.remove("show"), 1800);
}

/** 复制文本到剪贴板 (带回退方案) */
async function copyToClipboard(text) {
    try {
        if (navigator.clipboard && window.isSecureContext) {
            await navigator.clipboard.writeText(text);
        } else {
            const ta = document.createElement("textarea");
            ta.value = text;
            ta.style.position = "fixed";
            ta.style.opacity = "0";
            document.body.appendChild(ta);
            ta.select();
            document.execCommand("copy");
            document.body.removeChild(ta);
        }
        return true;
    } catch (e) {
        console.error("复制失败:", e);
        return false;
    }
}

/** 获取绝对 URL (用于复制链接) */
function getAbsoluteUrl(path) {
    const a = document.createElement("a");
    a.href = path;
    return a.href;
}

// ===== 渲染分类列表 =====

function createFileRow(file) {
    const row = document.createElement("div");
    row.className = "file-row";

    const name = document.createElement("span");
    name.className = "file-name";
    name.textContent = file.name;

    const size = document.createElement("span");
    size.className = "file-size";
    size.textContent = formatSize(file.bytes);

    const actions = document.createElement("div");
    actions.className = "file-actions";

    const dlBtn = document.createElement("a");
    dlBtn.className = "btn btn-primary btn-sm";
    dlBtn.href = file.path;
    dlBtn.setAttribute("download", file.name);
    dlBtn.textContent = "下载";

    const copyBtn = document.createElement("button");
    copyBtn.className = "btn btn-secondary btn-sm";
    copyBtn.textContent = "复制链接";
    copyBtn.addEventListener("click", async () => {
        const ok = await copyToClipboard(getAbsoluteUrl(file.path));
        showToast(ok ? `已复制: ${file.name} 链接` : "复制失败");
    });

    actions.appendChild(dlBtn);
    actions.appendChild(copyBtn);
    row.appendChild(name);
    row.appendChild(size);
    row.appendChild(actions);
    return row;
}

function renderFileList() {
    const list = document.getElementById("fileList");
    list.innerHTML = "";

    CATEGORIES.forEach((cat) => {
        const details = document.createElement("details");
        details.className = "category";
        // 默认收起: 不设置 open 属性
        details.dataset.category = cat.id;

        const summary = document.createElement("summary");
        const icon = document.createElement("span");
        icon.className = "category-icon";
        icon.textContent = cat.icon;
        const title = document.createElement("span");
        title.textContent = cat.title;
        const meta = document.createElement("span");
        meta.className = "category-meta";
        const catSize = cat.files.reduce((s, f) => s + f.bytes, 0);
        meta.textContent = `${cat.files.length} 个文件 · ${formatSize(catSize)}`;
        summary.appendChild(icon);
        summary.appendChild(title);
        summary.appendChild(meta);

        const body = document.createElement("div");
        body.className = "category-body";
        cat.files.forEach((file) => body.appendChild(createFileRow(file)));

        details.appendChild(summary);
        details.appendChild(body);
        list.appendChild(details);
    });

    document.getElementById("fileCount").textContent = `文件数: ${ALL_FILES.length}`;
    const total = ALL_FILES.reduce((s, f) => s + f.bytes, 0);
    document.getElementById("totalSize").textContent = `总大小: ${formatSize(total)}`;
    updateToggleAllLabel();
}

function updateToggleAllLabel() {
    const details = Array.from(document.querySelectorAll("details.category"));
    const allOpen = details.length > 0 && details.every((d) => d.open);
    document.getElementById("toggleAll").textContent = allOpen ? "全部收起" : "全部展开";
}

// ===== 全部下载 =====

async function downloadAll() {
    const btn = document.getElementById("downloadAll");
    btn.disabled = true;
    const originalText = btn.textContent;
    for (let i = 0; i < ALL_FILES.length; i++) {
        const file = ALL_FILES[i];
        btn.textContent = `下载中 (${i + 1}/${ALL_FILES.length})`;
        showToast(`正在下载 ${file.name}...`);
        const a = document.createElement("a");
        a.href = file.path;
        a.download = file.name;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        // 间隔 500ms, 避免浏览器拦截多文件下载
        await new Promise((r) => setTimeout(r, 500));
    }
    btn.disabled = false;
    btn.textContent = originalText;
    showToast("全部下载已触发");
}

// ===== 主题切换 =====

function initTheme() {
    // 未手动设置时跟随系统主题; 系统主题变化后自动同步
    const media = window.matchMedia("(prefers-color-scheme: light)");
    const onSystemChange = (event) => {
        const saved = localStorage.getItem("theme");
        if (saved === "light" || saved === "dark") return;
        document.documentElement.setAttribute("data-theme", event.matches ? "light" : "dark");
    };
    if (media.addEventListener) media.addEventListener("change", onSystemChange);
    else if (media.addListener) media.addListener(onSystemChange);

    const toggle = document.getElementById("themeToggle");
    toggle.addEventListener("click", () => {
        const current = document.documentElement.getAttribute("data-theme") || "dark";
        const next = current === "dark" ? "light" : "dark";
        document.documentElement.setAttribute("data-theme", next);
        localStorage.setItem("theme", next);
    });
}

// ===== 初始化 =====

document.addEventListener("DOMContentLoaded", () => {
    initTheme();
    renderFileList();
    document.getElementById("downloadAll").addEventListener("click", downloadAll);
    document.getElementById("toggleAll").addEventListener("click", () => {
        const details = Array.from(document.querySelectorAll("details.category"));
        const shouldOpen = !details.every((d) => d.open);
        details.forEach((d) => { d.open = shouldOpen; });
        updateToggleAllLabel();
    });
    document.addEventListener("toggle", (e) => {
        if (e.target.matches && e.target.matches("details.category")) updateToggleAllLabel();
    }, true);
});
