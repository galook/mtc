#!/usr/bin/env bash
# Puts one version of the app live on the server. Installed there as /srv/mtc/bin/deploy.
# Takes the commit id as its argument and that commit as a tar file on standard input:
#   git archive "$(git rev-parse main)" | ssh stami3 /srv/mtc/bin/deploy "$(git rev-parse main)"
# The key GitHub uses can start nothing but this script, so there the commit id comes in SSH_ORIGINAL_COMMAND.
set -euo pipefail

sha=${1:-${SSH_ORIGINAL_COMMAND:-}}
[[ $sha =~ ^[0-9a-f]{40}$ ]] || { echo "The full commit id is missing." >&2; exit 2; }

base=/srv/mtc url=http://127.0.0.1:5201/ keep=3
export PATH=/home/ubuntu/.local/opt/node22/bin:/usr/bin:/bin CI=1

exec 9>"$base/.lock"
flock 9

new=$base/releases/$(date -u +%Y%m%d-%H%M%S)-${sha:0:12}
old=$(readlink "$base/current" || true)
trap '[[ $(readlink "$base/current" || true) == "$new" ]] || rm -rf "$new"' EXIT

mkdir -p "$new"
tar -x -C "$new"
cd "$new/app"
pnpm install --frozen-lockfile
pnpm build
echo "$sha" > "$new/COMMIT"

# The running server keeps the page in memory, so nothing changes for visitors until the restart.
live() { ln -sfn "$1" "$base/current.new" && mv -T "$base/current.new" "$base/current" && sudo systemctl restart mtc; }
answers() { for _ in {1..30}; do curl -fsS -o /dev/null --max-time 5 "$url" 2>/dev/null && return; sleep 1; done; return 1; }

if ! { live "$new" && answers; }; then
  echo "The new version does not answer." >&2
  sudo journalctl -u mtc -n 30 --no-pager >&2 || true
  if [[ -n $old ]]; then live "$old"; echo "Back on $(basename "$old")." >&2; fi
  exit 1
fi
echo "Live: $sha"

# The newest few stay, to go back to.
ls -1d "$base"/releases/*/ | sort -r | tail -n +$((keep + 1)) | while read -r d; do [[ ${d%/} == "$new" ]] || rm -rf "$d"; done
