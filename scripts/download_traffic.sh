#!/usr/bin/env bash
#
# 轻量终端下载测试脚本 (依赖 bash + curl)
#
# 适用环境:
#   - Linux 原生
#   - macOS 原生
#   - Windows 的 Git Bash / WSL / MSYS2
#
# 四种策略:
#   full            最大速度 (不限速, curl 默认)
#   fixed SPEED     固定速度,  例如 500K  2M  (curl --limit-rate 格式: K/M/G)
#   jitter BASE     准随机抖动, BASE 是基准, 每轮随机速度 = BASE × rand(0.35, 2.0)
#   custom SPEED    自定义速度, 等同 fixed
#
# 用法:
#   bash scripts/download_traffic.sh https://your-site.example.com full 5
#   bash scripts/download_traffic.sh https://your-site.example.com fixed 2M 10 --file 25MB
#   bash scripts/download_traffic.sh https://your-site.example.com jitter 1M 3
#   bash scripts/download_traffic.sh https://your-site.example.com custom 800K 5
#
# 参数:
#   $1  URL                 站点根地址 (必填)
#   $2  MODE                full | fixed | jitter | custom  (必填)
#   $3  SPEED_OR_LOOP       当 MODE=full: 循环次数; 其它: 速度
#   $4  LOOP(可选)          MODE!=full 时的循环次数
#   --file FILE             指定一个文件名或 all (默认 all)
#   --save /path            不落盘默认, 指定该选项保存到此目录
#   --timeout N             秒, 默认 300
#   --jmin F                jitter 最小倍数, 默认 0.35
#   --jmax F                jitter 最大倍数, 默认 2.0

set -u

URL=""
MODE=""
SPEED=""
LOOP=1
FILE="all"
SAVE_DIR=""
TIMEOUT=300
JMIN=0.35
JMAX=2.0

# --------- 解析参数 ----------
# 前 1-4 个位置参数按旧格式解析, 之后解析 --key val 形式
pos=()
argv=( "$@" )
i=0
while [ $i -lt ${#argv[@]} ]; do
    a="${argv[$i]}"
    case "$a" in
        --file)
            FILE="${argv[$((i+1))]}"; i=$((i+2));;
        --save)
            SAVE_DIR="${argv[$((i+1))]}"; i=$((i+2));;
        --timeout)
            TIMEOUT="${argv[$((i+1))]}"; i=$((i+2));;
        --jmin)
            JMIN="${argv[$((i+1))]}"; i=$((i+2));;
        --jmax)
            JMAX="${argv[$((i+1))]}"; i=$((i+2));;
        -h|--help)
            sed -n '2,30p' "$0"; exit 0;;
        *)
            pos+=( "$a" ); i=$((i+1));;
    esac
done

