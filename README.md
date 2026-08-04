# 文件下载测试中心 (Download Webpage)

一个静态网页项目,提供从 **1KB 到 25MB** 不同大小的文件下载,用于 **流量测试 / 网速测试 / CDN 测速**。

主体是一个纯静态网页 (HTML + CSS + JS,无构建步骤),配套 Python 脚本用于生成测试文件与批量下载刷流量。支持一键部署到 **Cloudflare Pages**、**EdgeOne**、**GitHub Pages**。

---

## ✨ 特性

- 📦 提供 10 种标准大小文件 (1KB ~ 25MB),内容为随机字节不可压缩
- 🌙 默认暗黑模式,支持明暗主题切换 (记忆偏好)
- 📱 移动端响应式适配,文件逐行居中显示
- 📋 每个文件提供「下载」与「复制直链」按钮
- ⚡ 纯静态,无需构建,部署即用
- 🐍 配套 Python 脚本: 生成文件 / 批量循环下载刷流量
- 🚀 支持部署到 Cloudflare Pages / EdgeOne / GitHub Pages

---

## 📁 项目结构

```
download_webpage/
├── index.html              # 静态网页主页面
├── css/
│   └── style.css           # 暗黑模式样式 (含移动端适配)
├── js/
│   └── main.js             # 文件列表渲染 / 主题切换 / 复制链接
├── files/                  # 测试文件目录 (1KB - 25MB)
│   ├── 1KB
│   ├── 10KB
│   ├── 100KB
│   ├── 512KB
│   ├── 1MB
│   ├── 5MB
│   ├── 10MB
│   ├── 15MB
│   ├── 20MB
│   └── 25MB
├── scripts/
│   ├── generate_files.py   # 生成不同大小测试文件
│   └── download_test.py    # 批量循环下载刷流量脚本
├── .github/workflows/
│   └── deploy.yml          # GitHub Pages 自动部署工作流
├── _headers                # Cloudflare Pages 请求头配置
├── wrangler.toml           # Cloudflare Pages 配置 (CLI 部署用)
├── edgeone.json            # EdgeOne Pages 配置
├── .nojekyll               # 禁用 GitHub Pages Jekyll 处理
├── .gitignore
├── LICENSE
└── README.md
```

---

## 📦 可用文件

| 文件名 | 大小 | 字节数 |
|--------|------|--------|
| 1KB | 1 KB | 1,024 |
| 10KB | 10 KB | 10,240 |
| 100KB | 100 KB | 102,400 |
| 512KB | 512 KB | 524,288 |
| 1MB | 1 MB | 1,048,576 |
| 5MB | 5 MB | 5,242,880 |
| 10MB | 10 MB | 10,485,760 |
| 15MB | 15 MB | 15,728,640 |
| 20MB | 20 MB | 20,971,520 |
| 25MB | 25 MB | 26,214,400 |

文件内容为 **随机字节**,不可压缩,能真实反映下载带宽。

---

## 🛠 本地使用

### 1. 生成测试文件

`files/` 目录下的文件已随仓库提交,无需重新生成。如需重新生成:

```bash
# 生成默认大小的文件 (覆盖现有)
python scripts/generate_files.py

# 先清空 files/ 再生成
python scripts/generate_files.py --clean
```

### 2. 本地预览站点

无需构建,直接用任意静态服务器即可。推荐使用 Python 内置服务器:

```bash
# Python 3
python -m http.server 8000

# 然后浏览器打开 http://localhost:8000
```

或使用 Node 生态:

```bash
npx serve .
```

### 3. 批量下载刷流量 (Python 脚本)

部署站点后,可用 `download_test.py` 批量循环下载进行流量测试:

```bash
# 下载站点所有文件各 1 次
python scripts/download_test.py https://your-site.example.com

# 循环下载 10 次
python scripts/download_test.py https://your-site.example.com --loop 10

# 仅下载 25MB 文件 5 次
python scripts/download_test.py https://your-site.example.com --file 25MB --loop 5
```

脚本会输出每次下载的大小、耗时、速度,以及最终汇总。

---

## 🚀 部署指南

本项目为纯静态站点,支持以下三种平台部署 (任选其一)。

### 方式一: Cloudflare Pages

#### A. 通过 Git 连接 (推荐)

1. 将本仓库推送到 GitHub
2. 登录 [Cloudflare Dashboard](https://dash.cloudflare.com/) → Workers & Pages → Create → Pages → Connect to Git
3. 选择本仓库,配置如下:
   - **Framework preset**: None
   - **Build command**: (留空)
   - **Build output directory**: `/` (根目录)
4. 点击 Save and Deploy

#### B. 通过 Wrangler CLI

```bash
# 安装 wrangler
npm install -g wrangler

# 登录
wrangler login

# 部署 (项目首次创建)
wrangler pages deploy . --project-name=download-webpage
```

`_headers` 文件会自动为 `/files/*` 设置缓存头。

---

### 方式二: EdgeOne Pages

1. 登录 [EdgeOne 控制台](https://console.cloud.tencent.com/edgeone)
2. 进入 **站点加速** → **Pages** → 创建项目
3. 选择 **从 Git 仓库导入**,授权并选择本仓库
4. 构建配置 (会自动读取 `edgeone.json`):
   - **构建命令**: (无)
   - **输出目录**: `.`
5. 点击部署

`edgeone.json` 中已配置 `/files/*` 的缓存头。

---

### 方式三: GitHub Pages

本项目已包含 GitHub Actions 工作流 (`.github/workflows/deploy.yml`),推送到 `main` 分支即自动部署。

#### 配置步骤

1. 将仓库推送到 GitHub
2. 进入仓库 **Settings** → **Pages**
3. **Source** 选择 **GitHub Actions**
4. 推送代码到 `main` 分支,Actions 会自动构建部署
5. 部署完成后访问 `https://<用户名>.github.io/<仓库名>/`

> 仓库中已包含 `.nojekyll` 文件,确保二进制文件按原样提供,不被 Jekyll 过滤。

---

## 🧪 使用场景

- **网速测试**: 下载不同大小文件,直观感受带宽
- **CDN 测速**: 部署到多地 CDN,对比下载速度
- **流量统计测试**: 配合 `download_test.py` 循环下载,生成流量
- **下载组件调试**: 前端测试下载进度、断点续传等功能
- **网络抖动观察**: 下载大文件时观察速度波动

---

## 📝 技术说明

- 文件内容使用 `os.urandom` / `random.randbytes` 生成,为**随机字节**,CDN 无法压缩,测试结果真实
- 网页使用相对路径,适配任意部署域名 (含 GitHub Pages 子路径)
- 主题偏好存储于 `localStorage`,下次访问自动应用
- 支持 `prefers-color-scheme` 的可在此基础上扩展

---

## 📄 许可证

[MIT License](LICENSE)
