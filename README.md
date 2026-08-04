# Download Webpage

一个静态网页项目,提供从 **1KB 到 25MB** 不同大小的文件下载,用于 **网速测试 / CDN 测速 / 下载测试**。

主体为纯静态网页 (HTML + CSS + JS,无构建步骤),配套 Python 脚本用于生成测试文件与批量循环下载。支持直接部署到 **Cloudflare Pages**、**EdgeOne**、**GitHub Pages**(三平台均无需构建命令,直接上传即可)。

---

## 🔒 伪装设计

- **根路径 `/`** 伪装为 nginx 默认欢迎页 (`index.html`),并附带 `50x.html` 错误页,看起来像一台刚装好 nginx 的服务器
- **真实下载页隐藏在 `/dl/` 路径下** (`dl/index.html`),且已设置 `<meta name="robots" content="noindex, nofollow">` 防止搜索引擎收录
- 页面文案不出现任何敏感字眼

> 如需更换隐藏路径,直接重命名 `dl/` 文件夹即可 (内部均为相对路径 `../files/`、`../css/`、`../js/`,无需改动代码)。

---

## ✨ 特性

- 📦 提供 10 种标准大小文件 (1KB ~ 25MB),内容为随机字节不可压缩
- 🌙 默认暗黑模式,支持明暗主题切换 (记忆偏好)
- 📱 移动端响应式适配,文件逐行居中显示
- 📋 每个文件提供「下载」与「复制直链」按钮
- ⚡ 纯静态,无需构建,直接上传即用
- 🐍 配套 Python 脚本: 生成文件 / 批量循环下载

---

## 📁 项目结构

```
download_webpage/
├── index.html              # [伪装] nginx 默认欢迎页 (根路径)
├── 50x.html                # [伪装] nginx 错误页
├── dl/                     # [隐藏] 真实下载面板
│   └── index.html          #   访问 /dl/ 打开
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
│   └── download_test.py    # 批量循环下载脚本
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

# 根路径 (伪装页): http://localhost:8000/
# 真实下载页:       http://localhost:8000/dl/
```

### 3. 批量循环下载 (Python 脚本)

部署站点后,可用 `download_test.py` 批量循环下载进行下载测试:

```bash
# 下载站点所有文件各 1 次
python scripts/download_test.py https://your-site.example.com

# 循环下载 10 次
python scripts/download_test.py https://your-site.example.com --loop 10

# 仅下载 25MB 文件 5 次
python scripts/download_test.py https://your-site.example.com --file 25MB --loop 5
```

> 注意: 文件位于根 `/files/`,脚本会从 `<URL>/files/<文件名>` 下载,与伪装页无关。

脚本会输出每次下载的大小、耗时、速度,以及最终汇总。

### 4. 带限速的终端下载脚本 (5 种策略 + 3 种停止条件)

提供 **3 个跨平台终端脚本**,均支持 5 种下载策略 + 3 种停止条件,可按需选用:

| 脚本 | 适用环境 | 依赖 |
|------|----------|------|
| `scripts/download_traffic.py` | Windows / Linux / macOS (推荐) | 仅 Python 3 标准库,零第三方依赖 |
| `scripts/download_traffic.sh` | Linux / macOS / Windows Git Bash / WSL | bash + curl |
| `scripts/download_traffic.ps1` | Windows PowerShell 5.1 / 7+ | 纯 PowerShell + .NET,无需外部程序 |

**五种策略:**

- `full` — **最大速度**,不限速,带宽跑满
- `fixed` — **固定速度**,指定 `--speed 500KB` / `2MB` 等
- `jitter` — **准随机限速波动**(倍数制),基准速度 ×倍数区间,每几秒重采样
- `custom` — 同 `fixed`,别名保留便于记忆
- `range` — **绝对值带宽区间随机**,指定 `--min-rate` / `--max-rate`,每次下载在 [min,max] 之间随机选速度,且**同一下载会话中途每几秒动态变速**(Python/PS 版支持中途变速;bash 版每文件下载前随机选速,不支持中途变速)

**三种停止条件 (优先级: time > bytes > loop;设置 time/bytes 后 loop 自动视为无限):**

- `--loop N` — 跑 N 轮 (默认 1);`--loop 0` 表示无限循环
- `--time S` — 总运行时间限制秒数 (如 `--time 600` = 10 分钟),到点即停
- `--bytes B` — 总流量限制 (如 `--bytes 1GB` / `500MB`),达到即停
- 不指定 time/bytes 且 `--loop 0` — 一直刷流量直到 Ctrl+C

