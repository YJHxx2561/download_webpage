// ===== 文件清单 (与 generate_files.py 中的 DEFAULT_SIZES 保持一致) =====
// 每项: { name: 文件名, bytes: 字节数 }
const FILES = [
    { name: "1KB",   bytes: 1 * 1024 },
    { name: "10KB",  bytes: 10 * 1024 },
    { name: "100KB", bytes: 100 * 1024 },
    { name: "512KB", bytes: 512 * 1024 },
    { name: "1MB",   bytes: 1 * 1024 * 1024 },
    { name: "5MB",   bytes: 5 * 1024 * 1024 },
    { name: "10MB",  bytes: 10 * 1024 * 1024 },
    { name: "15MB",  bytes: 15 * 1024 * 1024 },
    { name: "20MB",  bytes: 20 * 1024 * 1024 },
    { name: "25MB",  bytes: 25 * 1024 * 1024 },
];

// ===== 工具函数 =====

/** 将字节数格式化为人类可读字符串 */
function formatSize(bytes) {
    if (bytes < 1024) return bytes + " B";
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
    return (bytes / 1024 / 1024).toFixed(2) + " MB";
}

/** 获取文件完整下载 URL */
function getFileUrl(name) {
    // 真实页面位于 /dl/, 测试文件位于根 /files/, 使用相对路径 ../files/
    // 适配任意部署域名 (含子路径, 如 GitHub Pages 项目页)
    // 文件名带 .bin 扩展名, 让 Cloudflare 默认缓存规则命中
    return `../files/${name}.bin`;
}

/** 显示 toast 提示 */
function showToast(message) {
    const toast = document.getElementById("toast");
    toast.textContent = message;
    toast.classList.add("show");
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => {
        toast.classList.remove("show");
    }, 1800);
}

/** 复制文本到剪贴板 (带回退方案) */
async function copyToClipboard(text) {
    try {
        if (navigator.clipboard && window.isSecureContext) {
            await navigator.clipboard.writeText(text);
        } else {
            // 回退方案: 使用临时 textarea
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
function getAbsoluteUrl(name) {
    const a = document.createElement("a");
    a.href = getFileUrl(name);
    return a.href;
}

// ===== 渲染文件列表 =====

function renderFileList() {
    const list = document.getElementById("fileList");
    list.innerHTML = "";

    FILES.forEach((file) => {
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

        // 下载按钮 (直接 <a> 下载)
        const dlBtn = document.createElement("a");
        dlBtn.className = "btn btn-primary btn-sm";
        dlBtn.href = getFileUrl(file.name);
        dlBtn.setAttribute("download", file.name + ".bin");
        dlBtn.textContent = "下载";

        // 复制链接按钮
        const copyBtn = document.createElement("button");
        copyBtn.className = "btn btn-secondary btn-sm";
        copyBtn.textContent = "复制链接";
        copyBtn.addEventListener("click", async () => {
            const url = getAbsoluteUrl(file.name);
            const ok = await copyToClipboard(url);
            showToast(ok ? `已复制: ${file.name} 链接` : "复制失败");
        });

        actions.appendChild(dlBtn);
        actions.appendChild(copyBtn);

        row.appendChild(name);
        row.appendChild(size);
        row.appendChild(actions);
        list.appendChild(row);
    });

    // 更新统计信息
    document.getElementById("fileCount").textContent = `文件数: ${FILES.length}`;
    const total = FILES.reduce((s, f) => s + f.bytes, 0);
    document.getElementById("totalSize").textContent = `总大小: ${formatSize(total)}`;
}

// ===== 全部下载 =====

async function downloadAll() {
    const btn = document.getElementById("downloadAll");
    btn.disabled = true;
    const originalText = btn.textContent;
    for (let i = 0; i < FILES.length; i++) {
        const file = FILES[i];
        btn.textContent = `下载中 (${i + 1}/${FILES.length})`;
        showToast(`正在下载 ${file.name}...`);
        const a = document.createElement("a");
        a.href = getFileUrl(file.name);
        a.download = file.name + ".bin";
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        // 间隔 800ms, 避免浏览器拦截多文件下载
        await new Promise((r) => setTimeout(r, 800));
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
});
