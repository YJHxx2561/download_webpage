# Download Webpage

一个静态网页项目,提供从 **1KB 到 25MB** 不同大小的文件下载,用于 **网速测试 / CDN 测速 / 下载测试**。

主体为纯静态网页 (HTML + CSS + JS,无构建步骤),配套 Python 脚本用于生成测试文件与批量循环下载,**根路径 `/` 即为 NetPulse 浏览器端流量消耗面板**(带出口 IP / 连通性检测)。支持直接部署到 **Cloudflare Workers / Pages**、**EdgeOne**、**GitHub Pages**(均无需构建命令,直接上传即可)。站点已开启全站 CORS 响应头,可被跨源 fetch 访问。

---

## 🔒 伪装设计

- **根路径 `/`** 为 NetPulse 流量消耗主页 (`index.html`),页面顶部有按钮可跳转到 `/dl/`
- **下载页位于 `/dl/`** (`dl/index.html`),已设置 `<meta name="robots" content="noindex, nofollow">` 防止搜索引擎收录
- `/netpulse/` 保留为**兼容跳转页**,会自动回到根目录;主页同样设置 `noindex, nofollow`
- 仍附带 `50x.html` 错误页,页面文案不出现敏感字眼

> 如需更换下载页路径,直接重命名 `dl/` 文件夹并修改主页按钮链接即可 (内部均为相对路径 `../files/`、`../css/`、`../js/`)。

---

## ✨ 特性

- 📦 提供 10 种标准大小文件 (1KB ~ 25MB),内容为随机字节不可压缩
- 🌙 主题默认跟随系统 (`prefers-color-scheme`),右上角可手动切换并记住偏好;手动设置后不再随系统变化
- 📱 移动端响应式适配,文件逐行居中显示
- 📋 每个文件提供「下载」与「复制直链」按钮
- ⚡ 纯静态,无需构建,直接上传即用
- 🌐 全站 CORS: `Access-Control-Allow-Origin: *`,支持跨源 fetch
- 🩸 根路径流量消耗面板: 多线程反复请求、实时速率图表、流量/时长/次数停止条件、防息屏
- 🌍 底部出口地址检测: 国内/国外 IPv4、IPv6,以及百度 / Cloudflare 连通性延迟
- 📲 PWA 支持: 可安装到桌面 / 主屏幕,应用外壳离线可用,不影响跨域测速
- 🐍 配套 Python 脚本: 生成文件 / 批量循环下载

---

## 📁 项目结构

```
download_webpage/
├── index.html              # [主页] NetPulse 流量消耗面板 (根路径)
├── 50x.html                # nginx 错误页
├── manifest.json           # PWA 清单
├── sw.js                   # PWA Service Worker (仅缓存应用外壳)
├── icons/                  # PWA 图标 (192 / 512)
│   ├── icon-192.png
│   └── icon-512.png
├── dl/                     # 下载面板
│   └── index.html          #   访问 /dl/ 打开
├── netpulse/               # 兼容跳转页 (自动回到根目录)
│   └── index.html
├── css/
│   ├── style.css           # 明暗主题样式 (含移动端适配)
│   └── netpulse.css        # NetPulse 专用样式 + IP 检测卡片
├── js/
│   ├── main.js             # /dl/ 文件列表渲染 / 主题切换 / 复制链接
│   ├── netpulse.js         # 多线程请求 / 统计 / 图表 / 停止条件 / IP 检测
│   ├── nodes.js            # 闲云博客 + net.wfso.cn 共 250 个公开测速节点 (静态数据)
│   └── pwa.js              # Service Worker 注册
├── files/                  # 测试文件目录 (1KB - 25MB, 每个规格两份, 共 20 个文件)
│   ├── 1KB / 1KB.bin       #   无扩展名: 兼容旧直链; .bin: 网页默认, 命中 CDN 缓存
│   ├── 10KB / 10KB.bin
│   ├── 100KB / 100KB.bin
│   ├── 512KB / 512KB.bin
│   ├── 1MB / 1MB.bin
│   ├── 5MB / 5MB.bin
│   ├── 10MB / 10MB.bin
│   ├── 15MB / 15MB.bin
│   ├── 20MB / 20MB.bin
│   └── 25MB / 25MB.bin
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

> **双份兼容**: 每个规格同时提供无扩展名文件 (`/files/25MB`,兼容原有直链与脚本) 和 `.bin` 副本 (`/files/25MB.bin`,网页与 CLI 默认使用,可命中 Cloudflare 默认缓存规则)。两者内容一致。生成脚本会同时生成两份。

| 文件名 | 大小 | 字节数 |
|--------|------|--------|
| 1KB / 1KB.bin | 1 KB | 1,024 |
| 10KB / 10KB.bin | 10 KB | 10,240 |
| 100KB / 100KB.bin | 100 KB | 102,400 |
| 512KB / 512KB.bin | 512 KB | 524,288 |
| 1MB / 1MB.bin | 1 MB | 1,048,576 |
| 5MB / 5MB.bin | 5 MB | 5,242,880 |
| 10MB / 10MB.bin | 10 MB | 10,485,760 |
| 15MB / 15MB.bin | 15 MB | 15,728,640 |
| 20MB / 20MB.bin | 20 MB | 20,971,520 |
| 25MB / 25MB.bin | 25 MB | 26,214,400 |

文件内容为 **随机字节**,不可压缩,能真实反映下载带宽。

---

## 🛠 本地使用

### 1. 生成测试文件

`files/` 目录下的文件已随仓库提交,无需重新生成。如需重新生成:

```bash
# 生成默认大小的文件 (每个规格生成无扩展名 + .bin 两份, 覆盖现有)
python scripts/generate_files.py

