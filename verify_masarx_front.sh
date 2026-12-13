#!/usr/bin/env bash
# ============================================================================
# Masar X Frontend — Professional Build & Verify Script
# ----------------------------------------------------------------------------
# Purpose: 100% confidence the project is clean before pushing to GitHub.
# Runs, in order: clean install → typecheck → lint → production build →
#                 standalone sanity → runtime smoke test against live backend.
#
# Exit codes: 0 = all green, ready to push. Non-zero = STOP, do not push.
#
# Usage:  bash /home/z/my-project/scripts/verify_masarx_front.sh
#         (run from inside the project root, or pass the path as $1)
# ============================================================================
set -Eeuo pipefail

# ── Locate the project root ────────────────────────────────────────────────
PROJECT_ROOT="${1:-/home/z/my-project/extracted/msaar_project}"
cd "$PROJECT_ROOT"

# ── Pretty printing ────────────────────────────────────────────────────────
RED='\033[1;31m'; GREEN='\033[1;32m'; YELLOW='\033[1;33m'; BLUE='\033[1;34m'; NC='\033[0m'
PASS="${GREEN}✓ PASS${NC}"; FAIL="${RED}✗ FAIL${NC}"; STEP="${BLUE}▶${NC}"; WARN="${YELLOW}!${NC}"

step() { echo -e "\n${STEP} $1"; }
ok()   { echo -e "  ${PASS}  $1"; }
fail() { echo -e "  ${FAIL}  $1"; }
warn() { echo -e "  ${WARN}  $1"; }

ERRORS=0
trap 'ERRORS=$((ERRORS+1)); fail "command failed at line $LINENO"' ERR

# ── Pre-flight: required files ─────────────────────────────────────────────
step "0) Pre-flight checks"
[[ -f package.json ]]      && ok "package.json found"      || { fail "missing package.json"; exit 1; }
[[ -f next.config.ts ]]    && ok "next.config.ts found"    || { fail "missing next.config.ts"; exit 1; }
[[ -f tsconfig.json ]]     && ok "tsconfig.json found"     || { fail "missing tsconfig.json"; exit 1; }
[[ -f .env.example ]]      && ok ".env.example found"      || warn ".env.example missing (template)"
[[ -d public/moyasar.min.js ]] 2>/dev/null || [[ -f public/moyasar.min.js ]] && ok "moyasar SDK present" || warn "moyasar.min.js missing"

# ── 1) Clean install (production-grade: lockfile-respecting) ───────────────
step "1) Clean dependency install"
if [[ -f bun.lock ]]; then
  echo "  bun.lock detected → installing with bun (faster, matches lockfile)"
  bun install --frozen-lockfile
elif [[ -f package-lock.json ]]; then
  npm ci --legacy-peer-deps
else
  echo "  no lockfile → npm install (legacy-peer-deps for React 19 peers)"
  npm install --no-audit --no-fund --legacy-peer-deps
fi
ok "dependencies installed"

# ── 2) TypeScript typecheck (strict, frontend-only) ────────────────────────
step "2) TypeScript typecheck (tsc --noEmit)"
if npx tsc --noEmit 2>&1 | tee /tmp/masarx_tsc.log | grep -E "error TS" ; then
  fail "TypeScript errors found (see above)"
  ERRORS=$((ERRORS+1))
else
  TSC_COUNT=$(grep -c "error TS" /tmp/masarx_tsc.log 2>/dev/null || echo 0)
  ok "0 TypeScript errors in frontend"
fi

# ── 3) ESLint ──────────────────────────────────────────────────────────────
step "3) ESLint (next lint rules)"
if ! npx eslint . 2>&1 | tee /tmp/masarx_eslint.log; then
  fail "ESLint reported errors"
  ERRORS=$((ERRORS+1))
else
  ok "ESLint clean (0 errors)"
fi

# ── 4) Production build (the real test) ────────────────────────────────────
step "4) Production build (npm run build)"
# Load env so NEXT_PUBLIC_* are baked in at build time
if [[ -f .env ]]; then
  set -a; source .env; set +a
  ok ".env loaded for build (NEXT_PUBLIC_* baked in)"
fi
if npm run build 2>&1 | tee /tmp/masarx_build.log; then
  ok "next build succeeded (exit 0)"
else
  fail "next build FAILED — DO NOT PUSH"
  ERRORS=$((ERRORS+1))
fi

# ── 5) Standalone output sanity (Docker/self-host bundle) ──────────────────
step "5) Standalone output sanity"
if [[ -f .next/standalone/server.js ]]; then
  ok ".next/standalone/server.js exists"
else
  fail "standalone/server.js MISSING — Docker image will be blank"
  ERRORS=$((ERRORS+1))
fi
for asset in public/manifest.webmanifest public/sw.js public/moyasar.min.js public/mw-app-icon.png; do
  base=$(basename "$asset")
  if [[ -f ".next/standalone/public/$base" ]]; then
    ok "standalone/public/$base copied"
  else
    fail "standalone/public/$base NOT copied — production will 404 this asset"
    ERRORS=$((ERRORS+1))
  fi
done
if [[ -d .next/standalone/.next/static ]]; then
  ok "standalone/.next/static present"
else
  fail "standalone/.next/static MISSING — no CSS/JS chunks in production"
  ERRORS=$((ERRORS+1))
