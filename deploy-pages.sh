#!/usr/bin/env bash
# Launch / update miownspace.com on Cloudflare Pages.
# Deploys the ./web folder to the "miownspace" Pages project (production branch: main).
# Domains attached: miownspace.com, www.miownspace.com, miownspace.pages.dev
set -e
cd "$(dirname "$0")"

# wrangler needs the token as an env var in non-interactive shells.
# Uses the stored wrangler OAuth token (refresh it with `npx wrangler login` when it expires).
if [ -z "$CLOUDFLARE_API_TOKEN" ]; then
  CFG="$APPDATA/xdg.config/.wrangler/config/default.toml"
  [ -f "$CFG" ] || CFG="$HOME/.wrangler/config/default.toml"
  export CLOUDFLARE_API_TOKEN=$(grep -oE 'oauth_token = "[^"]+"' "$CFG" | sed 's/.*= "//;s/"$//')
fi

echo "Deploying ./web -> https://miownspace.com  (project: miownspace)"
npx --yes wrangler pages deploy web --project-name=miownspace --branch=main --commit-dirty=true
echo "Done. Live at https://miownspace.com"
