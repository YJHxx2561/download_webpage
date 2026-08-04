<#
.SYNOPSIS
  PowerShell terminal download script (Windows-native, no external deps).

.DESCRIPTION
  Four strategies:
    full            maximum speed (no rate limit)
    fixed SPEED     fixed speed, e.g. 500KB, 2MB, 1024
    jitter BASE     quasi-random fluctuating rate around BASE
    custom SPEED    alias for fixed

  Pure PowerShell + .NET BCL (HttpClient). Writes to a MemoryStream by
  default (no disk IO). Use -SaveDir to persist downloads.

  Works with PowerShell 5.1 (Desktop) and PowerShell 7+ on Windows.

.EXAMPLE
  .\scripts\download_traffic.ps1 -Url https://example.com -Mode full -Loop 5
  .\scripts\download_traffic.ps1 https://example.com fixed -Speed 2MB -File 25MB -Loop 10
  .\scripts\download_traffic.ps1 https://example.com jitter -Base 1MB -Loop 3
  .\scripts\download_traffic.ps1 https://example.com custom -Speed 500KB -File all
#>

param(
    [Parameter(Mandatory=$true, Position=0)]
    [string]$Url,

    [Parameter(Mandatory=$true, Position=1)]
    [ValidateSet('full','fixed','jitter','custom')]
    [string]$Mode,

    [Parameter(Position=2)]
    [string]$Speed = '',

    [string]$Base = '',

    [ValidateSet('all','1KB','10KB','100KB','512KB','1MB','5MB','10MB','15MB','20MB','25MB')]
    [string]$File = 'all',

    [int]$Loop = 1,
    [int]$Timeout = 300,
    [string]$SaveDir = '',
    [double]$JMin = 0.35,
    [double]$JMax = 2.0,
    [double]$JsMin = 2.5,
    [double]$JsMax = 8.0,
    [Nullable[int]]$Seed = $null
)

$ErrorActionPreference = 'Stop'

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

function BuildUrl([string]$base, [string]$name) {
    return ($base.TrimEnd('/') + '/files/' + $name)
}

# ---------- jitter generator ----------
# Returns a ScriptBlock closure. Call with `& $jitterGet`.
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

# ---------- single-file download ----------
function DownloadOnce {
    param(
        [string]$Url,
        [Nullable[long]]$FixedBps,
        [scriptblock]$JitGet,   # $null = full ; otherwise call with &
        [Nullable[int]]$TimeoutSec,
        [string]$SavePath
    )
    $start = [DateTime]::UtcNow
    $client = New-Object System.Net.Http.HttpClient
    try {
        $client.Timeout = [TimeSpan]::FromSeconds($TimeoutSec.Value)
        $resp = $client.GetAsync($Url, [System.Net.Http.HttpCompletionOption]::ResponseHeadersRead).GetAwaiter().GetResult()
        $resp.EnsureSuccessStatusCode() | Out-Null
        $stream = $resp.Content.ReadAsStreamAsync().GetAwaiter().GetResult()
        try {
            if ([string]::IsNullOrEmpty($SavePath)) {
                $out = New-Object System.IO.MemoryStream
            } else {
                $dir = Split-Path $SavePath -Parent
                if ($dir) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
                $out = [System.IO.File]::Create($SavePath)
            }
            try {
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

                    # rate-limiting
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
            } finally {
                $out.Dispose()
            }
        } finally {
            $stream.Dispose()
            $resp.Dispose()
        }
    } catch {
        Write-Host ''
        Write-Warning ('[error] failed ' + $Url + ' : ' + $_.Exception.Message)
        $elapsed = ([DateTime]::UtcNow - $start).TotalSeconds
        return @{ Success=$false; Bytes=0; Elapsed=$elapsed }
    } finally {
        $client.Dispose()
    }
}

# ---------- main ----------
if ($File -eq 'all') { $FileList = $AvailableFiles } else { $FileList = @($File) }

$ModeLabel = switch ($Mode) {
    'full'   { 'max speed (no limit)' }
    'fixed'  { if (-not $Speed) { throw 'fixed needs -Speed (e.g. 2MB)' } $b=Parse-Rate $Speed; ('fixed at ' + (HumanRate $b)) }
    'custom' { if (-not $Speed) { throw 'custom needs -Speed (e.g. 500KB)' } $b=Parse-Rate $Speed; ('custom ' + (HumanRate $b)) }
    'jitter' { if (-not $Base)  { throw 'jitter needs -Base (e.g. 1MB)' }  $b=Parse-Rate $Base;  ('jitter base=' + (HumanRate $b) + ' x[' + $JMin + ',' + $JMax + '] every ' + $JsMin + '-' + $JsMax + 's') }
}

$fixedBps = if ($Mode -in @('fixed','custom')) { [Nullable[long]](Parse-Rate $Speed) } else { $null }
$jitterGet = if ($Mode -eq 'jitter') {
    New-JitterGenerator -BaseBps ([double](Parse-Rate $Base)) -Min $JMin -Max $JMax -SegMin $JsMin -SegMax $JsMax -Seed $Seed
} else { $null }

Write-Host ('site:     {0}' -f $Url)
Write-Host ('mode:     {0}' -f $ModeLabel)
Write-Host ('files:    {0}' -f ($FileList -join ','))
Write-Host ('loops:    {0}' -f $Loop)
Write-Host ('save:     {0}' -f $(if ($SaveDir) {'yes -> ' + $SaveDir} else {'no (memory stream, no disk IO)'}))
Write-Host ('timeout:  {0}s' -f $Timeout)
Write-Host ('=' * 70)

$grandStart = Get-Date
[long]$grandBytes = 0
[int]$ok = 0
[int]$fail = 0

for ($n = 1; $n -le $Loop; $n++) {
    foreach ($name in $FileList) {
        $u = BuildUrl $Url $name
        $sp = if ($SaveDir) { (Join-Path $SaveDir ('loop' + $n + '\' + $name)) } else { '' }
        Write-Host ''
        Write-Host ('>>> round {0}/{1}  download {2}  {3}' -f $n, $Loop, $name, $u)

        $r = DownloadOnce -Url $u -FixedBps $fixedBps -JitGet $jitterGet -TimeoutSec $Timeout -SavePath $sp
        if ($r.Success) {
            $ok++
            $grandBytes += $r.Bytes
            $avg = if ($r.Elapsed -gt 0) { $r.Bytes / $r.Elapsed } else { 0 }
            Write-Host ('    OK  {0}  {1} took {2:F2}s  avg {3}' -f $name, (HumanBytes $r.Bytes), $r.Elapsed, (HumanRate $avg))
        } else {
            $fail++
            Write-Host ('    FAIL {0}' -f $name)
        }
    }
}

$wall = ((Get-Date) - $grandStart).TotalSeconds
$avgAll = if ($wall -gt 0) { $grandBytes / $wall } else { 0 }

Write-Host ''
Write-Host ('=' * 70)
Write-Host 'summary:'
Write-Host ('  ok/fail:       {0}/{1}' -f $ok, $fail)
Write-Host ('  total bytes:   {0}  ({1:F2} MB, {2:F4} GB)' -f (HumanBytes $grandBytes), ($grandBytes/1048576.0), ($grandBytes/1073741824.0))
Write-Host ('  wall time:     {0:F2}s' -f $wall)
Write-Host ('  avg rate:      {0}' -f (HumanRate $avgAll))
Write-Host 'done.'
