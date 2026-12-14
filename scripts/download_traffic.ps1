<#
.SYNOPSIS
  PowerShell terminal download script (Windows-native, no external deps).

.DESCRIPTION
  Five strategies:
    full            maximum speed (no rate limit)
    fixed SPEED     fixed speed, e.g. 500KB, 2MB, 1024
    jitter BASE     quasi-random fluctuating rate around BASE (factor-based)
    custom SPEED    alias for fixed
    range MIN MAX   absolute-rate random in [MIN, MAX], re-sampled every few
                    seconds WITHIN the same download session (mid-download变速)

  Stop conditions (priority: Time > Bytes > Loop):
    -Loop N        run N rounds; -Loop 0 = infinite
    -Time S        stop after S seconds total
    -Bytes B       stop after B total bytes (e.g. 1GB, 500MB)
    none + -Loop 0 = run forever until Ctrl+C

  Pure PowerShell + .NET BCL (HttpClient). Writes to MemoryStream by default
  (no disk IO). Use -SaveDir to persist.

  Works with PowerShell 5.1 (Desktop) and PowerShell 7+ on Windows.

.EXAMPLE
  .\scripts\download_traffic.ps1 -Url https://example.com -Mode full -Loop 5
  .\scripts\download_traffic.ps1 https://example.com fixed -Speed 2MB -File 25MB -Loop 10
  .\scripts\download_traffic.ps1 https://example.com jitter -Base 1MB -Loop 3
  .\scripts\download_traffic.ps1 https://example.com range -MinRate 500KB -MaxRate 2MB -Loop 5
  .\scripts\download_traffic.ps1 https://example.com range -MinRate 500KB -MaxRate 2MB -Bytes 1GB
  .\scripts\download_traffic.ps1 https://example.com full -Time 600
  .\scripts\download_traffic.ps1 https://example.com range -MinRate 1MB -MaxRate 5MB -Loop 0
#>

param(
    [Parameter(Mandatory=$true, Position=0)]
    [string]$Url,

    [Parameter(Mandatory=$true, Position=1)]
    [ValidateSet('full','fixed','jitter','custom','range')]
    [string]$Mode,

    [Parameter(Position=2)]
    [string]$Speed = '',

    [string]$Base = '',

    # range mode
    [string]$MinRate = '',
    [string]$MaxRate = '',

    [ValidateSet('all','1KB','10KB','100KB','512KB','1MB','5MB','10MB','15MB','20MB','25MB')]
    [string]$File = 'all',

    [int]$Loop = 1,
    [double]$Time = 0,
    [string]$Bytes = '',
    [int]$Timeout = 300,
    [string]$SaveDir = '',
    [double]$JMin = 0.35,
    [double]$JMax = 2.0,
    [double]$JsMin = 2.5,
    [double]$JsMax = 8.0,
    [Nullable[int]]$Seed = $null
)

$ErrorActionPreference = 'Stop'

# PS 5.1 (Desktop) needs explicit assembly load for HttpClient; PS 7+ (Core) has it by default
if ($PSVersionTable.PSEdition -eq 'Desktop') {
    Add-Type -AssemblyName System.Net.Http
}

# ---------- utils ----------
$AvailableFiles = ,'1KB','10KB','100KB','512KB','1MB','5MB','10MB','15MB','20MB','25MB'

function Parse-Rate([string]$s) {
    if ([string]::IsNullOrWhiteSpace($s)) { throw 'rate string is empty' }
    $s = $s.Trim().ToUpperInvariant()
    $table = New-Object System.Collections.Hashtable
    $table.Add('KB', [long]1024)
    $table.Add('K',  [long]1024)
    $table.Add('MB', [long]1048576)
    $table.Add('M',  [long]1048576)
    $table.Add('GB', [long]1073741824)
    $table.Add('G',  [long]1073741824)
    $table.Add('B',  [long]1)
    $table.Add('',   [long]1)
    $keys = $table.Keys | Sort-Object Length -Descending
    $numStr = $null
    $m = [long]1
    foreach ($unit in $keys) {
        if ($s.EndsWith($unit)) {
            $numStr = $s.Substring(0, $s.Length - $unit.Length)
            $m = $table[$unit]
            break
        }
    }
    if ([string]::IsNullOrEmpty($numStr)) { $numStr = $s; $m = 1 }
    return [long]([double]$numStr * $m)
}

