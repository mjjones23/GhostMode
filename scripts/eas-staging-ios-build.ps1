# Ghost Mode AI 2.0 — one-time Apple setup + internal iOS staging build.
# Run interactively in PowerShell (Apple login + device prompts require stdin).
# Does not modify production credentials (separate bundle id).

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"
Set-Location (Split-Path -Parent $PSScriptRoot)

Write-Host "Step 1/4: Configure iOS credentials for profile 'staging' (bundle com.mjjones.ghostmode.staging)..."
Write-Host "  - Sign in to Apple when prompted"
Write-Host "  - Let EAS manage credentials (ad hoc / internal distribution)"
npx --yes eas-cli@16 credentials:configure-build -p ios -e staging

Write-Host "`nStep 2/4: List registered test devices..."
npx --yes eas-cli@16 device:list --non-interactive

Write-Host "`nStep 3/4: (Optional) Register this iPhone if missing..."
Write-Host "  npx eas-cli@16 device:create"
Write-Host ""

Write-Host "Step 4/4: Start staging internal build (free queue; no auto-submit)..."
npx --yes eas-cli@16 build -p ios -e staging `
  -m "Ghost Mode AI 2.0 Batch 10 staging internal" `
  --no-wait

Write-Host "`nOpen the build URL printed above to install when finished."