# Rebuild in an isolated copy and retain the paired trial results for review.
# Run with PowerShell 7 and Node 24. The pinned npm packages must be cached.
param([string]$ResultRoot)
$ErrorActionPreference = 'Stop'

function Invoke-EvidenceStep {
    param([string]$Command, [string[]]$Arguments)
    & $Command @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Command failed with exit $LASTEXITCODE" }
}

$project = Split-Path -Parent $PSScriptRoot
if (!$ResultRoot) { $ResultRoot = Join-Path $project 'results' }
$jobDir = Join-Path $ResultRoot ('e24-' + [Guid]::NewGuid().ToString('N').Substring(0, 12))
New-Item -ItemType Directory -Path $jobDir | Out-Null
$jobDir = (Resolve-Path -LiteralPath $jobDir).Path
$engine = Join-Path $jobDir 'output/candidate'
New-Item -Path $engine -ItemType Directory | Out-Null
$src = Join-Path $project 'typescript'
foreach ($part in (Get-ChildItem -LiteralPath $src -File)) {
    if ($part.Extension -in '.mjs', '.ts', '.json', '.txt') {
        Copy-Item -LiteralPath $part.FullName -Destination $engine
    }
}
foreach ($folder in 'acceptance','upstream') {
    Copy-Item -LiteralPath (Join-Path $src $folder) -Destination (Join-Path $engine $folder) -Recurse
}
$exp = Join-Path $jobDir 'output/experiment'
New-Item -Path $exp -ItemType Directory | Out-Null
Get-ChildItem (Join-Path $PSScriptRoot 'e2.4') -File -Filter '*.mjs' |
    ForEach-Object { Copy-Item -LiteralPath $_.FullName -Destination $exp }
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'prove.mjs') -Destination (Join-Path $jobDir 'output')
Write-Output "Workspace $jobDir"
$npmCommand = if ($IsWindows) { 'npm.cmd' } else { 'npm' }
Push-Location -LiteralPath $engine
try {
    Invoke-EvidenceStep $npmCommand @('ci','--offline','--ignore-scripts','--no-audit','--no-fund')
    Invoke-EvidenceStep 'node' @('replay.mjs',(Join-Path $jobDir 'output/replay'))
} finally { Pop-Location }

Push-Location -LiteralPath $jobDir
try {
    Invoke-EvidenceStep 'node' @('output/candidate/acceptance/evidence.mjs','--write','inputs')
    Invoke-EvidenceStep 'node' @('output/prove.mjs')
    Invoke-EvidenceStep 'node' @('output/experiment/run.mjs')
    Write-Output "Summary $(Join-Path $jobDir 'output/e24.json')"
} finally { Pop-Location }
