param(
    [Parameter(Mandatory)][string]$OutputDirectory,
    [string]$Python = 'python'
)
# Run on a clean Windows export after installing the locked TypeScript dependencies.
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$root = (Resolve-Path "$PSScriptRoot/../..").Path
$out = [IO.Path]::GetFullPath($OutputDirectory)
if (Test-Path -LiteralPath $out) { throw 'Use a new private output directory' }
if ($out.StartsWith("$root\", [StringComparison]::OrdinalIgnoreCase)) { throw 'Use an output directory outside the export' }
if ((node -v) -ne 'v24.19.0') { throw 'Use Node 24.19.0' }
& $Python -B -c 'import sys; assert sys.version_info[:2] == (3,12); sys.exit(not __debug__)'

function Check-Digest($File, $Digest) {
    if ((Get-FileHash -LiteralPath $File -Algorithm SHA256).Hash -ne $Digest) {
        throw "Unexpected SHA-256: $File"
    }
}
function Check-Inventory($Directory, $Manifest) {
    foreach ($line in Get-Content -LiteralPath $Manifest) {
        $hash, $relative = $line -split '  ', 2
        Check-Digest "$Directory/$relative" $hash
    }
}

Push-Location $root
try {
    if (Test-Path out) { throw 'The builder requires a fresh export without out/' }
    Check-Digest "$PSScriptRoot/regression.sha256" '259390b75339581119958dfb905ea5aca602b847b67b8156e79d65036d5dd1f9'
    Check-Inventory $PSScriptRoot "$PSScriptRoot/regression.sha256"
    Check-Inventory $root "$PSScriptRoot/candidate.sha256"
    Check-Inventory $root "$PSScriptRoot/overlay.sha256"
    Check-Inventory $root 'verification/catalog/sources.sha256'
    Check-Digest 'typescript/package-lock.json' '3d86f1b04d621b5b8e90570f6ab820c8b3c40e381b11b08efb3bb88dda5d2399'
    $original = '41ae1aab06844706b499e7f205f411a403e78d338bb971b44b6d6de13ca30269'
    $candidate = '589243f906df25d71d85a237156fdaed061d1c9d48a8a60663d3fff5f1aed6d6'
    & $Python -B verification/e3.6b/verify.py $original
    & $Python -B verification/e3.6d/verify.py $candidate
    $null = New-Item -ItemType Directory -Path "$out/tmp" -Force
    $env:TEMP = $env:TMP = $env:TMPDIR = "$out/tmp"
    Push-Location typescript
    try {
        node build.mjs
        node build-e36d.mjs
        Check-Digest 'dist/engine.mjs' '0a9b2ab0b4e8f0ebd7d9564c370eb45fd93dda57d4a45b91f0fb648c7e7bc4d3'
        Check-Digest 'dist-e36d/engine.mjs' '7001af131749eac9f06b24392e4400416273e7a90b5191925c0129d2d5db63cb'
        node node_modules/typescript/bin/tsc --noEmit -p tsconfig.e36d.json
        node node_modules/typescript/bin/tsc --noEmit -p ../adapters/typescript
    } finally { Pop-Location }

    # Recreate the reviewer's fixed relative paths; never modify its independent oracle.
    $fixture = "$out/s/target/reef-context"
    Copy-Item "$PSScriptRoot/independent" "$out/review" -Recurse
    foreach ($path in 'adapters/typescript','experiments/e3.6a','experiments/e3.6d',
                       'typescript/dist','typescript/dist-e36d','conformance/profile.json') {
        $null = New-Item -ItemType Directory -Path (Split-Path "$fixture/$path") -Force
        Copy-Item -LiteralPath $path -Destination "$fixture/$path" -Recurse
    }
    & $Python -B "$out/review/schedules.py" oracle
    foreach ($case in 'boundary','cuts') {
        & $Python -B "$PSScriptRoot/clock.py" $root experiments/e3.6d/main.mjs "$out/$case" $case
    }
    node --test verification/e32a/engine-e36d.test.mjs
    node conformance/verify.mjs
    node proposals/e3.1/verify.mjs --snapshot .
    node verification/e3.3/verify.mjs
    node conformance/run.mjs --node adapters/typescript/main.ts > "$out/v1.json"
    node proposals/e3.1/run.mjs v1 --node adapters/typescript/main.ts > "$out/supplement.json"
    node verification/e3.3/run.mjs --node adapters/typescript/main.ts > "$out/review.json"
    node experiments/e3.6d/suites.mjs
    node --input-type=module -e @'
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const cases = name => JSON.parse(readFileSync(name,'utf8')).cases;
for (const [suite, file, total, count, hashes] of [
  ['v1','conformance',32,761,32], ['supplement','e31',17,285,0], ['review','e33',14,258,14]
]) {
  const fresh = cases(`out/${file}.json`);
  for (const dir of [process.argv[1], 'verification/catalog/control','verification/catalog/catalog']) {
    assert.deepEqual(fresh, cases(`${dir}/${suite}.json`), `${dir}/${suite}`);
  }
  assert.equal(fresh.length, total);
  assert.equal(fresh.reduce((sum, row) => sum + (row.matched ?? row.requests), 0), count);
  assert.equal(fresh.filter(row => row.wireSHA256).length, hashes);
  console.log(suite, total, 'cases,', count, 'requests,', hashes, 'wire hashes matched');
}
'@ $out
    & $Python -B verification/e3.6d/selftest.py "$out/calibration"
    & $Python -B verification/e3.6b/run.py $root "$out/shared" --control
    & $Python -B verification/e3.6b/verify.py $original --results "$out/shared"
    & $Python -B verification/e3.6d/run.py $root "$out/trial"
    & $Python -B verification/e3.6d/verify.py $candidate --results "$out/trial"
    Write-Host 'PASS E3.6f integrated baseline'
} finally { Pop-Location }
