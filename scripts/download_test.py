#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
下载测试脚本 (刷流量)
从已部署的静态网站循环下载文件, 用于测试 CDN / 网速 / 流量统计。

用法:
    python scripts/download_test.py https://your-site.example.com
    python scripts/download_test.py https://your-site.example.com --loop 10
    python scripts/download_test.py https://your-site.example.com --file 25MB --loop 5
"""

import argparse
import time
import urllib.request
import urllib.error
from pathlib import Path

# 可用文件列表 (需与 generate_files.py 中的 DEFAULT_SIZES 保持一致)
AVAILABLE_FILES = [
    "1KB", "10KB", "100KB", "512KB",
    "1MB", "5MB", "10MB", "15MB", "20MB", "25MB",
]


def download_file(base_url: str, file_name: str, timeout: int = 60) -> tuple:
    """
    下载指定文件并返回 (是否成功, 字节数, 耗时秒数, 速度 MB/s)。
    """
    # CLI 使用友好名 (如 25MB), 实际文件带 .bin 扩展名以命中 CDN 缓存
    url = f"{base_url.rstrip('/')}/files/{file_name}.bin"
    start = time.time()
    try:
        with urllib.request.urlopen(url, timeout=timeout) as resp:
            data = resp.read()
        elapsed = time.time() - start
        size = len(data)
        speed = (size / 1024 / 1024) / elapsed if elapsed > 0 else 0
        return True, size, elapsed, speed
    except (urllib.error.URLError, TimeoutError) as e:
        elapsed = time.time() - start
        print(f"  [错误] 下载失败: {e}")
        return False, 0, elapsed, 0


def format_speed(speed_mbs: float) -> str:
    """格式化下载速度。"""
    if speed_mbs >= 1:
        return f"{speed_mbs:.2f} MB/s"
    return f"{speed_mbs * 1024:.2f} KB/s"


def main():
    parser = argparse.ArgumentParser(description="下载测试 / 刷流量脚本")
    parser.add_argument("url", help="静态网站根 URL, 如 https://your-site.example.com")
    parser.add_argument(
        "--file",
        default="all",
        help=f"指定下载的文件名 (all 表示全部), 可选: {', '.join(AVAILABLE_FILES)}",
    )
    parser.add_argument(
        "--loop",
        type=int,
        default=1,
        help="循环下载次数 (默认 1)",
    )
    parser.add_argument(
        "--timeout",
        type=int,
        default=60,
        help="单次下载超时秒数 (默认 60)",
    )
    args = parser.parse_args()

    files = AVAILABLE_FILES if args.file.lower() == "all" else [args.file]
    for f in files:
        if f not in AVAILABLE_FILES:
            print(f"错误: 未知文件名 '{f}', 可选: {', '.join(AVAILABLE_FILES)}")
            return

    print(f"目标站点: {args.url}")
    print(f"下载文件: {files}")
    print(f"循环次数: {args.loop}")
    print("=" * 60)

    total_bytes = 0
    total_time = 0
    success_count = 0

    for i in range(1, args.loop + 1):
        print(f"\n--- 第 {i}/{args.loop} 轮 ---")
        for file_name in files:
            print(f"下载 {file_name} ...", end=" ", flush=True)
            ok, size, elapsed, speed = download_file(args.url, file_name, args.timeout)
            if ok:
                success_count += 1
                total_bytes += size
                total_time += elapsed
                print(f"完成 ({size} 字节, {elapsed:.2f}s, {format_speed(speed)})")
            else:
                print("失败")

    print("\n" + "=" * 60)
    print("汇总:")
    print(f"  成功下载: {success_count} 次")
    print(f"  总下载量: {total_bytes} 字节 ({total_bytes / 1024 / 1024:.2f} MB)")
    print(f"  总耗时:   {total_time:.2f}s")
    if total_time > 0:
        print(f"  平均速度: {format_speed((total_bytes / 1024 / 1024) / total_time)}")
    print("完成!")


if __name__ == "__main__":
    main()