# 先清空 files/ 再生成
python scripts/generate_files.py --clean
```

### 2. 本地预览站点

无需构建,直接用任意静态服务器即可。推荐使用 Python 内置服务器:

```bash
# Python 3
python -m http.server 8000

# NetPulse 主页:    http://localhost:8000/
# 下载页:           http://localhost:8000/dl/
# 兼容跳转:         http://localhost:8000/netpulse/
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

> 注意: 文件位于根 `/files/`,脚本会从 `<URL>/files/<文件名>` 下载,与主页无关。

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

### 5. 浏览器流量消耗面板 (主页 `/`)

打开 `https://<你的域名>/`,无需脚本即可在浏览器端消耗流量:

1. 选择目标文件: 默认使用本站 `/files/25MB.bin`,另内置来自 `https://lolicp.com/api/wasted_traffic_plus/` 与 `https://net.wfso.cn/` 的公开测速节点,**合并去重后共 250 个、37 个厂商分组**;已全量重新探测 CORS(189 个支持 / 61 个不支持),在选项中标注 `[CORS]` / `[需no-cors]`,也可填写自定义直链
2. 设置并发线程 (1-32)、停止条件 (流量上限 / 时长 / 请求次数,任一先到即停)
3. 点击「开始消耗」,页面会反复请求目标文件并实时统计总流量、速度、请求次数与延迟
4. 请求自动附加随机参数绕过缓存; 可选开启防息屏,点击总流量卡片可快速设置上限
5. 页面底部为出口地址窗口: 国内 / 国外 IPv4、IPv6 (`v4.ipgg.cn` / `v6.ipgg.cn` / `v4.wuxie.de` / `v6.wuxie.de`),以及百度 / Cloudflare 连通性延迟; 回到前台自动刷新,也可点「刷新」手动触发

**请求模式说明:**

- `CORS` (默认): 可读取实际下载字节数,统计准确。本站文件已开启 `Access-Control-Allow-Origin`,外部资源需自行确认支持 CORS
- `no-cors`: 适用于任意链接,浏览器仍会传输响应体,但 JS 无法读取大小,流量按「预计大小」估算

该页面 100% 由浏览器端 JavaScript 实现,**不产生任何服务端函数 (Function) 调用**,也不写磁盘。

### 6. PWA (安装到桌面)

在 **HTTPS** 环境 (或 `localhost`) 下访问主页,浏览器会自动注册 Service Worker:

