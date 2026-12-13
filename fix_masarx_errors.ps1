# ============================================================================
# Masar X Frontend — Fix Script (PowerShell)
# ----------------------------------------------------------------------------
# Fixes the 2 root causes behind all 22 TypeScript errors:
#
#   1) TS2307 x20  -> tsconfig.json does not exclude backend-v2.7.8-patch/
#                     (tsc scans backend files that use @/ aliases pointing
#                      to non-existent frontend modules). Fix: add the backend
#                      folders + docs/agent-ctx/tool-results to "exclude".
#
#   2) TS1117 x2   -> duplicate "downloadInvoiceBtn" key in ar.ts and en.ts.
#                     Fix: keep the LAST occurrence (the one inside the invoice
#                     section), remove the earlier duplicate.
#
# SAFETY: backs up every file it touches to .bak before editing. Idempotent:
# running twice is safe (it will not duplicate work or break a fixed file).
#
# USAGE (PowerShell, from the project root):
#     powershell -ExecutionPolicy Bypass -File .\fix_masarx_errors.ps1
#     .\fix_masarx_errors.ps1 -ProjectPath "D:\project_run_ionli\masar_x\masar_x_run\ARAFAT112233"
# ============================================================================
[CmdletBinding()]
param(
    [string]$ProjectPath = (Get-Location).Path,
    [switch]$SkipVerify
)

$ErrorActionPreference = "Stop"

# ── Helpers ────────────────────────────────────────────────────────────────
function Write-Step($msg) { Write-Host ""; Write-Host "▶ $msg" -ForegroundColor Blue }
function Write-Ok($msg)   { Write-Host "  ✓ $msg" -ForegroundColor Green }
function Write-Warn($msg) { Write-Host "  !  $msg" -ForegroundColor Yellow }
function Write-Fail($msg) { Write-Host "  ✗ $msg" -ForegroundColor Red }

Set-Location $ProjectPath
Write-Host "Project: $ProjectPath"

$fixedCount = 0

# ============================================================================
# FIX 1: tsconfig.json — exclude backend & doc folders from tsc
# ============================================================================
Write-Step "FIX 1: tsconfig.json — exclude backend folders from tsc"

$tsconfigPath = Join-Path $ProjectPath "tsconfig.json"
if (-not (Test-Path $tsconfigPath)) {
    Write-Fail "tsconfig.json not found at $tsconfigPath"
    exit 1
}

# Backup (once)
$bak = "$tsconfigPath.bak"
if (-not (Test-Path $bak)) { Copy-Item $tsconfigPath $bak }
Write-Ok "backup -> tsconfig.json.bak"

$ts = Get-Content $tsconfigPath -Raw | ConvertFrom-Json

# Ensure "exclude" array exists
if (-not $ts.PSObject.Properties.Name -contains "exclude") {
    $ts | Add-Member -NotePropertyName exclude -NotePropertyValue @()
    Write-Warn "no 'exclude' array in tsconfig.json — created one"
}

$requiredExcludes = @(
    "node_modules",
    "backend-v2.7.8-patch",
    "backend-integration",
    "agent-ctx",
    "docs",
    "tool-results"
)

# Normalize current exclude to an array (in case it is a single string)
$current = @($ts.exclude)
$added = @()
foreach ($r in $requiredExcludes) {
    if ($current -notcontains $r) {
        $current += $r
        $added += $r
    }
}
$ts.exclude = $current

if ($added.Count -gt 0) {
    # ConvertTo-Json with depth and format
    $json = $ts | ConvertTo-Json -Depth 20
    # Preserve trailing newline
    if (-not $json.EndsWith("`n")) { $json += "`n" }
    Set-Content -Path $tsconfigPath -Value $json -NoNewline:$false -Encoding UTF8
    Write-Ok "added to exclude: $($added -join ', ')"
    $fixedCount++
} else {
    Write-Ok "exclude already contains all required folders (nothing to add)"
}

