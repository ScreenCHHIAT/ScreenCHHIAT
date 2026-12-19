$ErrorActionPreference = "Stop"

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$rootDir = Resolve-Path (Join-Path $scriptDir "..\..")
$outDir = Join-Path $rootDir "native\bin"
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

$csc = "C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if (-not (Test-Path $csc)) {
    throw "csc.exe not found at $csc"
}

$src = Join-Path $scriptDir "ddc-win.cs"
$out = Join-Path $outDir "ddc-win.exe"

# Keep /target:exe. The helper sets Console.OutputEncoding and reports through stdout, which
# needs a console: a /target:winexe build has none and throws before printing anything.
# No window appears either way, because both apps start it with CREATE_NO_WINDOW / windowsHide.
& $csc /nologo /optimize /target:exe /reference:System.Management.dll /out:$out $src
if ($LASTEXITCODE -ne 0) {
    throw "csc.exe compilation failed with exit code $LASTEXITCODE"
}

Write-Host "Built $out"
