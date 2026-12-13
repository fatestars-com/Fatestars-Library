<#
  Trial build for Fatestars-Library entries on a clean Windows runner (windows-latest).
  Replays each entry's recipe the same way the desktop build engine does (simplified):
    release-asset : download the matching release asset, verify the GitHub SHA-256 digest, extract,
                    check the static entry / executable exists, run CLI tools with --help/--version
    source        : git clone --depth 1, run install + build commands, then check the output entry
                    (static) / wait for the HTTP ready path (service) / run the CLI (cli)
  Installers (.msi / *setup*.exe) are only downloaded and hash-checked, never executed.

  Usage: pwsh scripts/trial-build.ps1 -Entries registry/games/foo__bar.json[,...] [-Out trial-results.json]
#>
param(
  [Parameter(Mandatory = $true)][string[]]$Entries,
  [string]$Out = "trial-results.json",
  [int]$StepTimeoutMinutes = 20
)

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
$Root = Split-Path -Parent $PSScriptRoot
$Work = Join-Path ([IO.Path]::GetTempPath()) ("fatestars-trial-" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Force -Path $Work | Out-Null

$headers = @{ "Accept" = "application/vnd.github+json"; "User-Agent" = "fatestars-library" }
if ($env:GITHUB_TOKEN) { $headers["Authorization"] = "Bearer $($env:GITHUB_TOKEN)" }
$env:GITHUB_TOKEN = $null

function Expand-Placeholders([string]$s, [hashtable]$vars) {
  foreach ($k in $vars.Keys) { $s = $s.Replace('${' + $k + '}', [string]$vars[$k]) }
  return $s
}

function Get-FreePort {
  $l = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, 0)
  $l.Start(); $p = $l.LocalEndpoint.Port; $l.Stop(); return $p
}

function Invoke-Step([string]$command, [string]$dir, [hashtable]$env) {
  Write-Host "  > $command"
  $psi = [System.Diagnostics.ProcessStartInfo]::new("cmd.exe", "/d /s /c `"chcp 65001>nul & $command`"")
  $psi.WorkingDirectory = $dir
  $psi.UseShellExecute = $false
  foreach ($k in $env.Keys) { $psi.Environment[$k] = [string]$env[$k] }
  $p = [System.Diagnostics.Process]::Start($psi)
  if (-not $p.WaitForExit($StepTimeoutMinutes * 60 * 1000)) {
    & taskkill /T /F /PID $p.Id | Out-Null
    throw "命令超时（$StepTimeoutMinutes 分钟）：$command"
  }
  if ($p.ExitCode -ne 0) { throw "命令失败（退出码 $($p.ExitCode)）：$command" }
}

function Test-Cli([string]$command, [string]$dir) {
  foreach ($flag in @("--version", "--help", "-h")) {
    $psi = [System.Diagnostics.ProcessStartInfo]::new("cmd.exe", "/d /s /c `"$command $flag`"")
    $psi.WorkingDirectory = $dir
    $psi.UseShellExecute = $false
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
    $p = [System.Diagnostics.Process]::Start($psi)
    $stdout = $p.StandardOutput.ReadToEndAsync()
    $stderr = $p.StandardError.ReadToEndAsync()
    if (-not $p.WaitForExit(30000)) { $p.Kill($true); throw "CLI 超时（$flag）" }
    # 0xC0000135 (missing DLL) / 9009 (command not found) are hard failures
    if ($p.ExitCode -eq -1073741515 -or $p.ExitCode -eq 9009) { throw "CLI 无法启动（退出码 $($p.ExitCode)）" }
    if ($p.ExitCode -eq 0) { return ($stdout.Result -split "`n" | Select-Object -First 1).Trim() }
  }
  throw "CLI 未通过 --version 或 --help 检查"
}

