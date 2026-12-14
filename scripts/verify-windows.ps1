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