#### A. Python 版 (推荐,跨平台)

```bash
# 1) 最大速度: 所有文件循环 5 次 (默认不落盘,只占内存不写磁盘)
python scripts/download_traffic.py https://your-site.example.com full --loop 5

# 2) 固定 2MB/s 速度: 只下 25MB 文件,循环 10 次
python scripts/download_traffic.py https://your-site.example.com fixed  --file 25MB --speed 2MB --loop 10

# 3) 准随机抖动速度: 基准 1MB/s,范围 ±~65%,每 2.5~8 秒自动重采样
python scripts/download_traffic.py https://your-site.example.com jitter --file all  --base 1MB --loop 3

# 4) 自定义 800KB/s
python scripts/download_traffic.py https://your-site.example.com custom --file all  --speed 800KB

# 5) range 模式: 在 [500KB, 2MB] 绝对值区间随机, 同一下载会话中途每 3-10 秒变速
python scripts/download_traffic.py https://your-site.example.com range --min-rate 500KB --max-rate 2MB --loop 5

# 6) 一直刷流量, 直到累计 1GB
python scripts/download_traffic.py https://your-site.example.com range --min-rate 500KB --max-rate 2MB --bytes 1GB

# 7) 一直刷流量, 持续 10 分钟 (600 秒)
python scripts/download_traffic.py https://your-site.example.com full --time 600

# 8) 无限刷流量直到 Ctrl+C (loop=0 且无 time/bytes 限制)
python scripts/download_traffic.py https://your-site.example.com range --min-rate 1MB --max-rate 5MB --loop 0

# 指定保存目录 (会落盘,每轮一个子目录 loop1/loop2/...)
python scripts/download_traffic.py https://your-site.example.com fixed  --speed 1MB --loop 2 --save-dir ./downloads

# 调节 jitter/range 精细参数 (jitter 最小/最大倍数; 两者最短/最长切换秒数)
python scripts/download_traffic.py https://your-site.example.com jitter --base 2MB \
    --jmin 0.4 --jmax 1.8 --jsmin 3 --jsmax 10 --loop 5
python scripts/download_traffic.py https://your-site.example.com range --min-rate 1MB --max-rate 10MB \
    --jsmin 2 --jsmax 15 --bytes 5GB
```

速度单位 (不区分大小写):
- `K`/`KB`、`M`/`MB`、`G`/`GB`、无单位=B/s
- 例: `500K` `500KB` `2M` `2MB` `1.5G`

#### B. bash/curl 轻量版 (Linux / Git Bash / WSL)

```bash
# 位置参数: URL MODE [SPEED|BASE|MIN MAX|LOOP] [--loop N] [--time S] [--bytes B] [--file ...]
bash scripts/download_traffic.sh https://your-site.example.com full 5
bash scripts/download_traffic.sh https://your-site.example.com fixed 2M  10 --file 25MB
bash scripts/download_traffic.sh https://your-site.example.com jitter 1M 3
bash scripts/download_traffic.sh https://your-site.example.com custom 800K 5

# range 模式: 在 [500K, 2M] 之间随机选速 (每文件换一次, 不支持中途变速)
bash scripts/download_traffic.sh https://your-site.example.com range 500K 2M 5

# 一直刷流量, 直到累计 1GB
bash scripts/download_traffic.sh https://your-site.example.com range 500K 2M --bytes 1GB

# 一直刷流量, 持续 10 分钟
bash scripts/download_traffic.sh https://your-site.example.com full --time 600

# 无限刷流量直到 Ctrl+C
bash scripts/download_traffic.sh https://your-site.example.com range 1M 5M --loop 0
```

依赖: bash + awk + curl (三者在常见 Linux / macOS / Git Bash / WSL 均自带)。

> **bash 版 range 说明**: 因 curl `--limit-rate` 在进程启动后不可动态修改,bash 版 range 模式是"每个文件下载前在 [min,max] 之间随机选一个速度,整次下载保持"。如需"同一下载会话中途变速",请用 Python 或 PowerShell 版。

#### C. PowerShell 版 (Windows 原生)

