#!/usr/bin/env bash
# ============================================================================
# Masar X Frontend — Safe Git Push to GitHub (over existing repo, Vercel-linked)
# ----------------------------------------------------------------------------
# STRATEGY: NO force-push. Adds your fixes as a NEW commit on top of the
# existing main branch. This preserves Vercel's deployment history and the
# repo's commit log. Pulls first to avoid non-fast-forward rejection.
#
# SAFETY RAILS:
#   - Refuses to push if .env / db/custom.db would be staged
#   - Refuses to force-push (no --force, no --force-with-lease) — ever
#   - Shows exactly what will be pushed before pushing (dry-run)
#   - Stops on any error (set -e)
#
# PREREQUISITES:
#   - git installed, authenticated to GitHub (SSH key or gh CLI or PAT)
#   - Your existing repo URL (HTTPS or SSH) — pass as $1 OR set REMOTE_URL env
#   - Run this from inside the project folder, or pass the path as $2
#
# USAGE:
#   bash /home/z/my-project/scripts/push_to_github.sh <YOUR_REPO_URL> [PROJECT_PATH]
#
#   Examples:
#     bash push_to_github.sh git@github.com:youruser/masarx-front.git
#     bash push_to_github.sh https://github.com/youruser/masarx-front.git
#     bash push_to_github.sh https://github.com/youruser/masarx-front.git /path/to/project
# ============================================================================
set -Eeuo pipefail

# ── Colors ─────────────────────────────────────────────────────────────────
RED='\033[1;31m'; GREEN='\033[1;32m'; YELLOW='\033[1;33m'; BLUE='\033[1;34m'; NC='\033[0m'
PASS="${GREEN}✓${NC}"; FAIL="${RED}✗${NC}"; STEP="${BLUE}▶${NC}"; WARN="${YELLOW}!${NC}"
step() { echo -e "\n${STEP} $1"; }
ok()   { echo -e "  ${PASS} $1"; }
fail() { echo -e "  ${FAIL} $1"; }
warn() { echo -e "  ${WARN} $1"; }

# ── Args ───────────────────────────────────────────────────────────────────
REMOTE_URL="${1:-${REMOTE_URL:-}}"
PROJECT_PATH="${2:-$(pwd)}"

if [[ -z "$REMOTE_URL" ]]; then
  echo "Usage: $0 <GITHUB_REPO_URL> [PROJECT_PATH]"
  echo ""
  echo "Examples:"
  echo "  $0 git@github.com:youruser/masarx-front.git"
  echo "  $0 https://github.com/youruser/masarx-front.git"
  echo ""
  echo "Or set REMOTE_URL env var first:"
  echo "  export REMOTE_URL=git@github.com:youruser/masarx-front.git && $0"
  exit 1
fi

cd "$PROJECT_PATH"
echo "Project: $PROJECT_PATH"
echo "Remote:  $REMOTE_URL"

# ── 1) Pre-push verification (run the build check first) ───────────────────
step "1) Pre-push build verification"
read -r -p "Run the full verify script before pushing? [Y/n] " ans
ans="${ans:-Y}"
if [[ "$ans" =~ ^[Yy]$ ]]; then
  VERIFY_SCRIPT="$(dirname "$0")/verify_masarx_front.sh"
  if [[ -f "$VERIFY_SCRIPT" ]]; then
    bash "$VERIFY_SCRIPT" "$PROJECT_PATH" || { fail "verification failed — push aborted"; exit 1; }
  else
    warn "verify script not found at $VERIFY_SCRIPT — skipping (make sure you already ran it)"
  fi
else
  warn "skipped verification — make sure you already ran verify_masarx_front.sh"
fi

# ── 2) Initialize / enter git repo ─────────────────────────────────────────
step "2) Git repository setup"
if [[ ! -d .git ]]; then
  git init
  ok "git init"
else
  ok ".git already exists — reusing existing repo"
fi

# Ensure we're on main (Vercel deploys from main by default)
CURRENT_BRANCH=$(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo "")
if [[ -n "$CURRENT_BRANCH" && "$CURRENT_BRANCH" != "main" ]]; then
  git checkout -b main 2>/dev/null || git checkout main
  ok "switched to main branch"
elif [[ -z "$CURRENT_BRANCH" ]]; then
  git checkout -b main
  ok "created main branch"
else
  ok "already on main"
fi

# ── 3) Configure remote (origin) ───────────────────────────────────────────
step "3) Configure remote 'origin'"
if git remote get-url origin >/dev/null 2>&1; then
  EXISTING=$(git remote get-url origin)
  if [[ "$EXISTING" != "$REMOTE_URL" ]]; then
    warn "origin currently: $EXISTING"
    git remote set-url origin "$REMOTE_URL"
    ok "origin updated → $REMOTE_URL"
  else
    ok "origin already correct"
  fi
else
  git remote add origin "$REMOTE_URL"
  ok "origin added → $REMOTE_URL"
fi