function Find-Entry([string]$base, [string]$dir, [string]$entry) {
  $declared = Join-Path (Join-Path $base $dir) $entry
  if (Test-Path $declared) { return $declared }
  $hit = Get-ChildItem -Path $base -Recurse -File -Filter $entry -ErrorAction SilentlyContinue |
    Sort-Object { $_.FullName.Split('\').Count } | Select-Object -First 1
  if ($hit) { return $hit.FullName }
  return $null
}

$results = @()
foreach ($rel in ($Entries -split ",") | Where-Object { $_ -and $_.Trim() }) {
  $rel = $rel.Trim().Replace("\", "/")
  if ($rel -notmatch '^registry/[a-z-]+/[A-Za-z0-9_.-]+__[A-Za-z0-9_.-]+\.json$') { throw "Invalid registry path" }
  $file = Join-Path $Root $rel
  if (-not (Test-Path $file)) { continue }
  $entry = Get-Content $file -Raw -Encoding UTF8 | ConvertFrom-Json
  $id = $entry.id
  $recipe = $entry.recipe
  Write-Host "=== $id ===" -ForegroundColor Cyan
  if (-not $recipe) {
    $results += [pscustomobject]@{ id = $id; ok = $false; skipped = $true; message = "没有 recipe，跳过试构建" }
    continue
  }
  $owner, $name = $id -split "__", 2
  $dir = Join-Path $Work $id
  if ($id -notmatch '^[A-Za-z0-9_.-]+__[A-Za-z0-9_.-]+$' -or [IO.Path]::GetDirectoryName([IO.Path]::GetFullPath($dir)) -ne $Work) { throw "Invalid trial path" }
  New-Item -ItemType Directory -Force -Path $dir | Out-Null
  $kind = if ($recipe.kind) { $recipe.kind } else { "static" }
  $srcType = if ($recipe.source -and $recipe.source.type) { $recipe.source.type } else { "source" }
  $version = ""
  try {
    if ($srcType -eq "release-asset") {
      $release = Invoke-RestMethod -Headers $headers -Uri "https://api.github.com/repos/$owner/$name/releases/latest"
      $version = $release.tag_name
      $pattern = if ($recipe.source.assetPattern) { $recipe.source.assetPattern } else { "*win*" }
      $asset = $release.assets | Where-Object { $_.name -like $pattern -and $_.name -notmatch "arm64|aarch64|\.sha256$|\.sig$|\.asc$|\.blockmap$" } | Select-Object -First 1
      if (-not $asset) { throw "最新发布 $version 中没有匹配 $pattern 的资产" }
      $dl = Join-Path $dir $asset.name
      Write-Host "  download $($asset.name)"
      Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $dl -Headers @{ "User-Agent" = "fatestars-library" }
      if ($asset.digest -and $asset.digest.StartsWith("sha256:")) {
        $hash = (Get-FileHash -Algorithm SHA256 $dl).Hash.ToLower()
        if ($hash -ne $asset.digest.Substring(7).ToLower()) { throw "SHA-256 校验失败" }
        Write-Host "  sha256 ok"
      }
      $lower = $asset.name.ToLower()
      $isInstaller = $lower.EndsWith(".msi") -or $lower -match "setup|installer" -or ($recipe.native -and $recipe.native.installer)
      $app = Join-Path $dir "app"
      New-Item -ItemType Directory -Force -Path $app | Out-Null
      if ($lower.EndsWith(".zip")) { Expand-Archive -Path $dl -DestinationPath $app -Force }
      elseif ($lower.EndsWith(".tar.gz") -or $lower.EndsWith(".tgz")) { tar -xzf $dl -C $app }
      else { Copy-Item $dl $app }
      if ($kind -eq "static") {
        $entryName = if ($recipe.output -and $recipe.output.entry) { $recipe.output.entry } else { "index.html" }
        $outDir = if ($recipe.output -and $recipe.output.dir) { $recipe.output.dir } else { "." }
        if (-not (Find-Entry $app $outDir $entryName)) { throw "发布包中没有找到 $entryName" }
        $msg = "静态站点入口存在"
      } elseif ($isInstaller) {
        if ((Get-AuthenticodeSignature -LiteralPath $dl).Status -ne "Valid") { throw "安装程序没有有效签名" }
        $msg = "安装包已下载并校验（不在 CI 中执行安装）"
      } else {
        $expected = if ($recipe.native.exe) { [IO.Path]::GetFileName($recipe.native.exe) } else { $null }
        $exe = Get-ChildItem -Path $app -Recurse -File -Filter *.exe |
          Where-Object { $_.Name -notmatch "unins|crash|update" -and (!$expected -or $_.Name -eq $expected) } |
          Sort-Object @{ Expression = { $_.BaseName -eq $name }; Descending = $true }, @{ Expression = "Length"; Descending = $true } | Select-Object -First 1
        if (-not $exe) { throw "发布包中没有可执行文件" }
        $signature = Get-AuthenticodeSignature -LiteralPath $exe.FullName
        if ($signature.Status -ne "Valid" -and ($signature.Status -ne "NotSigned" -or !$asset.digest)) { throw "未能确认程序完整性" }
        if ($kind -eq "cli") { $msg = "CLI: " + (Test-Cli "`"$($exe.FullName)`"" $app) }
        else { $msg = "可执行文件 $($exe.Name) 存在（$([math]::Round($exe.Length / 1MB, 1)) MB）" }
      }
    } else {
      $ref = if ($recipe.source -and $recipe.source.ref) { @("--branch", $recipe.source.ref) } else { @() }
      $app = Join-Path $dir "src"
      git clone --depth 1 @ref "https://github.com/$owner/$name.git" $app
      if ($LASTEXITCODE -eq 0) {
        $version = (git -C $app rev-parse --short HEAD).Trim()
      } else {
        Write-Host "  git clone failed, falling back to zipball"
        $refPart = if ($recipe.source -and $recipe.source.ref) { "/$($recipe.source.ref)" } else { "" }
        $zip = Join-Path $dir "src.zip"
        Invoke-WebRequest -Headers $headers -Uri "https://api.github.com/repos/$owner/$name/zipball$refPart" -OutFile $zip
        $tmp = Join-Path $dir "unz"
        Expand-Archive -Path $zip -DestinationPath $tmp -Force
        $top = Get-ChildItem $tmp -Directory | Select-Object -First 1
        Move-Item $top.FullName $app
        $version = ($top.Name -split "-")[-1]
      }
      $port = Get-FreePort
      $data = Join-Path $dir "data"
      New-Item -ItemType Directory -Force -Path $data | Out-Null
      $vars = @{ PORT = $port; APP_DIR = $app; DATA_DIR = $data }
      $envs = @{ CI = "1"; PORT = "$port" }
      foreach ($c in @($recipe.install) + @($recipe.build)) { if ($c) { Invoke-Step (Expand-Placeholders $c $vars) $app $envs } }
      switch ($kind) {
        "static" {
          $entryName = if ($recipe.output.entry) { $recipe.output.entry } else { "index.html" }
          $outDir = if ($recipe.output.dir) { $recipe.output.dir } else { "." }
          if (-not (Test-Path (Join-Path (Join-Path $app $outDir) $entryName))) { throw "构建产物中没有 $outDir/$entryName" }
          $msg = "静态产物 $outDir/$entryName 存在"
        }
        "service" {
          foreach ($p in $recipe.run.env.PSObject.Properties) { $envs[$p.Name] = Expand-Placeholders $p.Value $vars }
          $cmd = Expand-Placeholders $recipe.run.command $vars
          $psi = [System.Diagnostics.ProcessStartInfo]::new("cmd.exe", "/d /s /c `"$cmd`"")
          $psi.WorkingDirectory = $app; $psi.UseShellExecute = $false
          foreach ($k in $envs.Keys) { $psi.Environment[$k] = [string]$envs[$k] }
          $proc = [System.Diagnostics.Process]::Start($psi)
          $ready = if ($recipe.run.readyPath) { $recipe.run.readyPath } else { "/" }
          $okHttp = $false
          for ($i = 0; $i -lt 90 -and -not $okHttp; $i++) {
            Start-Sleep -Seconds 2
            try { $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 3 "http://127.0.0.1:$port$ready"; $okHttp = $r.StatusCode -lt 400 } catch {}
            if ($proc.HasExited) { break }
          }
          & taskkill /T /F /PID $proc.Id 2>$null | Out-Null
          if (-not $okHttp) { throw "服务在 180 秒内没有在 $ready 上响应" }
          $msg = "服务在端口 $port 正常响应 $ready"
        }
        "cli" { $msg = "CLI: " + (Test-Cli (Expand-Placeholders $recipe.cli.command $vars) $app) }
        default { $msg = "已完成构建" }
      }
    }
    Write-Host "  OK: $msg" -ForegroundColor Green
    $results += [pscustomobject]@{ id = $id; ok = $true; version = $version; message = $msg }
  } catch {
    Write-Host "  FAILED: $($_.Exception.Message)" -ForegroundColor Red
    $results += [pscustomobject]@{ id = $id; ok = $false; version = $version; message = $_.Exception.Message }
  } finally {
    Remove-Item -LiteralPath $dir -Recurse -Force -ErrorAction SilentlyContinue
  }
}

$results | ConvertTo-Json -Depth 4 -AsArray | Set-Content -Path $Out -Encoding UTF8
if ($env:GITHUB_STEP_SUMMARY) {
  $lines = @("## Windows 试构建", "", "| 组件 | 结果 | 版本 | 说明 |", "|---|---|---|---|")
  foreach ($r in $results) { $lines += "| $($r.id) | $(if ($r.ok) { '通过' } elseif ($r.skipped) { '跳过' } else { '失败' }) | $($r.version) | $($r.message) |" }
  $lines -join "`n" | Add-Content -Path $env:GITHUB_STEP_SUMMARY -Encoding UTF8
}
$failed = @($results | Where-Object { -not $_.ok -and -not $_.skipped }).Count
exit ([int]($failed -gt 0))
