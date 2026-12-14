# These smoke tests install packages only on a disposable GitHub-hosted runner.
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted') {
    throw 'Requires a disposable hosted runner'
}
function Invoke-Package([string] $Path, [string] $Arguments) {
    $job = Start-Process -FilePath $Path -ArgumentList $Arguments -Wait -PassThru
    if ($job.ExitCode -notin 0,3010) { throw "$Path returned $($job.ExitCode)" }
}
function Check-Installation {
    $key = 'Registry::HKEY_CLASSES_ROOT\MarkPulse.Text\shell\open\command'
    $command = (Get-Item -LiteralPath $key).GetValue('')
    if ($command -notmatch '^"([^"]+\.exe)" "%1"$') { throw 'Unexpected open command' }
    $exe = $Matches[1]
    if (-not (Test-Path -LiteralPath $exe)) { throw 'Missing application' }
    foreach ($ext in 'txt','log','json','csv','pdf') {
        $assoc = Get-Item -LiteralPath "Registry::HKEY_CLASSES_ROOT\.$ext\OpenWithProgids"
        if ('MarkPulse.Text' -notin $assoc.GetValueNames()) { throw "Missing .$ext handler" }
    }
    foreach ($ext in 'md','markdown','mdown','mkd') {
        if (-not (Test-Path -LiteralPath "Registry::HKEY_CLASSES_ROOT\.$ext")) { throw "Missing .$ext association" }
    }
    return $exe
}
$setup = (Get-Item 'release-assets/*-setup.exe').FullName
$msi = (Get-Item 'release-assets/*.msi').FullName
Invoke-Package $setup '/S'
$installed = Check-Installation
$uninstall = Join-Path (Split-Path $installed) 'uninstall.exe'
Invoke-Package $uninstall '/S'
if (Test-Path $installed) { throw 'NSIS uninstall failed' }
Invoke-Package 'msiexec.exe' "/i `"$msi`" /qn /norestart"
try { $installed = Check-Installation }
finally { Invoke-Package 'msiexec.exe' "/x `"$msi`" /qn /norestart" }
if (Test-Path $installed) { throw 'MSI uninstall failed' }

# Keep the previous release pinned. Only run its installers after matching the
# known digest, then hand the signed candidate to the real Tauri updater.
$next = (Get-Content package.json -Raw | ConvertFrom-Json).version
$old = '0.1.4'
function Test-Upgrade([string] $Kind, [string] $Suffix, [string] $Digest) {
    $filename = "MarkPulse-v$old-windows-x64$Suffix"
    $base = Join-Path $env:RUNNER_TEMP $filename
    curl.exe -fsSL --retry 3 --proto '=https' --proto-redir '=https' -o $base "https://github.com/LovelyYuumi/MarkPulse/releases/download/v$old/$filename"
    if ($LASTEXITCODE -ne 0 -or (Get-FileHash $base -Algorithm SHA256).Hash -ne $Digest) { throw "Baseline digest mismatch" }
    if ($Kind -eq 'nsis') { Invoke-Package $base '/S' }
    else { Invoke-Package 'msiexec.exe' "/i `"$base`" /qn /norestart" }
    $prior = Check-Installation
    function Get-InstalledVersion([string] $Path) {
        $v = (Get-Item -LiteralPath $Path).VersionInfo
        return "$($v.FileMajorPart).$($v.FileMinorPart).$($v.FileBuildPart)"
    }
    if ((Get-InstalledVersion $prior) -ne $old) { throw 'Unexpected prior version' }
    Invoke-Package 'src-tauri/target/debug/examples/update_smoke.exe' "windows-x86_64-$Kind --install"
    for ($i = 0; $i -lt 60; $i++) {
        if ((Test-Path $prior) -and (Get-InstalledVersion $prior) -eq $next) { break }
        Start-Sleep -Seconds 1
    }
    $updated = Check-Installation
    if ($updated -ne $prior -or (Get-InstalledVersion $updated) -ne $next) { throw "Failed in-place $Kind upgrade" }
    if (Get-Process -Name markpulse -ErrorAction SilentlyContinue) { throw 'Exit-time update unexpectedly relaunched MarkPulse' }
    if ($Kind -eq 'nsis') { Invoke-Package (Join-Path (Split-Path $updated) 'uninstall.exe') '/S' }
    else { Invoke-Package 'msiexec.exe' "/x `"$msi`" /qn /norestart" }
    if (Test-Path $updated) { throw "Unable to uninstall $Kind" }
    Write-Host "Verified $Kind upgrade from $old to $next and uninstall"
}
Test-Upgrade 'nsis' '-setup.exe' '9e6376f4070ce9967b077097b7bb00a0dad3bd0e19248b588dd867ac5f6d8a6a'
Test-Upgrade 'msi' '.msi' '0389c0167c2dff7d8e9e539b71f98e239807d63521be0d0d3928638d975a6b38'