- 桌面 Chrome / Edge 地址栏出现安装图标; 手机浏览器菜单选择「安装应用 / 添加到主屏幕」
- 应用外壳 (HTML / CSS / JS / 图标) 可离线打开
- Service Worker **不拦截跨域测速请求、不缓存 `/files/` 大文件**,流量统计与正常浏览完全一致
- 更新前端文件后,发布时把 `sw.js` 中的 `CACHE_VERSION` 递增 (如 `v1` → `v2`),即可刷新离线缓存
- `_headers` / `edgeone.json` 已为 `sw.js`、`manifest.json` 设置 `no-cache`,为图标设置长缓存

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

> 仓库已包含 `.nojekyll` 文件,会禁用 Jekyll 处理,确保二进制文件 (如 `files/25MB.bin`) 按原样提供。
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

`_headers` 文件会为全站设置 CORS 头 (`Access-Control-Allow-Origin: *`),并为 `/files/*` 设置缓存头。Cloudflare Workers 静态资源同样读取该文件,无需 Worker 代码。

### 方式三: EdgeOne Pages (直接上传)

1. 登录 [EdgeOne 控制台](https://console.cloud.tencent.com/edgeone)
2. 进入 **站点加速** → **Pages** → 创建项目
3. 选择 **从 Git 仓库导入** 或 **直接上传**,授权并选择本仓库
4. 构建配置 (会自动读取 `edgeone.json`,均为空构建):
   - **构建命令**: (无)
   - **输出目录**: `.`
5. 点击部署

`edgeone.json` 中已配置全站 CORS 头与 `/files/*` 的缓存头,且 `buildCommand` 为空。

> GitHub Pages 不支持自定义响应头,但主页选择「本站」文件时为同源请求,不依赖 CORS 头即可正常工作。

---

## 🧪 使用场景

- **网速测试**: 下载不同大小文件,直观感受带宽
- **CDN 测速**: 部署到多地 CDN,对比下载速度
- **下载组件调试**: 前端测试下载进度、断点续传等功能
- **网络抖动观察**: 下载大文件时观察速度波动
- **流量套餐测试**: 主页多线程消耗定向/通用流量,验证套餐稳定性与限速策略

---

## 📝 技术说明

- 文件内容使用 `os.urandom` / `random.randbytes` 生成,为**随机字节**,CDN 无法压缩,测试结果真实
- 测试文件双份共存: 无扩展名文件 (`/files/25MB`) 兼容旧直链,`.bin` 副本 (`/files/25MB.bin`) 供网页与 CLI 默认使用。Cloudflare 默认只缓存白名单扩展名,`.bin` 命中缓存规则;无扩展名文件仍保留供旧配置使用。`_headers` / `edgeone.json` 的 `/files/*` 同时设置 `max-age`(浏览器)与 `s-maxage`(CDN 边缘)各 1 天
- NetPulse 对本站 `/files/*.bin` 使用稳定 URL(不加随机参数)以命中缓存;外部测速节点仍加随机参数确保消耗真实流量
- 主页资源使用根目录相对路径 (`files/`、`css/`、`js/`),下载页使用 `../files/`,均适配任意部署域名 (含 GitHub Pages 子路径)
- 主题默认跟随系统,首屏由 `<head>` 内联脚本同步设置以避免闪烁;仅当用户手动切换后才写入 `localStorage` 并固定偏好
- 移动端已修正导航按钮文字与背景的对比度,按钮在明暗主题下均清晰可读
- 主页与 `/dl/` 均已加 `noindex,nofollow`,不会被搜索引擎收录
- CORS 头只在 `_headers` / `edgeone.json` 中各写一条通配规则,避免多规则拼接导致 `Access-Control-Allow-Origin` 值非法
- `/netpulse/` 仅保留兼容跳转页 (`meta refresh` + `location.replace`),旧链接不会 404;所有平台静态托管直接可用,无需重写规则或函数
- 出口 IP 检测使用公共纯文本接口,连通性通过 `no-cors` 请求计时,不在服务端产生任何请求
- Service Worker 以 `self.registration.scope` 为基准构造路径,兼容 GitHub Pages 子路径部署
- 移动端已修复 `.field { display:flex }` 覆盖 `hidden` 的问题; 表单控件、按钮与提示文案均做了窄屏适配

---

## 📄 许可证

[MIT License](LICENSE)
