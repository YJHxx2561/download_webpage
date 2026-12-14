#!/usr/bin/env bash
#
# 轻量终端下载测试脚本 (依赖 bash + curl)
#
# 适用环境:
#   - Linux 原生
#   - macOS 原生
#   - Windows 的 Git Bash / WSL / MSYS2
#
# 五种策略:
#   full            最大速度 (不限速, curl 默认)
#   fixed SPEED     固定速度,  例如 500K  2M  (curl --limit-rate 格式: K/M/G)
#   jitter BASE     准随机抖动, BASE 是基准, 每轮随机速度 = BASE × rand(0.35, 2.0)
#   custom SPEED    自定义速度, 等同 fixed
#   range MIN MAX   绝对值带宽区间随机, 每个文件下载前在 [MIN, MAX] 之间随机选速度
#                   注意: bash 版用 curl --limit-rate, 单次下载中途不换速
#                   (需"同一下载会话中途变速"请用 Python/PowerShell 版)
#
# 终止条件 (优先级: time > bytes > loop):
#   --loop N        跑 N 轮 (默认 1); --loop 0 = 无限循环
#   --time S        总运行时间限制秒数, 到点即停
#   --bytes B       总流量限制 (如 1GB / 500MB), 达到即停
#   无 time/bytes 且 loop=0: 一直刷流量直到 Ctrl+C
#
# 用法:
#   bash scripts/download_traffic.sh https://example.com full 5
#   bash scripts/download_traffic.sh https://example.com fixed 2M 10 --file 25MB
#   bash scripts/download_traffic.sh https://example.com jitter 1M 3
#   bash scripts/download_traffic.sh https://example.com range 500K 2M 5
#   bash scripts/download_traffic.sh https://example.com range 500K 2M --bytes 1GB
#   bash scripts/download_traffic.sh https://example.com full --time 600
#   bash scripts/download_traffic.sh https://example.com range 1M 5M --loop 0
#
# 位置参数:
#   $1 URL                  站点根地址 (必填)
#   $2 MODE                 full | fixed | jitter | custom | range  (必填)
#   $3 SPEED|BASE|MIN|LOOP  根据 MODE 解释 (full 模式为 LOOP)
#   $4 MAX|LOOP(可选)       range 模式: MAX; 其它非 full 模式: LOOP
#   $5 LOOP(可选)           range 模式下的循环次数
# 可选命名参数:
#   --file FILE             指定文件名或 all (默认 all)
#   --save /path            落盘目录 (默认不落盘, 写 /dev/null)
#   --timeout N             秒, 默认 300
#   --loop N                循环次数 (覆盖位置参数; 0=无限)
#   --time S                时间限制秒
#   --bytes B               流量限制 (如 1GB)
#   --jmin F                jitter 最小倍数, 默认 0.35
#   --jmax F                jitter 最大倍数, 默认 2.0

set -u

URL=""
MODE=""
SPEED=""           # fixed/custom SPEED  或  jitter BASE  或  range MIN
RANGE_MAX=""       # range MAX
LOOP=""             # 留空表示未指定, 后面决定默认
FILE="all"
SAVE_DIR=""
TIMEOUT=300
JMIN=0.35
JMAX=2.0
TIME_LIMIT=0
BYTES_LIMIT=""
BYTES_LIMIT_B=0

# --------- 解析参数 ----------
pos=()
argv=( "$@" )
i=0
while [ $i -lt ${#argv[@]} ]; do
    a="${argv[$i]}"
    case "$a" in
        --file)        FILE="${argv[$((i+1))]}"; i=$((i+2));;
        --save)        SAVE_DIR="${argv[$((i+1))]}"; i=$((i+2));;
        --timeout)     TIMEOUT="${argv[$((i+1))]}"; i=$((i+2));;
        --loop)        LOOP="${argv[$((i+1))]}"; i=$((i+2));;
        --time)        TIME_LIMIT="${argv[$((i+1))]}"; i=$((i+2));;
        --bytes)       BYTES_LIMIT="${argv[$((i+1))]}"; i=$((i+2));;
        --jmin)        JMIN="${argv[$((i+1))]}"; i=$((i+2));;
        --jmax)        JMAX="${argv[$((i+1))]}"; i=$((i+2));;
        -h|--help)     sed -n '2,50p' "$0"; exit 0;;
        *)             pos+=( "$a" ); i=$((i+1));;
    esac
done

