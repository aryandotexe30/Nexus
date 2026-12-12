#!/usr/bin/env bash
# One-time ERP database setup. Asks for your Supabase database password (typed hidden, never stored
# anywhere except the git-ignored .env.local), checks what would change, and only applies it if the
# change is purely additive (new Erp* tables). Run:  bash scripts/erp-setup-db.sh
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="$HOME/.local/tarasai-node/node-v26.15.0-darwin-arm64/bin:$PATH"
HOST="${ERP_DB_HOST:-db.oenyvnqfshjyzosmstuu.supabase.co}"
printf "Supabase database password (hidden): "; read -rs PW; echo
ENC=$(python3 -c 'import sys,urllib.parse;print(urllib.parse.quote(sys.argv[1],safe=""))' "$PW"); unset PW
URL="postgresql://postgres:${ENC}@${HOST}:5432/postgres"
umask 077
{ echo "# Local development only. Ignored by git. Never commit."; echo "DATABASE_URL=\"$URL\""; echo "DIRECT_URL=\"$URL\""; } > .env.local
echo "Saved to .env.local"
export DATABASE_URL="$URL" DIRECT_URL="$URL"
echo "Checking what would change in the database..."
SQL=$(npx prisma migrate diff --from-url "$URL" --to-schema-datamodel prisma/schema.prisma --script)
if echo "$SQL" | grep -qiE "DROP|ALTER TABLE \"(User|Company|Bid|MarketplacePost|ChatThread|ChatMessage|Notification)\""; then
  echo; echo "STOPPED: the change touches existing tables. Nothing was applied. Review it:"; echo "$SQL"; exit 1
fi
echo "$SQL" | grep -E "^CREATE (TABLE|UNIQUE INDEX|INDEX)" || { echo "Nothing to apply (already set up)."; exit 0; }
read -rp "Apply these NEW tables to the database? Take a Supabase backup first. Type yes: " A
[ "$A" = "yes" ] || { echo "Cancelled."; exit 1; }
npx prisma db push
echo "Done. Start the app with: npm run dev   then open http://localhost:3000/dashboard/erp"
