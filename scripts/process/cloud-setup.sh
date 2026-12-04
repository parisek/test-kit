#!/usr/bin/env bash
# Setup script of the Claude cloud environment (issue #490, roadmap #5 milestone 1.7, gate 4 F4).
# It installs the dependencies and makes the preinstalled browser usable by the pinned Playwright.
# It is idempotent. It runs no build and starts no browser.
#
# Usage: bash scripts/process/cloud-setup.sh [--browsers-only]
#   --browsers-only  skip npm ci and only link the browser revisions (a later session, or a test).
# Environment:
#   PLAYWRIGHT_BROWSERS_PATH  the browser folder (the cloud image sets /opt/pw-browsers).
set -euo pipefail

root=$(cd "$(dirname "$0")/../.." && pwd)
cd "$root"

if [ "${1:-}" != "--browsers-only" ]; then
	# The same flags as `setup` in .agent/project.conf: no install script of a dependency runs.
	npm ci --ignore-scripts --no-audit --no-fund
	npm --prefix frontend ci --ignore-scripts --no-audit --no-fund
fi

browsers=${PLAYWRIGHT_BROWSERS_PATH:-}
if [ -z "$browsers" ] || [ ! -d "$browsers" ]; then
	echo "cloud-setup: no browser folder (PLAYWRIGHT_BROWSERS_PATH='$browsers'). Browser tests will not run." >&2
	exit 0
fi

manifest=node_modules/playwright-core/browsers.json
if [ ! -f "$manifest" ]; then
	echo "cloud-setup: $manifest is missing. Run without --browsers-only first." >&2
	exit 1
fi

# Playwright looks for the folder <name>-<revision> of the revision it pins.
# The image can hold another revision. A link from the pinned name to the newest present revision fixes this.
# A real folder of the pinned revision always wins: the script never replaces it.
for name in chromium chromium-headless-shell; do
	dir=${name//-/_}
	want=$(node -e 'const b=require(process.argv[1]).browsers.find((x)=>x.name===process.argv[2]); process.stdout.write(b ? b.revision : "")' "$root/$manifest" "$name")
	if [ -z "$want" ]; then continue; fi
	target="$browsers/$dir-$want"
	if [ -e "$target" ]; then echo "cloud-setup: $dir-$want is present"; continue; fi
	have=$(find "$browsers" -maxdepth 1 -type d -name "$dir-[0-9]*" -printf '%f\n' | sed "s/^$dir-//" | sort -n | tail -1)
	if [ -z "$have" ]; then
		echo "cloud-setup: no $dir revision in $browsers" >&2
		continue
	fi
	ln -s "$browsers/$dir-$have" "$target"
	echo "cloud-setup: linked $dir-$want to $dir-$have"
done
