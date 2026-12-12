# Windows PowerShell 5.1 or PowerShell 7. Optional VERSION=v0.1.0 and SILENT=1.
& {
    $ErrorActionPreference = 'Stop'
    $ProgressPreference = 'SilentlyContinue'
    if ([Environment]::OSVersion.Platform -ne [PlatformID]::Win32NT -or
        -not [Environment]::Is64BitOperatingSystem) {
        throw 'MarkPulse requires 64-bit Windows.'
    }

    $oldProtocol = [Net.ServicePointManager]::SecurityProtocol
    $temp = Join-Path ([IO.Path]::GetTempPath()) ("markpulse-" + [guid]::NewGuid())
    New-Item -ItemType Directory -Path $temp | Out-Null
    try {
        [Net.ServicePointManager]::SecurityProtocol = $oldProtocol -bor [Net.SecurityProtocolType]::Tls12
        $tag = $env:VERSION
        if (-not $tag) {
            $tag = (Invoke-RestMethod -Uri 'https://api.github.com/repos/LovelyYuumi/MarkPulse/releases/latest').tag_name
        }
        if ($tag -cnotmatch '\Av[0-9]+\.[0-9]+\.[0-9]+\z') { throw 'Expected VERSION=vX.Y.Z.' }
        $base = "https://github.com/LovelyYuumi/MarkPulse/releases/download/$tag"
        $asset = "MarkPulse-$tag-windows-x64-setup.exe"
        $installer = Join-Path $temp $asset
        $manifest = Join-Path $temp 'SHA256SUMS'
        Write-Host "Downloading $asset ..."
        Invoke-WebRequest -UseBasicParsing -Uri "$base/SHA256SUMS" -OutFile $manifest
        Invoke-WebRequest -UseBasicParsing -Uri "$base/$asset" -OutFile $installer

        $expected = @(
            foreach ($line in (Get-Content -LiteralPath $manifest)) {
                if ($line -cmatch ('^([a-f0-9]{64})  ' + [regex]::Escape($asset) + '$')) {
                    $Matches[1]
                }
            }
        )
        if ($expected.Count -ne 1 -or (Get-FileHash -LiteralPath $installer -Algorithm SHA256).Hash -ne $expected[0]) {
            throw 'SHA-256 verification failed.'
        }

        $options = @{ FilePath = $installer; PassThru = $true; Wait = $true }
        if ($env:SILENT -eq '1') { $options.ArgumentList = '/S' }
        $process = Start-Process @options
        if ($process.ExitCode -ne 0) { throw "Installer returned exit code $($process.ExitCode)." }
        Write-Host "MarkPulse $tag installer finished."
    } finally {
        [Net.ServicePointManager]::SecurityProtocol = $oldProtocol
        Remove-Item -LiteralPath $temp -Recurse -Force -ErrorAction SilentlyContinue
    }
}
