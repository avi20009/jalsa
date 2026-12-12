#!/bin/sh
# Deploy JALSA to Cloudflare from a clean copy of the last commit.
# Building in your own folder would bake .env.local (your secret keys) into the
# Worker, so this builds only what's committed. Commit your changes first.
set -e
DIR=$(mktemp -d)
trap 'rm -rf "$DIR"' EXIT
git archive HEAD | tar -x -C "$DIR"
cd "$DIR"
npm ci --no-audit --no-fund
npx opennextjs-cloudflare build
if grep -rq "AIza" .open-next; then echo "A secret key ended up in the build. Stopping." >&2; exit 1; fi
npx opennextjs-cloudflare deploy