function HumanBytes([long]$n) {
    $units = ,'B' + 'KB' + 'MB' + 'GB' + 'TB'
    $i = 0
    $v = [double]$n
    while ($v -ge 1024 -and $i -lt $units.Length-1) { $v /= 1024; $i++ }
    if ($i -eq 0) { return ('{0} B' -f $v) }
    return ('{0:F2} {1}' -f $v, $units[$i])
}

function HumanRate([double]$bps) { return (HumanBytes ([long]$bps)) + '/s' }

function HumanElapsed([double]$s) {
    $h = [int]([Math]::Floor($s / 3600))
    $m = [int]([Math]::Floor(($s % 3600) / 60))
    $sec = [int]([Math]::Floor($s % 60))
    return ('{0:D2}:{1:D2}:{2:D2}' -f $h, $m, $sec)
}

function BuildUrl([string]$base, [string]$name) {
    # CLI 使用友好名 (如 25MB), 实际文件带 .bin 扩展名以命中 CDN 缓存
    return ($base.TrimEnd('/') + '/files/' + $name + '.bin')
}

# ---------- jitter generator (factor-based) ----------
function New-JitterGenerator {
    param(
        [double]$BaseBps,
        [double]$Min,
        [double]$Max,
        [double]$SegMin,
        [double]$SegMax,
        [Nullable[int]]$Seed
    )
    if ($Seed -ne $null) { $rng = New-Object Random $Seed }
    else { $rng = New-Object Random ([Guid]::NewGuid().GetHashCode()) }

    [double]$script:J_SegStart = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() / 1000.0
    $dur = $rng.NextDouble() * ($SegMax - $SegMin) + $SegMin
    [double]$script:J_SegEnd = $script:J_SegStart + $dur
    [double]$script:J_CurF  = $rng.NextDouble() * ($Max - $Min) + $Min
    [double]$script:J_NextF = $rng.NextDouble() * ($Max - $Min) + $Min

    $Get = {
        $now2 = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() / 1000.0
        if ($now2 -ge $script:J_SegEnd) {
            $script:J_CurF = $script:J_NextF
            $script:J_NextF = $rng.NextDouble() * ($Max - $Min) + $Min
            $script:J_SegStart = $now2
            $dur2 = $rng.NextDouble() * ($SegMax - $SegMin) + $SegMin
            $script:J_SegEnd = $now2 + $dur2
        }
        $den = $script:J_SegEnd - $script:J_SegStart
        $t = if ($den -gt 0) { ($now2 - $script:J_SegStart) / $den } else { 1.0 }
        if ($t -lt 0) { $t = 0 } elseif ($t -gt 1) { $t = 1 }
        $t = $t * $t * (3 - 2 * $t)
        $f = $script:J_CurF + ($script:J_NextF - $script:J_CurF) * $t
        if ($rng.NextDouble() -lt 0.03) { $f *= ($rng.NextDouble() * 1.3 + 0.2) }
        return [Math]::Max(1.0, $BaseBps * $f)
    }.GetNewClosure()

    return $Get
}

