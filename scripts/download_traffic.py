#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
终端下载测试脚本 (跨平台: Windows / Linux / macOS)

支持 4 种下载策略:
  1) full       : 最大速度 (不限速, 带宽跑满)
  2) fixed      : 固定速度 (--speed N, 单位 KB/s 或 MB/s, 如 500KB, 2MB)
  3) jitter     : 准随机限速波动 (无规律, 在基准速度附近随机抖动, 且每几秒重采样一次)
  4) custom     : 自定义速度 (等同 fixed, 但别名保留便于理解)

所有策略均支持:
  - 循环下载 N 轮 (--loop)
  - 指定文件或 all (--file)
  - 仅统计下载量 (不落盘 /dev/null 风格) 或保存到目录 (--save)
  - 每秒一次的实时速度/累计流量输出
  - 纯 Python 标准库 (urllib), 不依赖 requests/httpx, 开箱即用

用法示例:
  # 最大速度, 全部文件循环 5 次 (不落盘)
  python scripts/download_traffic.py https://example.com full --loop 5

  # 固定 2MB/s 速度, 仅下载 25MB 文件 10 次
  python scripts/download_traffic.py https://example.com fixed --file 25MB --speed 2MB --loop 10

  # 随机抖动速度 (基准 1MB/s, 范围 ±60%, 每 3-8 秒切换一次)
  python scripts/download_traffic.py https://example.com jitter --base 1MB --loop 3

  # 自定义 500KB/s
  python scripts/download_traffic.py https://example.com custom --speed 500KB --file all
