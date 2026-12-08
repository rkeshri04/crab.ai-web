#!/bin/bash
# Cloud-session setup for the security-testing branch: installs dependencies, starts Docker and a
# LOCAL Supabase (migrations applied from supabase/migrations), and points every command in the
# session at it. Nothing here ever connects to a hosted Supabase project.
set -euo pipefail

if [ "${CLAUDE_CODE_REMOTE:-}" != "true" ]; then
  exit 0
fi

cd "${CLAUDE_PROJECT_DIR:-.}"

# supabase/config.toml still has the [inbucket] section that CLI 3.x rejects, so pin 2.x.
SUPABASE="pnpm dlx supabase@2.122.1"

# --- global tools (outside the hash check) ---
if ! command -v pnpm >/dev/null; then npm i -g pnpm; fi

# Playwright in this repo wants a newer chromium build number than the one pre-installed.
if [ -d /opt/pw-browsers ] && [ ! -e /opt/pw-browsers/chromium_headless_shell-1255 ] \
   && [ -d /opt/pw-browsers/chromium_headless_shell-1243 ]; then
  ln -s chromium_headless_shell-1243 /opt/pw-browsers/chromium_headless_shell-1255
fi

# --- dependencies ---
hashes=node_modules/.session-start.sha256
if ! sha256sum --check --status "$hashes" 2>/dev/null; then
  rm -f "$hashes"
  pnpm install
  sha256sum .claude/hooks/session-start.sh package.json pnpm-lock.yaml > "$hashes" || rm -f "$hashes"
fi

# --- Docker daemon ---
if ! docker info >/dev/null 2>&1; then
  (nohup dockerd >/tmp/dockerd.log 2>&1 &)
  for _ in $(seq 1 30); do docker info >/dev/null 2>&1 && break; sleep 1; done
fi
docker info >/dev/null 2>&1 || { echo "Docker did not start; see /tmp/dockerd.log" >&2; exit 1; }

# --- local Supabase (idempotent: no-op if already running) ---
if ! $SUPABASE status -o env >/dev/null 2>&1; then
  $SUPABASE start
fi
status="$($SUPABASE status -o env)"
get() { printf '%s\n' "$status" | sed -n "s/^$1=\"\{0,1\}\([^\"]*\)\"\{0,1\}$/\1/p" | head -1; }
url="$(get API_URL)"; pub="$(get PUBLISHABLE_KEY)"; sec="$(get SECRET_KEY)"
case "$url" in http://127.0.0.1:*|http://localhost:*) ;; *) echo "Refusing non-local Supabase URL: $url" >&2; exit 1 ;; esac

# --- point the whole session at the local stack (overrides any hosted values in the environment) ---
if [ -n "${CLAUDE_ENV_FILE:-}" ]; then
  {
    echo "export NEXT_PUBLIC_SUPABASE_URL='$url'"
    echo "export NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY='$pub'"
    echo "export E2E_SUPABASE_URL='$url'"
    echo "export E2E_SUPABASE_PUBLISHABLE_KEY='$pub'"
    echo "export E2E_SUPABASE_SECRET_KEY='$sec'"
    echo "unset E2E_ALLOW_REMOTE"
  } >> "$CLAUDE_ENV_FILE"
fi
echo "Local Supabase ready at $url (Studio :54323, mail :54324)"