# ---------- range generator (absolute-rate, mid-download变速) ----------
function New-RangeGenerator {
    param(
        [double]$MinBps,
        [double]$MaxBps,
        [double]$SegMin,
        [double]$SegMax,
        [Nullable[int]]$Seed
    )
    if ($MinBps -gt $MaxBps) {
        $tmp = $MinBps; $MinBps = $MaxBps; $MaxBps = $tmp
    }
    if ($Seed -ne $null) { $rng = New-Object Random $Seed }
    else { $rng = New-Object Random ([Guid]::NewGuid().GetHashCode()) }

    [double]$script:R_SegStart = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() / 1000.0
    $dur = $rng.NextDouble() * ($SegMax - $SegMin) + $SegMin
    [double]$script:R_SegEnd = $script:R_SegStart + $dur
    [double]$script:R_Cur  = $rng.NextDouble() * ($MaxBps - $MinBps) + $MinBps
    [double]$script:R_Next = $rng.NextDouble() * ($MaxBps - $MinBps) + $MinBps

    $Get = {
        $now2 = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() / 1000.0
        if ($now2 -ge $script:R_SegEnd) {
            $script:R_Cur = $script:R_Next
            $script:R_Next = $rng.NextDouble() * ($MaxBps - $MinBps) + $MinBps
            $script:R_SegStart = $now2
            $dur2 = $rng.NextDouble() * ($SegMax - $SegMin) + $SegMin
            $script:R_SegEnd = $now2 + $dur2
        }
        $den = $script:R_SegEnd - $script:R_SegStart
        $t = if ($den -gt 0) { ($now2 - $script:R_SegStart) / $den } else { 1.0 }
        if ($t -lt 0) { $t = 0 } elseif ($t -gt 1) { $t = 1 }
        # ease-in-out
        $t = $t * $t * (3 - 2 * $t)
        $v = $script:R_Cur + ($script:R_Next - $script:R_Cur) * $t
        # occasional micro-spike (3%)
        if ($rng.NextDouble() -lt 0.03) {
            $v *= ($rng.NextDouble() * 1.0 + 0.5)
            if ($v -lt $MinBps) { $v = $MinBps }
            if ($v -gt $MaxBps) { $v = $MaxBps }
        }
        return [Math]::Max(1.0, $v)
    }.GetNewClosure()

    return $Get
}

# ---------- single-file download ----------
function DownloadOnce {
    param(
        [string]$Url,
        [Nullable[long]]$FixedBps,
        [scriptblock]$JitGet,
        [int]$TimeoutSec = 300,
        [string]$SavePath
    )
    $start = [DateTime]::UtcNow
    $client = $null
    $resp = $null
    $stream = $null
    $out = $null
    try {
        $client = New-Object System.Net.Http.HttpClient
        $client.Timeout = [TimeSpan]::FromSeconds([Math]::Max(1, $TimeoutSec))
        $resp = $client.GetAsync($Url, [System.Net.Http.HttpCompletionOption]::ResponseHeadersRead).GetAwaiter().GetResult()
        $resp.EnsureSuccessStatusCode() | Out-Null
        $stream = $resp.Content.ReadAsStreamAsync().GetAwaiter().GetResult()
        if ([string]::IsNullOrEmpty($SavePath)) {
            $out = New-Object System.IO.MemoryStream
        } else {
            $dir = Split-Path $SavePath -Parent
            if ($dir) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
            $out = [System.IO.File]::Create($SavePath)
        }
        $buf = New-Object byte[] (65536)
        [long]$total = 0
        $lastReport = [DateTime]::UtcNow
        $winStart = $lastReport
        [long]$winBytes = 0
        while ($true) {
            $n = $stream.Read($buf, 0, $buf.Length)
            if ($n -le 0) { break }
            $out.Write($buf, 0, $n)
            $total += $n
            $winBytes += $n

            # rate-limiting: queried every read -> mid-download变速
            if ($FixedBps -ne $null -or $JitGet -ne $null) {
                if ($FixedBps -ne $null -and $FixedBps -gt 0) { $target = [double]$FixedBps.Value }
                elseif ($JitGet -ne $null) { $target = [double](& $JitGet) }
                else { $target = 0.0 }

                if ($target -gt 0) {
                    $ideal = [double]$total / $target
                    $real = ([DateTime]::UtcNow - $start).TotalSeconds
                    $need = $ideal - $real
                    if ($need -gt 0) {
                        $ms = [int][Math]::Min($need * 1000, 100)
                        if ($ms -gt 0) { Start-Sleep -Milliseconds $ms }
                    }
                }
            }

            # progress every ~1s
            $now = [DateTime]::UtcNow
            if (($now - $lastReport).TotalSeconds -ge 1.0) {
                $el = ($now - $start).TotalSeconds
                $winEl = ($now - $winStart).TotalSeconds
                $inst = if ($winEl -gt 0) { ($winBytes / $winEl) } else { 0 }
                $line = '[live] inst {0,12} | got {1,10} | {2,6:F1}s' -f (HumanRate $inst), (HumanBytes $total), $el
                Write-Host -NoNewLine ("`r" + (' ' * 110) + "`r" + $line)
                $lastReport = $now
                $winStart = $now
                $winBytes = 0
            }
        }
        $elapsed = ([DateTime]::UtcNow - $start).TotalSeconds
        Write-Host -NoNewLine ("`r" + (' ' * 110) + "`r")
        return @{ Success=$true; Bytes=$total; Elapsed=$elapsed }
    } catch {
        Write-Host ''
        Write-Warning ('[error] failed ' + $Url + ' : ' + $_.Exception.Message)
        $elapsed = ([DateTime]::UtcNow - $start).TotalSeconds
        return @{ Success=$false; Bytes=0; Elapsed=$elapsed }
    } finally {
        if ($out -ne $null) { $out.Dispose() }
        if ($stream -ne $null) { $stream.Dispose() }
        if ($resp -ne $null) { $resp.Dispose() }
        if ($client -ne $null) { $client.Dispose() }
    }
}