"""

import argparse
import random
import sys
import time
import urllib.request
import urllib.error
from pathlib import Path

# 可用文件列表 (与 generate_files.py 一致)
AVAILABLE_FILES = [
    "1KB", "10KB", "100KB", "512KB",
    "1MB", "5MB", "10MB", "15MB", "20MB", "25MB",
]

# 输出刷新控制
_LINE_CLEAR = "\r\033[K" if sys.stdout.isatty() else ""


# ----------------------- 工具函数 -----------------------

def parse_rate(s: str) -> int:
    """解析 '500KB' / '2MB' / '1024' 为 bytes/s。单位大小写不敏感。"""
    s = s.strip().upper()
    if not s:
        raise ValueError("速度不能为空")
    multipliers = {
        "KB": 1024, "K": 1024,
        "MB": 1024 * 1024, "M": 1024 * 1024,
        "GB": 1024 ** 3, "G": 1024 ** 3,
        "B": 1, "": 1,
    }
    # 从末尾匹配最长单位
    for unit in sorted(multipliers.keys(), key=len, reverse=True):
        if s.endswith(unit):
            num_s = s[: -len(unit)]
            break
    else:
        num_s = s
    try:
        num = float(num_s)
    except ValueError:
        raise ValueError(f"无法解析速度: {s}")
    return int(num * multipliers[unit])


def format_bytes(n: float) -> str:
    for unit in ("B", "KB", "MB", "GB"):
        if n < 1024:
            return f"{n:.2f}{unit}"
        n /= 1024
    return f"{n:.2f}TB"


def format_rate(bps: float) -> str:
    return format_bytes(bps) + "/s"


def build_url(base: str, name: str) -> str:
    return f"{base.rstrip('/')}/files/{name}"


# ----------------------- 节流下载核心 -----------------------

def _chunked_download(
    url: str,
    get_target_bps,           # 可调用对象: 返回当前目标速度 (bytes/s); None 表示不限速
    save_path: Path | None,   # None 则写到位桶 (不占磁盘)
    timeout: int,
    progress_cb,              # progress_cb(inst_bytes, inst_bps, total_bytes, elapsed)
    report_interval: float = 0.5,
) -> tuple[bool, int, float]:
    """
    执行一次带可选限速的单文件下载。
    返回 (success, total_bytes, elapsed_seconds)。
    """
    start = time.time()
    last_report = start
    inst_window_start = start
    inst_window_bytes = 0
    total_bytes = 0
    out_f = None
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "download-traffic/1.0"})
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            chunk_size = 64 * 1024  # 64KB 读块
            if save_path is not None:
                save_path.parent.mkdir(parents=True, exist_ok=True)
                out_f = open(save_path, "wb")
            while True:
                # 读块
                buf = resp.read(chunk_size)
                if not buf:
                    break
                if out_f:
                    out_f.write(buf)
                total_bytes += len(buf)
                inst_window_bytes += len(buf)

                # 限速
                if get_target_bps is not None:
                    target = get_target_bps()
                    if target and target > 0:
                        # 以 "理想耗时 = 已读字节 / 目标速度" 与真实耗时比较; 不足就 sleep
                        ideal_elapsed = total_bytes / target
                        real_elapsed = time.time() - start
                        if real_elapsed < ideal_elapsed:
                            sleep_s = ideal_elapsed - real_elapsed
                            # 最多睡 0.1s, 保证响应 Ctrl+C
                            time.sleep(min(sleep_s, 0.1))

                # 进度回调
                now = time.time()
                if now - last_report >= report_interval:
                    win_elapsed = now - inst_window_start
                    inst_bps = (inst_window_bytes / win_elapsed) if win_elapsed > 0 else 0
                    progress_cb(len(buf), inst_bps, total_bytes, now - start)
                    last_report = now
                    inst_window_start = now
                    inst_window_bytes = 0
        success = True
    except (urllib.error.URLError, TimeoutError, OSError) as e:
        print(f"\n[错误] 下载失败 {url}: {e}", file=sys.stderr)
        success = False
    finally:
        if out_f:
            out_f.close()
    elapsed = time.time() - start
    return success, total_bytes, elapsed


# ----------------------- 4 种策略的目标速度生成器 -----------------------

def make_full():
    return None  # 不限速


def make_fixed(speed_bps: int):
    def get_target() -> int:
        return speed_bps
    return get_target


def make_jitter(base_bps: int,
                min_factor: float = 0.3,
                max_factor: float = 2.0,
                min_switch: float = 2.5,
                max_switch: float = 8.0,
                seed=None):
    """
    准随机抖动:
      - 速度 = base_bps × [min_factor, max_factor] 之间的随机倍数
      - 每 [min_switch, max_switch] 秒重新采样一次倍数
      - 倍数之间用平滑过渡 (实际实现为: 两段之间线性插值避免骤变)
    """
    rng = random.Random(seed)
    next_switch = time.time() + rng.uniform(min_switch, max_switch)
    cur_factor = rng.uniform(min_factor, max_factor)
    # 下一段的倍数 (用于线性过渡)
    next_factor = rng.uniform(min_factor, max_factor)
    seg_start = time.time()
    seg_end = next_switch

    def get_target() -> int:
        nonlocal cur_factor, next_factor, seg_start, seg_end, next_switch
        now = time.time()
        if now >= next_switch:
            # 推进到下一段
            cur_factor = next_factor
            next_factor = rng.uniform(min_factor, max_factor)
            seg_start = now
            dur = rng.uniform(min_switch, max_switch)
            seg_end = now + dur
            next_switch = seg_end
        # 线性插值, 让速度平滑过渡 (避免像阶梯)
        t = 0.0
        if seg_end > seg_start:
            t = (now - seg_start) / (seg_end - seg_start)
            # 用 ease-in-out 曲线让过渡更自然
            t = t * t * (3 - 2 * t)
        f = cur_factor + (next_factor - cur_factor) * t
        # 偶尔在 5% 概率下切到"短暂骤降/骤升",更像真实不规则
        if rng.random() < 0.03:
            f *= rng.uniform(0.2, 1.5)
        return max(1, int(base_bps * f))
    return get_target


# ----------------------- 主流程 -----------------------

def run(args):
    files = AVAILABLE_FILES if args.file.lower() == "all" else [args.file]
    for f in files:
        if f not in AVAILABLE_FILES:
            print(f"错误: 未知文件名 '{f}', 可选: all / {', '.join(AVAILABLE_FILES)}",
                  file=sys.stderr)
            sys.exit(2)

    # 按策略组装目标速度函数
    if args.mode == "full":
        get_target = make_full()
        mode_label = "最大速度 (不限速)"
    elif args.mode in ("fixed", "custom"):
        if not args.speed:
            print("错误: fixed/custom 模式需指定 --speed (如 2MB / 500KB)", file=sys.stderr)
            sys.exit(2)
        bps = parse_rate(args.speed)
        get_target = make_fixed(bps)
        mode_label = f"固定速度 {format_rate(bps)}"
    elif args.mode == "jitter":
        if not args.base:
            print("错误: jitter 模式需指定 --base 基准速度 (如 1MB)", file=sys.stderr)
            sys.exit(2)
        base = parse_rate(args.base)
        get_target = make_jitter(
            base_bps=base,
            min_factor=args.jmin,
            max_factor=args.jmax,
            min_switch=args.jsmin,
            max_switch=args.jsmax,
            seed=args.seed,
        )
        mode_label = (f"准随机抖动 基准={format_rate(base)} "
                      f"×[{args.jmin:.2f}, {args.jmax:.2f}] 每 {args.jsmin:.1f}-{args.jsmax:.1f}s 重采样")
    else:
        print(f"错误: 未知模式 {args.mode}", file=sys.stderr)
        sys.exit(2)

    save_dir = Path(args.save_dir).resolve() if args.save_dir else None

    # 汇总统计
    grand_total_bytes = 0
    grand_total_elapsed = 0.0
    success_total = 0
    fail_total = 0

    def progress_cb(just_bytes, inst_bps, total_bytes, elapsed):
        # 同行刷新进度
        line = (f"[实时] 瞬速 {format_rate(inst_bps):>12} | "
                f"已下载 {format_bytes(total_bytes):>10} | 用时 {elapsed:>6.1f}s")
        sys.stdout.write(_LINE_CLEAR + line)
        sys.stdout.flush()

    print(f"站点:    {args.url}")
    print(f"模式:    {mode_label}")
    print(f"文件:    {files}")
    print(f"循环:    {args.loop} 轮")
    print(f"落盘:    {'是 -> ' + str(save_dir) if save_dir else '否 (内存/位桶, 不写磁盘)'}")
    print(f"超时:    {args.timeout}s")
    print("=" * 70)

    start_all = time.time()
    for loop_idx in range(1, args.loop + 1):
        for file_name in files:
            url = build_url(args.url, file_name)
            save_path = None
            if save_dir is not None:
                # 每轮一个子目录, 避免互相覆盖
                save_path = save_dir / f"loop{loop_idx}" / file_name
            print(f"\n>>> 第 {loop_idx}/{args.loop} 轮 下载 {file_name}  {url}")

            ok, b, e = _chunked_download(
                url=url,
                get_target_bps=get_target,
                save_path=save_path,
                timeout=args.timeout,
                progress_cb=progress_cb,
                report_interval=1.0,
            )
            # 清掉进度行
            sys.stdout.write(_LINE_CLEAR)
            sys.stdout.flush()

            if ok:
                success_total += 1
                grand_total_bytes += b
                grand_total_elapsed += e
                avg_bps = (b / e) if e > 0 else 0
                print(f"    ✔ {file_name}  {format_bytes(b)} 用时 {e:.2f}s  平均 {format_rate(avg_bps)}")
            else:
                fail_total += 1
                print(f"    ✗ {file_name} 失败")

    total_elapsed_all = time.time() - start_all
    overall_avg = (grand_total_bytes / total_elapsed_all) if total_elapsed_all > 0 else 0

    print("\n" + "=" * 70)
    print("汇总:")
    print(f"  成功/失败: {success_total}/{fail_total}")
    print(f"  总下载量:   {format_bytes(grand_total_bytes)} "
          f"({grand_total_bytes / 1024 / 1024:.2f} MB, "
          f"{grand_total_bytes / 1024 / 1024 / 1024:.4f} GB)")
    print(f"  真实墙钟:   {total_elapsed_all:.2f}s")
    print(f"  平均速度:   {format_rate(overall_avg)}")
    print("完成。")


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(
        description="终端下载测试脚本 (跨平台): 支持 full/fixed/jitter/custom 四种限速策略",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog=__doc__,
    )
    p.add_argument("url", help="静态站点根 URL, 例如 https://your-site.example.com")
    p.add_argument("mode", choices=["full", "fixed", "jitter", "custom"],
                   help="下载策略")
    p.add_argument("--file", default="all",
                   help=f"下载的文件名 (all 表示全部). 可选: {', '.join(AVAILABLE_FILES)}")
    p.add_argument("--loop", type=int, default=1, help="循环下载的轮数 (默认 1)")
    p.add_argument("--timeout", type=int, default=300, help="单次下载超时秒数 (默认 300)")
    p.add_argument("--save-dir", default=None,
                   help="如指定, 下载内容会落盘到该目录下 (默认不落盘, 直接丢弃省磁盘)")

    # 速度参数
    p.add_argument("--speed", default=None,
                   help="fixed/custom 模式使用, 例如 500KB / 2MB / 1024")
    p.add_argument("--base", default=None,
                   help="jitter 模式的基准速度, 例如 1MB (实际速度在此基础上抖动)")

    # jitter 精细调节
    p.add_argument("--jmin", type=float, default=0.35,
                   help="jitter: 最小倍数 (默认 0.35)")
    p.add_argument("--jmax", type=float, default=1.9,
                   help="jitter: 最大倍数 (默认 1.9)")
    p.add_argument("--jsmin", type=float, default=2.5,
                   help="jitter: 最短切换间隔秒 (默认 2.5)")
    p.add_argument("--jsmax", type=float, default=8.0,
                   help="jitter: 最长切换间隔秒 (默认 8.0)")
    p.add_argument("--seed", type=int, default=None,
                   help="jitter: 随机种子 (不填则完全随机)")
    return p


def main():
    parser = build_parser()
    args = parser.parse_args()
    run(args)


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        print("\n已中止。")
        sys.exit(130)