if [ ${#pos[@]} -lt 2 ]; then
    echo "用法: $0 URL MODE [SPEED|LOOP] [LOOP] [--file ...] [--save ...]" >&2
    echo "查看 $0 顶部注释或 -h" >&2
    exit 2
fi
URL="${pos[0]}"
MODE="${pos[1]}"

case "$MODE" in
    full)
        LOOP="${pos[2]:-1}"
        MODE_LABEL="最大速度 (不限速)";;
    fixed|custom)
        if [ ${#pos[@]} -lt 3 ]; then
            echo "错误: $MODE 模式需 SPEED 参数 (如 500K 或 2M)" >&2; exit 2
        fi
        SPEED="${pos[2]}"
        LOOP="${pos[3]:-1}"
        MODE_LABEL="$MODE 速度=$SPEED";;
    jitter)
        if [ ${#pos[@]} -lt 3 ]; then
            echo "错误: jitter 模式需 BASE 速度 (如 1M)" >&2; exit 2
        fi
        SPEED="${pos[2]}"
        LOOP="${pos[3]:-1}"
        MODE_LABEL="准随机抖动 基准=$SPEED ×[$JMIN,$JMAX]";;
    *)
        echo "错误: 未知模式 $MODE" >&2; exit 2;;
esac

# ---------- 工具 ----------
FILES_ALL=(1KB 10KB 100KB 512KB 1MB 5MB 10MB 15MB 20MB 25MB)
if [ "$FILE" = "all" ]; then
    FILE_LIST=( "${FILES_ALL[@]}" )
else
    ok=0
    for f in "${FILES_ALL[@]}"; do
        if [ "$f" = "$FILE" ]; then ok=1; break; fi
    done
    if [ $ok -eq 0 ]; then
        echo "错误: 未知文件 $FILE, 可选: all/${FILES_ALL[*]}" >&2; exit 2
    fi
    FILE_LIST=( "$FILE" )
fi

# 随机 0..1 浮点数 (用 awk, 跨环境稳)
rand_f() {
    awk -v s="${RANDOM:-$$}" 'BEGIN{srand(s); print rand()}'
}

# 用 awk 对 "500K" / "2M" 这种速度字符串乘以一个系数再转成 curl --limit-rate 接受的字符串
mul_rate() {
    # $1: 原速率, 形如 500K/2M/1G/1024 (无单位=B/s)
    # $2: 倍率
    awk -v r="$1" -v m="$2" '
    BEGIN{
        n=substr(r,1,length(r)-1); u=toupper(substr(r,length(r)));
        if (u!="K" && u!="M" && u!="G") { n=r; u="B"; }
        # 统一转为 B 再乘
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

human_bytes() {
    awk -v b="$1" 'BEGIN{
        s="B KMGT"; i=1;
        while (b>=1024 && i<=4) { b/=1024; i++; }
        if (i==1) printf "%d B\n", b;
        else      printf "%.2f %ciB\n", b, substr(s,i,1);
    }'
}

# ---------- 下载一次 ----------
download_once() {
    local name="$1" limit_opt="$2" out_opt="$3"
    local full_url="${URL%/}/files/$name"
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
    TIMESUM=$(awk -v a="$TIMESUM" -v b="$dt" 'BEGIN{printf "%.3f", a+b}')
    OK_N=$((OK_N+1))
    return 0
}

# ---------- 主循环 ----------
ACCUM=0
TIMESUM=0
OK_N=0
FAIL_N=0

echo "站点:    $URL"
echo "模式:    $MODE_LABEL"
echo "文件:    ${FILE_LIST[*]}"
echo "循环:    $LOOP 轮"
echo "落盘:    ${SAVE_DIR:-否 (写 /dev/null)}"
echo "超时:    ${TIMEOUT}s"
echo "================================================================"

start_all=$(date +%s.%N)

for ((n=1; n<=LOOP; n++)); do
    # 本循环的 jitter 速率
    loop_limit=""
    case "$MODE" in
        full)               loop_limit="";;
        fixed|custom)       loop_limit="--limit-rate $SPEED";;
        jitter)
            r=$(rand_f)
            factor=$(awk -v r="$r" -v lo="$JMIN" -v hi="$JMAX" 'BEGIN{printf "%.4f", lo + r*(hi-lo)}')
            js=$(mul_rate "$SPEED" "$factor")
            loop_limit="--limit-rate $js"
            ;;
    esac

    for f in "${FILE_LIST[@]}"; do
        # 每 loop 重新给 jitter 一个速度, 子文件之间也偶尔换 (jitter 更没规律)
        eff_limit="$loop_limit"
        if [ "$MODE" = "jitter" ] && [ "$(rand_f | awk '{if($1<0.45)print 1;else print 0}')" = "1" ]; then
            r=$(rand_f)
            factor=$(awk -v r="$r" -v lo="$JMIN" -v hi="$JMAX" 'BEGIN{printf "%.4f", lo + r*(hi-lo)}')
            js=$(mul_rate "$SPEED" "$factor")
            eff_limit="--limit-rate $js"
        fi

        echo ""
        echo ">>> 第 $n/$LOOP 轮  $f  ${eff_limit:-不限速}"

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
    done
done

walltime=$(awk -v a="$start_all" -v b="$(date +%s.%N)" 'BEGIN{printf "%.2f", b-a}')
overall_avg=$(awk -v s="$ACCUM" -v t="$walltime" 'BEGIN{if(t>0)printf "%.2f", s/1024/1024/t; else print "0"}')

echo ""
echo "================================================================"
echo "汇总:"
echo "  成功/失败: $OK_N / $FAIL_N"
echo "  总下载量:   $(human_bytes "$ACCUM")  ($(awk -v s="$ACCUM" 'BEGIN{printf "%.2f MB  %.4f GB", s/1024/1024, s/1024/1024/1024}'))"
echo "  真实墙钟:   ${walltime}s"
echo "  平均速度:   ${overall_avg}MiB/s"
echo "完成。"