# ---------- main ----------
if ($File -eq 'all') { $FileList = $AvailableFiles } else { $FileList = @($File) }

$ModeLabel = switch ($Mode) {
    'full'   { 'max speed (no limit)' }
    'fixed'  { if (-not $Speed) { throw 'fixed needs -Speed (e.g. 2MB)' } $b=Parse-Rate $Speed; ('fixed at ' + (HumanRate $b)) }
    'custom' { if (-not $Speed) { throw 'custom needs -Speed (e.g. 500KB)' } $b=Parse-Rate $Speed; ('custom ' + (HumanRate $b)) }
    'jitter' { if (-not $Base)  { throw 'jitter needs -Base (e.g. 1MB)' }  $b=Parse-Rate $Base;  ('jitter base=' + (HumanRate $b) + ' x[' + $JMin + ',' + $JMax + '] switch every ' + $JsMin + '-' + $JsMax + 's') }
    'range'  {
        if (-not $MinRate -or -not $MaxRate) { throw 'range needs -MinRate and -MaxRate (e.g. 500KB 2MB)' }
        $mn = Parse-Rate $MinRate; $mx = Parse-Rate $MaxRate
        ('range [' + (HumanRate $mn) + ', ' + (HumanRate $mx) + '] mid-download switch every ' + $JsMin + '-' + $JsMax + 's')
    }
}

$fixedBps = if ($Mode -in @('fixed','custom')) { [Nullable[long]](Parse-Rate $Speed) } else { $null }
$jitterGet = if ($Mode -eq 'jitter') {
    New-JitterGenerator -BaseBps ([double](Parse-Rate $Base)) -Min $JMin -Max $JMax -SegMin $JsMin -SegMax $JsMax -Seed $Seed
} else { $null }
$rangeGet = if ($Mode -eq 'range') {
    $mnBps = [double](Parse-Rate $MinRate)
    $mxBps = [double](Parse-Rate $MaxRate)
    New-RangeGenerator -MinBps $mnBps -MaxBps $mxBps -SegMin $JsMin -SegMax $JsMax -Seed $Seed
} else { $null }
# unify: pick whichever generator is active
$activeGet = if ($jitterGet) { $jitterGet } elseif ($rangeGet) { $rangeGet } else { $null }

# stop conditions
$totalBytesLimit = if ($Bytes) { [long](Parse-Rate $Bytes) } else { [long]0 }
$totalTimeLimit = if ($Time -gt 0) { [double]$Time } else { [double]0.0 }
$infiniteLoop = ($Loop -eq 0) -or ($totalBytesLimit -gt 0) -or ($totalTimeLimit -gt 0)
$loopMax = if ($infiniteLoop) { 0 } else { [Math]::Max(1, $Loop) }

$stopParts = @()
if ($totalTimeLimit -gt 0) { $stopParts += ('time<=' + (HumanElapsed $totalTimeLimit)) }
if ($totalBytesLimit -gt 0) { $stopParts += ('bytes<=' + (HumanBytes $totalBytesLimit)) }
if ($stopParts.Count -eq 0) {
    if ($infiniteLoop) { $stopParts += 'infinite (Ctrl+C to stop)' }
    else { $stopParts += ('rounds=' + $loopMax) }
}
$stopLabel = $stopParts -join ' + '