if [ ${#pos[@]} -lt 2 ]; then
    echo "用法: $0 URL MODE [SPEED|BASE|MIN MAX|LOOP] [--loop N] [--time S] [--bytes B] [--file ...]" >&2
    echo "查看 $0 顶部注释或 -h" >&2
    exit 2
fi
URL="${pos[0]}"
MODE="${pos[1]}"

case "$MODE" in
    full)
        [ -z "$LOOP" ] && LOOP="${pos[2]:-1}"
        MODE_LABEL="最大速度 (不限速)";;
    fixed|custom)
        if [ ${#pos[@]} -lt 3 ]; then
            echo "错误: $MODE 模式需 SPEED (如 500K 或 2M)" >&2; exit 2
        fi
        SPEED="${pos[2]}"
        [ -z "$LOOP" ] && LOOP="${pos[3]:-1}"
        MODE_LABEL="$MODE 速度=$SPEED";;
    jitter)
        if [ ${#pos[@]} -lt 3 ]; then
            echo "错误: jitter 模式需 BASE 速度 (如 1M)" >&2; exit 2
        fi
        SPEED="${pos[2]}"
        [ -z "$LOOP" ] && LOOP="${pos[3]:-1}"
        MODE_LABEL="准随机抖动 基准=$SPEED ×[$JMIN,$JMAX]";;
    range)
        if [ ${#pos[@]} -lt 4 ]; then
            echo "错误: range 模式需 MIN MAX 两个速度 (如 500K 2M)" >&2; exit 2
        fi
        SPEED="${pos[2]}"        # MIN
        RANGE_MAX="${pos[3]}"    # MAX
        [ -z "$LOOP" ] && LOOP="${pos[4]:-1}"
        MODE_LABEL="绝对值区间随机 [$SPEED, $RANGE_MAX] (每文件随机选速)";;
    *)
        echo "错误: 未知模式 $MODE (可选: full/fixed/jitter/custom/range)" >&2; exit 2;;
esac

# ---------- 工具 ----------
FILES_ALL=(1KB 10KB 100KB 512KB 1MB 5MB 10MB 15MB 20MB 25MB)
if [ "$FILE" = "all" ]; then
    FILE_LIST=( "${FILES_ALL[@]}" )
else
    ok=0
    for f in "${FILES_ALL[@]}"; do
        [ "$f" = "$FILE" ] && ok=1 && break
    done
    [ $ok -eq 0 ] && { echo "错误: 未知文件 $FILE, 可选: all/${FILES_ALL[*]}" >&2; exit 2; }
    FILE_LIST=( "$FILE" )
fi

# 解析流量限制 (如 1GB / 500MB / 1024) 为字节数
parse_bytes() {
    awk -v s="$1" 'BEGIN{
        s=toupper(s);
        n=substr(s,1,length(s)-1); u=substr(s,length(s));
        if (u!="K" && u!="M" && u!="G") { n=s; u=""; }
        m=1;
        if (u=="K") m=1024;
        else if (u=="M") m=1024*1024;
        else if (u=="G") m=1024*1024*1024;
        printf "%d\n", n*m;
    }'
}

# 随机 0..1 浮点数 (用 awk, 跨环境稳)
rand_f() {
    awk -v s="${RANDOM:-$$}" 'BEGIN{srand(s); print rand()}'
}

# 用 awk 对 "500K" / "2M" 这种速度字符串乘以一个系数再转成 curl --limit-rate 接受的字符串
mul_rate() {
    awk -v r="$1" -v m="$2" '
    BEGIN{
        n=substr(r,1,length(r)-1); u=toupper(substr(r,length(r)));
        if (u!="K" && u!="M" && u!="G") { n=r; u="B"; }
        if (u=="K") b=n*1024;
        else if (u=="M") b=n*1024*1024;
        else if (u=="G") b=n*1024*1024*1024;
        else b=n;
        b=b*m;
        if (b>=1024*1024*1024)      printf "%.2fG\n", b/(1024*1024*1024);
        else if (b>=1024*1024)      printf "%.2fM\n", b/(1024*1024);
        else if (b>=1024)           printf "%.2fK\n", b/1024;
        else                        printf "%dB\n", int(b);
    }'
}

# 在 [min_str, max_str] 之间随机选一个速度字符串 (绝对值), 返回 curl --limit-rate 格式
rand_in_range() {
    # $1=min_str  $2=max_str  (形如 500K / 2M / 1024)
    awk -v lo="$1" -v hi="$2" -v r="$(awk 'BEGIN{srand(); print rand()}')" '
    BEGIN{
        # 统一转 B
        function toB(s,  n,u){
            s=toupper(s);
            n=substr(s,1,length(s)-1); u=substr(s,length(s));
            if (u!="K" && u!="M" && u!="G") { n=s; u=""; }
            if (u=="K") return n*1024;
            if (u=="M") return n*1024*1024;
            if (u=="G") return n*1024*1024*1024;
            return n;
        }
        loB=toB(lo); hiB=toB(hi);
        if (loB>hiB) { t=loB; loB=hiB; hiB=t; }
        v = loB + r * (hiB - loB);
        if (v>=1024*1024*1024)      printf "%.2fG\n", v/(1024*1024*1024);
        else if (v>=1024*1024)      printf "%.2fM\n", v/(1024*1024);
        else if (v>=1024)           printf "%.2fK\n", v/1024;
        else                        printf "%dB\n", int(v);
    }'
}

human_bytes() {
    awk -v b="$1" 'BEGIN{
        s="B KMGT"; i=1;
        while (b>=1024 && i<=4) { b/=1024; i++; }
        if (i==1) printf "%d B\n", b;
        else      printf "%.2f %ciB\n", b, substr(s,i,1);
    }'
}

human_elapsed() {
    awk -v s="$1" 'BEGIN{
        h=int(s/3600); m=int((s%3600)/60); sec=int(s%60);
        printf "%02d:%02d:%02d\n", h, m, sec;
    }'
}