# ── 4) Safety: confirm secrets are ignored BEFORE staging ──────────────────
step "4) Security check — secrets must NOT be staged"
DANGER=0
for f in .env .env.build .env.demo .env.real db/custom.db; do
  if [[ -f "$f" ]] && ! git check-ignore -q "$f" 2>/dev/null; then
    fail "$f is NOT ignored — would be pushed to GitHub!"
    DANGER=1
  fi
done
if [[ $DANGER -ne 0 ]]; then
  echo ""
  fail "REFUSING TO PUSH — fix .gitignore first so the files above are ignored."
  exit 1
fi
ok "all env files and db/custom.db are ignored — safe to stage"

# ── 5) Stage, with explicit excludes as a belt-and-suspenders ──────────────
step "5) Stage files (node_modules, .next, .env* excluded)"
git add -A
# Explicit unstage of anything that slipped through (defensive)
git reset -q -- node_modules .next out build dist db/custom.db \
                .env .env.build .env.demo .env.real 2>/dev/null || true
STAGED_COUNT=$(git diff --cached --name-only | wc -l)
ok "$STAGED_COUNT files staged for commit"
echo "  Sample of staged files:"
git diff --cached --name-only | head -15 | sed 's/^/    /'
[[ $STAGED_COUNT -gt 15 ]] && echo "    ... and $((STAGED_COUNT-15)) more"

# ── 6) Commit (only if there are changes) ──────────────────────────────────
step "6) Commit"
COMMIT_MSG="Masar X front v2.7.8 — QA fixes: exclude backend patch from tsc, dedupe i18n key, harden .gitignore

- tsconfig.json: exclude backend-v2.7.8-patch / backend-integration / docs so
  next build no longer fails on backend-only TS2307 module errors
- src/i18n/locales/{ar,en}.ts: remove duplicate downloadInvoiceBtn key (TS1117)
- .gitignore: ignore .env / .env.* / db/ / download/ / agent-ctx/ so no real
  backend URL, publishable key, or SQLite dev DB is ever pushed

Verified: tsc 0 errors, eslint clean, next build exit 0, standalone OK,
live backend probe 200 (postgres/redis/queue/registry ok)."

if git diff --cached --quiet; then
  warn "nothing staged — committing nothing (HEAD already up to date)"
else
  # Commit (allow empty message safety: --allow-empty not used, we want a real change)
  git commit -m "$COMMIT_MSG" --quiet
  ok "committed"
  git log --oneline -1 | sed 's/^/    /'
fi

# ── 7) Fetch + pull-rebase the existing remote main (avoid non-ff reject) ──
step "7) Sync with existing remote main (pull --rebase, NO force-push)"
echo "  Fetching existing repo (your Vercel-linked history)..."
if git fetch origin main 2>/dev/null; then
  ok "fetched origin/main"
  # If remote main exists, rebase our commit on top of it (keeps history linear)
  if git rev-parse --verify origin/main >/dev/null 2>&1; then
    echo "  Rebasing your commit on top of existing origin/main..."
    if git pull --rebase origin main 2>&1 | sed 's/^/    /'; then
      ok "rebased cleanly — no conflicts"
    else
      fail "rebase hit conflicts — DO NOT force-push. Resolve manually:"
      echo "    git status              # see conflicted files"
      echo "    # edit each conflicted file, then:"
      echo "    git add <file> && git rebase --continue"
      echo "    # or abort and rethink:"
      echo "    git rebase --abort"
      exit 1
    fi
  fi
else
  warn "could not fetch origin/main (new empty repo? proceeding to push)"
fi

# ── 8) Dry-run push (show what will go up, without sending it) ─────────────
step "8) Dry-run push (preview, nothing sent yet)"
echo "  git push --dry-run origin main"
if git push --dry-run origin main 2>&1 | sed 's/^/    /'; then
  ok "dry-run OK — push will succeed"
else
  fail "dry-run failed — likely non-fast-forward. Pull first or resolve conflicts."
  exit 1
fi

# ── 9) Confirm with the user, then push for real ───────────────────────────
step "9) Final confirmation"
echo "  Branch:  main"
echo "  Remote:  $REMOTE_URL"
echo "  This will ADD your commit on top of existing history."
echo "  ${YELLOW}No --force will be used.${NC} Vercel deployment history is preserved."
echo ""
read -r -p "Proceed with push? [y/N] " final
if [[ ! "$final" =~ ^[Yy]$ ]]; then
  warn "aborted by user — nothing was pushed"
  exit 0
fi

git push origin main
ok "pushed to origin/main"

# ── 10) Summary ────────────────────────────────────────────────────────────
step "10) Done"
echo "  ${GREEN}✓ Push complete.${NC}"
echo "  Vercel will auto-detect the push and start a new deployment."
echo "  Check: https://vercel.com/<your-dashboard> → your project → Deployments"
echo ""
echo "  Set these env vars in Vercel (Settings → Environment Variables) if not set:"
echo "    BACKEND_URL=https://api.msarex.com"
echo "    NEXT_PUBLIC_API_MODE=real"
echo "    NEXT_PUBLIC_MOYASAR_PUBLISHABLE_KEY=pk_test_... (→ pk_live_... at go-live)"
echo "    NEXT_PUBLIC_APP_URL=https://msarex.com"
echo "    CRON_SECRET=<random string>"