Write-Host ('site:     {0}' -f $Url)
Write-Host ('mode:     {0}' -f $ModeLabel)
Write-Host ('files:    {0}' -f ($FileList -join ','))
Write-Host ('stop:     {0}' -f $stopLabel)
Write-Host ('save:     {0}' -f $(if ($SaveDir) {'yes -> ' + $SaveDir} else {'no (memory stream, no disk IO)'}))
Write-Host ('timeout:  {0}s' -f $Timeout)
Write-Host ('=' * 70)

$grandStart = Get-Date
[long]$grandBytes = 0
[int]$ok = 0
[int]$fail = 0
[int]$loopIdx = 0
$shouldStop = $false

while (-not $shouldStop) {
    $loopIdx++
    $loopLabel = if ($loopMax -gt 0) { ('{0}/{1}' -f $loopIdx, $loopMax) } else { ('{0}/inf' -f $loopIdx) }

    foreach ($name in $FileList) {
        $u = BuildUrl $Url $name
        $sp = if ($SaveDir) { (Join-Path $SaveDir ('loop' + $loopIdx + '\' + $name)) } else { '' }
        Write-Host ''
        Write-Host ('>>> round {0}  download {1}  {2}' -f $loopLabel, $name, $u)

        $r = DownloadOnce -Url $u -FixedBps $fixedBps -JitGet $activeGet -TimeoutSec $Timeout -SavePath $sp
        if ($r.Success) {
            $ok++
            $grandBytes += $r.Bytes
            $avg = if ($r.Elapsed -gt 0) { $r.Bytes / $r.Elapsed } else { 0 }
            Write-Host ('    OK  {0}  {1} took {2:F2}s  avg {3}' -f $name, (HumanBytes $r.Bytes), $r.Elapsed, (HumanRate $avg))
        } else {
            $fail++
            Write-Host ('    FAIL {0}' -f $name)
            # back-off on failure to avoid insane retry loop
            Start-Sleep -Seconds 1
        }

        # stop condition checks (after each file)
        if ($totalTimeLimit -gt 0 -and ((Get-Date) - $grandStart).TotalSeconds -ge $totalTimeLimit) {
            Write-Host ''
            Write-Host ('[reached time limit ' + (HumanElapsed $totalTimeLimit) + ']')
            $shouldStop = $true; break
        }
        if ($totalBytesLimit -gt 0 -and $grandBytes -ge $totalBytesLimit) {
            Write-Host ''
            Write-Host ('[reached bytes limit ' + (HumanBytes $totalBytesLimit) + ']')
            $shouldStop = $true; break
        }
    }

    if (-not $shouldStop -and $loopMax -gt 0 -and $loopIdx -ge $loopMax) {
        $shouldStop = $true
    }

    # per-round running stats
    if (-not $shouldStop) {
        $wall = ((Get-Date) - $grandStart).TotalSeconds
        Write-Host ('--- cum: {0} | elapsed {1} | ok {2} fail {3} ---' -f (HumanBytes $grandBytes), (HumanElapsed $wall), $ok, $fail)
    }
}

$wallAll = ((Get-Date) - $grandStart).TotalSeconds
$avgAll = if ($wallAll -gt 0) { $grandBytes / $wallAll } else { 0 }

Write-Host ''
Write-Host ('=' * 70)
Write-Host 'summary:'
Write-Host ('  ok/fail:       {0}/{1}' -f $ok, $fail)
Write-Host ('  total bytes:   {0}  ({1:F2} MB, {2:F4} GB)' -f (HumanBytes $grandBytes), ($grandBytes/1048576.0), ($grandBytes/1073741824.0))
Write-Host ('  wall time:     {0} ({1:F2}s)' -f (HumanElapsed $wallAll), $wallAll)
Write-Host ('  avg rate:      {0}' -f (HumanRate $avgAll))
Write-Host 'done.'
