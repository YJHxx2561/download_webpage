#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
文件生成脚本
用于在 files/ 目录下生成从 1KB 到 25MB 不同大小的测试文件，
供静态网站提供下载，用于流量测试 / 网速测试 / CDN 测速。

每个规格生成两份: 无扩展名文件 (兼容旧直链) 与 .bin 副本 (网页默认, 命中 CDN 缓存)。

用法:
    python scripts/generate_files.py           # 生成默认大小的文件
    python scripts/generate_files.py --clean   # 清空 files/ 目录后重新生成
"""

import os
import argparse
import random
import string
from pathlib import Path

# 默认生成的文件大小列表 (单位: 字节)
# 1KB / 10KB / 100KB / 512KB / 1MB / 5MB / 10MB / 15MB / 20MB / 25MB
DEFAULT_SIZES = [
    ("1KB",   1 * 1024),
    ("10KB",  10 * 1024),
    ("100KB", 100 * 1024),
    ("512KB", 512 * 1024),
    ("1MB",   1 * 1024 * 1024),
    ("5MB",   5 * 1024 * 1024),
    ("10MB",  10 * 1024 * 1024),
    ("15MB",  15 * 1024 * 1024),
    ("20MB",  20 * 1024 * 1024),
    ("25MB",  25 * 1024 * 1024),
]

# 额外为每个规格生成带 .bin 扩展名的副本:
# 网页默认使用 .bin 路径, 让 Cloudflare 默认缓存规则命中; 无扩展名文件保留以兼容旧直链
BIN_SUFFIX = ".bin"

# files 目录 (相对于本脚本所在 scripts/ 的上一级)
FILES_DIR = Path(__file__).resolve().parent.parent / "files"


def human_readable(num_bytes: int) -> str:
    """将字节数转换为人类可读的大小字符串。"""
    for unit in ["B", "KB", "MB", "GB"]:
        if num_bytes < 1024:
            return f"{num_bytes:.2f}{unit}"
        num_bytes /= 1024
    return f"{num_bytes:.2f}TB"


def generate_random_content(size: int) -> bytes:
    """
    生成指定大小的随机字节内容。
    使用 random.randbytes 以保证内容不可压缩 (避免 CDN 压缩影响测试结果)。
    Python 3.9+ 支持 random.randbytes。
    """
    if hasattr(random, "randbytes"):
        return random.randbytes(size)
    # 回退方案: 使用 os.urandom
    return os.urandom(size)


def clean_files_dir():
    """清空 files/ 目录下的所有文件。"""
    if FILES_DIR.exists():
        for item in FILES_DIR.iterdir():
            if item.is_file():
                item.unlink()
                print(f"  已删除: {item.name}")


def main():
    parser = argparse.ArgumentParser(description="生成不同大小的测试文件用于流量测试")
    parser.add_argument(
        "--clean",
        action="store_true",
        help="生成前先清空 files/ 目录",
    )
    args = parser.parse_args()

    if args.clean:
        print("正在清空 files/ 目录...")
        clean_files_dir()

    print(f"将在目录生成文件: {FILES_DIR}")
    print("-" * 50)

    total_size = 0
    for name, size in DEFAULT_SIZES:
        # 同一份随机内容写两份: 无扩展名 (兼容旧直链) 与 .bin (命中 CDN 缓存)
        content = generate_random_content(size)
        FILES_DIR.mkdir(parents=True, exist_ok=True)
        for filename in (name, name + BIN_SUFFIX):
            file_path = FILES_DIR / filename
            with open(file_path, "wb") as f:
                f.write(content)
            actual_size = file_path.stat().st_size
            total_size += actual_size
            print(f"  生成: {filename:<12} 实际大小: {human_readable(actual_size):>10}")

    print("-" * 50)
    print(f"共生成 {len(DEFAULT_SIZES) * 2} 个文件 (原文件 + .bin 副本), 总计 {human_readable(total_size)}")
    print("完成!")


if __name__ == "__main__":
    main()