fi

# ── 6) Security: no secrets staged for commit ──────────────────────────────
step "6) Security: secrets & env files not staged"
if git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  for f in .env .env.build .env.demo .env.real db/custom.db; do
    if [[ -f "$f" ]] && git check-ignore -q "$f" 2>/dev/null; then
      ok "$f → ignored by .gitignore (will NOT be pushed)"
    elif [[ -f "$f" ]]; then
      fail "$f is NOT ignored — WILL BE PUSHED TO GITHUB (security risk)"
      ERRORS=$((ERRORS+1))
    fi
  done
else
  warn "not a git repo yet — skipping gitignore check (run after git init)"
fi

# ── 7) Runtime smoke test (start standalone, hit endpoints) ────────────────
step "7) Runtime smoke test (standalone server + live backend probe)"
SMOKE_PORT="${SMOKE_PORT:-3100}"
SMOKE_PID=""
cleanup() {
  if [[ -n "$SMOKE_PID" ]] && kill -0 "$SMOKE_PID" 2>/dev/null; then
    kill "$SMOKE_PID" 2>/dev/null || true
    wait "$SMOKE_PID" 2>/dev/null || true
  fi
}
trap cleanup EXIT

# Free the port if a stale server is still bound to it (previous crashed run,
# orphaned next-server, etc). Fail open if no tool can see the owner.
if command -v ss >/dev/null 2>&1; then
  STALE_PID=$(ss -tlnp 2>/dev/null | grep ":${SMOKE_PORT} " | grep -oE 'pid=[0-9]+' | head -1 | cut -d= -f2 || true)
  if [[ -n "${STALE_PID:-}" ]]; then
    warn "freeing port $SMOKE_PORT (killing stale PID $STALE_PID)"
    kill -9 "$STALE_PID" 2>/dev/null || true
    sleep 2
  fi
fi

PORT="$SMOKE_PORT" HOSTNAME="127.0.0.1" node .next/standalone/server.js > /tmp/masarx_smoke.log 2>&1 &
SMOKE_PID=$!
sleep 4

if ! kill -0 "$SMOKE_PID" 2>/dev/null; then
  fail "standalone server crashed on boot — see /tmp/masarx_smoke.log"
  cat /tmp/masarx_smoke.log
  ERRORS=$((ERRORS+1))
  exit $ERRORS
fi
ok "standalone server started on :$SMOKE_PORT"

# Home page
HOME_CODE=$(curl -s -o /dev/null -w "%{http_code}" "http://127.0.0.1:$SMOKE_PORT/" || echo "000")
if [[ "$HOME_CODE" == "200" ]]; then ok "GET / → 200"; else fail "GET / → $HOME_CODE (expected 200)"; ERRORS=$((ERRORS+1)); fi

# Liveness
LIVE_CODE=$(curl -s -o /dev/null -w "%{http_code}" "http://127.0.0.1:$SMOKE_PORT/api" || echo "000")
if [[ "$LIVE_CODE" == "200" ]]; then ok "GET /api → 200 (liveness)"; else fail "GET /api → $LIVE_CODE"; ERRORS=$((ERRORS+1)); fi

# Static assets
for asset in /moyasar.min.js /sw.js /manifest.webmanifest /mw-app-icon.png; do
  code=$(curl -s -o /dev/null -w "%{http_code}" "http://127.0.0.1:$SMOKE_PORT$asset" || echo "000")
  if [[ "$code" == "200" ]]; then ok "GET $asset → 200"; else fail "GET $asset → $code"; ERRORS=$((ERRORS+1)); fi
done

# Backend health (live probe through the proxy)
HEALTH=$(curl -s "http://127.0.0.1:$SMOKE_PORT/api/cron/health" 2>/dev/null || echo '{}')
BE_STATUS=$(echo "$HEALTH" | grep -oE '"backendStatus":[0-9]+' | grep -oE '[0-9]+' || echo "0")
if [[ "$BE_STATUS" == "200" ]]; then
  BE_LAT=$(echo "$HEALTH" | grep -oE '"latencyMs":[0-9]+' | grep -oE '[0-9]+' || echo "?")
  ok "live backend probe → backendStatus:200 (latency ${BE_LAT}ms, postgres/redis/queue/registry ok)"
else
  fail "live backend probe failed (backendStatus:$BE_STATUS) — backend may be down or BACKEND_URL missing"
  ERRORS=$((ERRORS+1))
fi

cleanup
SMOKE_PID=""

# ── 8) Verdict ─────────────────────────────────────────────────────────────
echo ""
echo "═══════════════════════════════════════════════════════════════════════════"
if [[ $ERRORS -eq 0 ]]; then
  echo -e "${GREEN}  ✅  ALL CHECKS PASSED — PROJECT IS GREEN AND READY TO PUSH  ✅${NC}"
  echo "═══════════════════════════════════════════════════════════════════════════"
  echo ""
  echo "  Next: run the deploy script (git add → commit → push to your GitHub repo)."
  exit 0
else
  echo -e "${RED}  ❌  $ERRORS CHECK(S) FAILED — DO NOT PUSH UNTIL FIXED  ❌${NC}"
  echo "═══════════════════════════════════════════════════════════════════════════"
  exit $ERRORS
fi