```powershell
# 最大速度, 循环 5 次
.\scripts\download_traffic.ps1 -Url https://your-site.example.com -Mode full -Loop 5

# 固定速度 2MB/s, 只下 25MB
.\scripts\download_traffic.ps1 https://your-site.example.com fixed -Speed 2MB -File 25MB -Loop 10

# 准随机抖动 (基准 1MB/s)
.\scripts\download_traffic.ps1 https://your-site.example.com jitter -Base 1MB -Loop 3

# 自定义 500KB/s
.\scripts\download_traffic.ps1 https://your-site.example.com custom -Speed 500KB -File all

# range 模式: 在 [500KB, 2MB] 之间随机, 同一会话中途变速
.\scripts\download_traffic.ps1 https://your-site.example.com range -MinRate 500KB -MaxRate 2MB -Loop 5

# 一直刷流量, 直到累计 1GB
.\scripts\download_traffic.ps1 https://your-site.example.com range -MinRate 500KB -MaxRate 2MB -Bytes 1GB

# 一直刷流量, 持续 10 分钟
.\scripts\download_traffic.ps1 https://your-site.example.com full -Time 600

# 无限刷流量直到 Ctrl+C
.\scripts\download_traffic.ps1 https://your-site.example.com range -MinRate 1MB -MaxRate 5MB -Loop 0

# 需要解除一次执行策略 (当前窗口生效即可)
#   Set-ExecutionPolicy Bypass -Scope Process
```

所有脚本默认**不落盘** (写内存流或 `/dev/null` / `NUL`),不占磁盘。
指定 `--save-dir` (`-SaveDir`) 才真正写入文件。

---

## 🚀 部署指南

本项目为纯静态站点,**三个平台均无需构建命令,直接上传即可**。

### 方式一: GitHub Pages (Deploy from a branch)

本项目不含任何 GitHub Actions 工作流,使用 GitHub 原生的「从分支部署」:

1. 将仓库推送到 GitHub
2. 进入仓库 **Settings** → **Pages**
3. **Source** 选择 **Deploy from a branch**
4. **Branch** 选择 `main` 分支, 文件夹选 `/ (root)`
5. 点击 **Save**,等待几分钟即可访问 `https://<用户名>.github.io/<仓库名>/`

> 仓库已包含 `.nojekyll` 文件,会禁用 Jekyll 处理,确保二进制文件 (如 `files/25MB`) 与无扩展名文件按原样提供。
>
> 访问真实下载页: `https://<用户名>.github.io/<仓库名>/dl/`

### 方式二: Cloudflare Pages (直接上传)

#### A. 通过 Git 连接

1. 将仓库推送到 GitHub
2. 登录 [Cloudflare Dashboard](https://dash.cloudflare.com/) → Workers & Pages → Create → Pages → Connect to Git
3. 选择本仓库,配置如下:
   - **Framework preset**: None
   - **Build command**: (留空,无需构建)
   - **Build output directory**: `/` (根目录)
4. 点击 **Save and Deploy**

#### B. 通过 Wrangler CLI 直接上传

```bash
# 安装 wrangler
npm install -g wrangler

# 登录
wrangler login

# 直接上传当前目录 (无需构建)
wrangler pages deploy . --project-name=download-webpage
```

`_headers` 文件会自动为 `/files/*` 设置缓存头。

### 方式三: EdgeOne Pages (直接上传)

1. 登录 [EdgeOne 控制台](https://console.cloud.tencent.com/edgeone)
2. 进入 **站点加速** → **Pages** → 创建项目
3. 选择 **从 Git 仓库导入** 或 **直接上传**,授权并选择本仓库
4. 构建配置 (会自动读取 `edgeone.json`,均为空构建):
   - **构建命令**: (无)
   - **输出目录**: `.`
5. 点击部署

`edgeone.json` 中已配置 `/files/*` 的缓存头,且 `buildCommand` 为空。

---

## 🧪 使用场景

- **网速测试**: 下载不同大小文件,直观感受带宽
- **CDN 测速**: 部署到多地 CDN,对比下载速度
- **下载组件调试**: 前端测试下载进度、断点续传等功能
- **网络抖动观察**: 下载大文件时观察速度波动

---

## 📝 技术说明

- 文件内容使用 `os.urandom` / `random.randbytes` 生成,为**随机字节**,CDN 无法压缩,测试结果真实
- 真实下载页使用相对路径 (`../files/`),适配任意部署域名 (含 GitHub Pages 子路径)
- 主题偏好存储于 `localStorage`,下次访问自动应用
- 真实页 `/dl/` 已加 `noindex,nofollow`,不会被搜索引擎收录

---

## 📄 许可证

[MIT License](LICENSE)