# ---------- 下载一次 ----------
download_once() {
    local name="$1" limit_opt="$2" out_opt="$3"
    # CLI 使用友好名 (如 25MB), 实际文件带 .bin 扩展名以命中 CDN 缓存
    local full_url="${URL%/}/files/$name.bin"
    echo -n "    ↓ $name ... "
    local st t0 t1 dt size avg
    t0=$(date +%s.%N)
    st=$(curl -sSL --max-time "$TIMEOUT" -w "HTTP %{http_code} SIZE %{size_download} TIME %{time_total}" \
        $limit_opt -o "$out_opt" "$full_url" 2>&1)
    rc=$?
    t1=$(date +%s.%N)
    dt=$(awk -v a="$t0" -v b="$t1" 'BEGIN{printf "%.2f", b-a}')
    code=$(echo "$st" | awk '{for(i=1;i<=NF;i++) if($i=="HTTP"){print $(i+1); exit}}')
    size=$(echo "$st" | awk '{for(i=1;i<=NF;i++) if($i=="SIZE"){print $(i+1); exit}}')
    if [ $rc -ne 0 ] || [ "${code:-0}" -ge 400 ]; then
        echo "失败 (rc=$rc http=${code:-?})"
        echo "$st" >&2
        return 1
    fi
    avg=$(awk -v s="$size" -v t="$dt" 'BEGIN{if(t>0)printf "%.2f", s/1024/1024/t; else print "0"}')
    echo "OK  $(human_bytes "$size")  ${dt}s  平均 ${avg}MiB/s"
    ACCUM=$((ACCUM+size))
    OK_N=$((OK_N+1))
    return 0
}

# ---------- 终止条件 ----------
if [ -n "$BYTES_LIMIT" ]; then
    BYTES_LIMIT_B=$(parse_bytes "$BYTES_LIMIT")
fi

# 是否启用无限循环: loop=0 或 time/bytes 限制存在
INFINITE=0
if [ "${LOOP:-1}" = "0" ]; then INFINITE=1; fi
if [ "$TIME_LIMIT" != "0" ]; then INFINITE=1; fi
if [ "$BYTES_LIMIT_B" -gt 0 ]; then INFINITE=1; fi

if [ "$INFINITE" = "1" ] && [ "${LOOP:-1}" = "0" ]; then
    LOOP_MAX=0
else
    LOOP_MAX="${LOOP:-1}"
    [ "$INFINITE" = "1" ] && LOOP_MAX=0
fi

# 停止条件显示
STOP_LABEL=""
if [ "$TIME_LIMIT" != "0" ]; then
    STOP_LABEL="时间≤$(human_elapsed "$TIME_LIMIT")"
fi
if [ "$BYTES_LIMIT_B" -gt 0 ]; then
    [ -n "$STOP_LABEL" ] && STOP_LABEL="$STOP_LABEL + "
    STOP_LABEL="${STOP_LABEL}流量≤$(human_bytes "$BYTES_LIMIT_B")"
