param([Parameter(Mandatory=$true)][string]$Engine,[Parameter(Mandatory=$true)][string]$Destination)
$ErrorActionPreference='Stop'
function Assert-PassedStep([string]$action) {
  if ($LASTEXITCODE -ne 0) { throw "Failure in $action with exit $LASTEXITCODE" }
}
if (Test-Path -LiteralPath $Destination) { throw 'Verification requires a new destination' }
New-Item -ItemType Directory -Path $Destination|Out-Null
$Destination=(Resolve-Path -LiteralPath $Destination).Path
$Engine=(Resolve-Path -LiteralPath $Engine).Path
Push-Location -LiteralPath $Engine
try {
  $pinHash=(Get-FileHash -LiteralPath .\package-lock.json).Hash
  npm.cmd ci --offline --ignore-scripts --no-audit --no-fund > (Join-Path $Destination 'install.txt')
  Assert-PassedStep 'locked offline installation'
  node replay.mjs (Join-Path $Destination 'replay') > (Join-Path $Destination 'replay.txt')
  Assert-PassedStep 'original offline replay'
  $before=(Get-FileHash -LiteralPath '.\dist\engine.mjs').Hash
  $tests=Get-ChildItem -LiteralPath $Engine -Filter 'e23*.test.mjs' -File
  if (!$tests.Count) {throw 'Missing E2.3 tests'}
  node --test @($tests.FullName) > (Join-Path $Destination 'e23.tap')
  Assert-PassedStep 'corrective tests'
  $entry=Join-Path $Engine 'dist\engine.mjs'
  foreach($probe in 'density','gates'){
    node (Join-Path $PSScriptRoot "$probe.mjs") $entry (Join-Path $Destination "$probe.json")
    Assert-PassedStep "orchestrator $probe"
  }
  $runs=Get-Content -Raw -LiteralPath (Join-Path $Destination 'density.json') | ConvertFrom-Json
  $gates=Get-Content -Raw -LiteralPath (Join-Path $Destination 'gates.json')|ConvertFrom-Json
  $receipt=Get-Content -Raw -LiteralPath (Join-Path $Destination 'replay\candidate.json')|ConvertFrom-Json
  $failing=@($runs.samples | Where-Object {$_.rebuild -ne 'ok' -or $_.receipt -ne 'ready' -or $_.otherStream -ne 'prior.log' -or !$_.rawRecovered -or $_.nextCode -ne 0 -or ($_.variant -eq 'repeated' -and ($_.hitCount -ne 16 -or !$_.limited)) -or ($_.variant -eq 'distinct' -and ($_.hitCount -ne 1 -or $_.limited))})
  if ($failing.Count -or $runs.samples.Count -ne 6 -or $gates.passed -ne 19) {throw 'unexpected targeted behavior'}
  if (($before -ne $runs.pin) -or ($before -ne $gates.bundle) -or ($before -ne $receipt.bundle) -or ($before -ne (Get-FileHash -LiteralPath $entry).Hash) -or ($pinHash -ne (Get-FileHash -LiteralPath .\package-lock.json).Hash)){throw 'pin mismatch'}
  $out=[ordered]@{bundle=$before.ToLowerInvariant();lock=$pinHash.ToLowerInvariant();original=$receipt.checks.Count;targeted=$gates.passed;density=$runs.samples.Count}
  $out|ConvertTo-Json|Set-Content -Encoding utf8 (Join-Path $Destination 'checked.json')
  Get-Content -LiteralPath (Join-Path $Destination 'e23.tap') -Tail 8
  Write-Output ($out|ConvertTo-Json)
} finally {
  Pop-Location
}