# ============================================================================
# FIX 2: duplicate "downloadInvoiceBtn" key in ar.ts and en.ts
# ============================================================================
Write-Step "FIX 2: remove duplicate 'downloadInvoiceBtn' key in i18n locales"

foreach ($rel in @("src\i18n\locales\ar.ts", "src\i18n\locales\en.ts")) {
    $file = Join-Path $ProjectPath $rel
    if (-not (Test-Path $file)) {
        Write-Warn "$rel not found — skipping"
        continue
    }

    # Backup (once)
    $fbak = "$file.bak"
    if (-not (Test-Path $fbak)) { Copy-Item $file $fbak }

    $lines = Get-Content $file -Encoding UTF8
    # Find indices of all lines that define downloadInvoiceBtn as an object key
    $pattern = '^\s*downloadInvoiceBtn\s*:'
    $indices = @()
    for ($i = 0; $i -lt $lines.Count; $i++) {
        if ($lines[$i] -match $pattern) { $indices += $i }
    }

    if ($indices.Count -le 1) {
        Write-Ok "$rel — no duplicate (single or zero occurrence) — nothing to do"
        continue
    }

    # Keep the LAST occurrence (it is the one inside the invoice section in
    # the reference build), remove all earlier ones.
    $keep = $indices[-1]
    $toRemove = $indices[0..($indices.Count - 2)]
    Write-Warn "$rel — found $($indices.Count) occurrences of 'downloadInvoiceBtn:'"
    Write-Host "    keeping line $($keep + 1): $($lines[$keep].Trim())"
    foreach ($idx in $toRemove) {
        Write-Host "    removing line $($idx + 1): $($lines[$idx].Trim())"
    }

    # Rebuild file without the removed lines, preserving order
    $newLines = @()
    for ($i = 0; $i -lt $lines.Count; $i++) {
        if ($toRemove -contains $i) { continue }
        $newLines += $lines[$i]
    }
    Set-Content -Path $file -Value $newLines -Encoding UTF8
    Write-Ok "$rel — duplicate removed (backup: $(Split-Path $fbak -Leaf))"
    $fixedCount++
}

# ============================================================================
# Re-verify: re-run tsc --noEmit
# ============================================================================
if (-not $SkipVerify) {
    Write-Step "VERIFY: re-running 'npx tsc --noEmit'"
    $tscOut = & npx tsc --noEmit 2>&1 | Out-String
    $tscErrors = ($tscOut -split "`n" | Select-String "error TS").Count

    if ($tscErrors -eq 0) {
        Write-Ok "0 TypeScript errors — fix confirmed!"
        Write-Host ""
        Write-Host "═══════════════════════════════════════════════════════════════════════════" -ForegroundColor Green
        Write-Host "  ✅  ALL TYPESCRIPT ERRORS FIXED  —  ready to continue the build  ✅" -ForegroundColor Green
        Write-Host "═══════════════════════════════════════════════════════════════════════════" -ForegroundColor Green
    } else {
        Write-Fail "$tscErrors TypeScript errors still remain:"
        Write-Host $tscOut
        Write-Host ""
        Write-Warn "If these are NEW errors (not in the original 22), send me the output."
    }

    Write-Step "NEXT STEPS"
    Write-Host "  Now continue with the rest of the build verification:"
    Write-Host "    npx eslint .            # should still be clean"
    Write-Host "    npm run build           # production build (the real test)"
    Write-Host ""
    Write-Host "  Or just re-run the full verify script:"
    Write-Host "    .\verify_masarx_front.ps1"
} else {
    Write-Step "Done (verification skipped)"
}

Write-Host ""
Write-Host "  Files modified: $fixedCount   |   Backups: *.bak next to each file"
Write-Host "  To undo a fix:  Copy-Item tsconfig.json.bak tsconfig.json -Force"
Write-Host "                  (same pattern for the .ts files)"