fi
if [ -z "$STOP_LABEL" ]; then
    if [ "$LOOP_MAX" = "0" ]; then
        STOP_LABEL="无限 (Ctrl+C 中止)"
    else
        STOP_LABEL="轮数=$LOOP_MAX"
    fi
fi

# ---------- 主循环 ----------
ACCUM=0
OK_N=0
FAIL_N=0

echo "站点:    $URL"
echo "模式:    $MODE_LABEL"
echo "文件:    ${FILE_LIST[*]}"
echo "终止:    $STOP_LABEL"
echo "落盘:    ${SAVE_DIR:-否 (写 /dev/null)}"
echo "超时:    ${TIMEOUT}s"
echo "================================================================"

start_all=$(date +%s.%N)
n=0
should_stop=0

# 用 trap 保证 Ctrl+C 时打印汇总
trap 'should_stop=1' INT TERM

while [ "$should_stop" = "0" ]; do
    n=$((n+1))
    if [ "$LOOP_MAX" = "0" ]; then
        loop_label="$n/∞"
    else
        loop_label="$n/$LOOP_MAX"
        [ "$n" -gt "$LOOP_MAX" ] && break
    fi

    for f in "${FILE_LIST[@]}"; do
        # 决定本次下载的限速参数
        eff_limit=""
        case "$MODE" in
            full)               eff_limit="";;
            fixed|custom)       eff_limit="--limit-rate $SPEED";;
            jitter)
                r=$(rand_f)
                factor=$(awk -v r="$r" -v lo="$JMIN" -v hi="$JMAX" 'BEGIN{printf "%.4f", lo + r*(hi-lo)}')
                js=$(mul_rate "$SPEED" "$factor")
                eff_limit="--limit-rate $js"
                ;;
            range)
                js=$(rand_in_range "$SPEED" "$RANGE_MAX")
                eff_limit="--limit-rate $js"
                ;;
        esac

        echo ""
        echo ">>> 第 $loop_label 轮  $f  ${eff_limit:-不限速}"

        out="/dev/null"
        if [ -n "$SAVE_DIR" ]; then
            d="$SAVE_DIR/loop$n"
            mkdir -p "$d"
            out="$d/$f"
        fi

        if download_once "$f" "$eff_limit" "$out"; then
            :
        else
            FAIL_N=$((FAIL_N+1))
        fi

        # 实时检查停止条件
        if [ "$TIME_LIMIT" != "0" ]; then
            now=$(date +%s.%N)
            elapsed=$(awk -v a="$start_all" -v b="$now" 'BEGIN{printf "%.2f", b-a}')
            if awk -v e="$elapsed" -v t="$TIME_LIMIT" 'BEGIN{exit !(e>=t)}'; then
                echo ""
                echo "[达到时间限制 $(human_elapsed "$TIME_LIMIT")]"
                should_stop=1; break
            fi
        fi
        if [ "$BYTES_LIMIT_B" -gt 0 ] && [ "$ACCUM" -ge "$BYTES_LIMIT_B" ]; then
            echo ""
            echo "[达到流量限制 $(human_bytes "$BYTES_LIMIT_B")]"
            should_stop=1; break
        fi

        [ "$should_stop" = "1" ] && break
    done

    # 每轮打印累计统计
    if [ "$should_stop" = "0" ]; then
        wall=$(awk -v a="$start_all" -v b="$(date +%s.%N)" 'BEGIN{printf "%.2f", b-a}')
        echo "--- 累计: $(human_bytes "$ACCUM") | 用时 $(human_elapsed "$wall") | 成功 $OK_N 失败 $FAIL_N ---"
    fi
done

trap - INT TERM

walltime=$(awk -v a="$start_all" -v b="$(date +%s.%N)" 'BEGIN{printf "%.2f", b-a}')
overall_avg=$(awk -v s="$ACCUM" -v t="$walltime" 'BEGIN{if(t>0)printf "%.2f", s/1024/1024/t; else print "0"}')

echo ""
echo "================================================================"
echo "汇总:"
echo "  成功/失败: $OK_N / $FAIL_N"
echo "  总下载量:   $(human_bytes "$ACCUM")  ($(awk -v s="$ACCUM" 'BEGIN{printf "%.2f MB  %.4f GB", s/1024/1024, s/1024/1024/1024}'))"
echo "  真实墙钟:   $(human_elapsed "$walltime") (${walltime}s)"
echo "  平均速度:   ${overall_avg}MiB/s"
echo "完成。"
