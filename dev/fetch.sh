#!/usr/bin/env bash
# Fetch the third-party code the dev wiki needs that the mediawiki:1.43 image does not ship.
# Everything lands in dev/extensions and dev/skins (gitignored) and only ever runs inside the
# containers. Pinned to exact commits, chosen on 2026-12-10:
#   CheckUser      REL1_43 branch  365c0bd9 (Wikimedia Gerrit, or its GitHub mirror)
#   MobileFrontend REL1_43 branch  e4d9ea8a (Wikimedia Gerrit, or its GitHub mirror)
#   Citizen        v3.25.1 tag     cc4fbf51 (needs MediaWiki >= 1.43)
#   FlowThread     v1.3.3 tag      89344e09 (2023-01-15), legacy mode only. Its newer master commits
#                  type-hint MediaWiki\Skin\Skin, which MediaWiki 1.43 does not have, so every page
#                  view fails there.
# To update one, change its commit here and delete its folder.
#
# Idempotent: a checkout at the right commit is kept. A checkout at another commit is left alone
# (it may hold local changes) and stops the script: delete it to fetch again.
# Each source is tried three times before the next one. Gerrit sometimes refuses requests from
# CI runners (HTTP 403), and the mirror serves the same commits, which the hash check verifies.
set -euo pipefail
cd "$(dirname "$0")"

# Anonymous fetches of public repositories: ignore personal Git settings such as URL rewrites
# from https to ssh.
export GIT_CONFIG_GLOBAL=/dev/null GIT_TERMINAL_PROMPT=0

# fetch <commit> <dest> <url>...
fetch() {
	local commit=$1 dest=$2
	shift 2
	if [ -d "$dest/.git" ] && [ "$(git -C "$dest" rev-parse HEAD 2>/dev/null)" = "$commit" ]; then
		echo "fetch: have $dest at ${commit:0:8}"
		return
	fi
	if [ -e "$dest" ]; then
		echo "fetch: $dest exists but is not at ${commit:0:8}. Delete it to fetch again." >&2
		exit 1
	fi
	# Into a temporary folder first, so a failed fetch leaves nothing that blocks the next run.
	local tmp="$dest.fetching" url attempt
	for url in "$@"; do
		for attempt in 1 2 3; do
			echo "fetch: $url at ${commit:0:8} into $dest (attempt $attempt)"
			rm -rf "$tmp"
			mkdir -p "$tmp"
			git -C "$tmp" init --quiet
			if git -C "$tmp" fetch --quiet --depth 1 "$url" "$commit" &&
				git -C "$tmp" -c advice.detachedHead=false checkout --quiet FETCH_HEAD &&
				[ "$(git -C "$tmp" rev-parse HEAD)" = "$commit" ]; then
				mv "$tmp" "$dest"
				return
			fi
			[ "$attempt" = 3 ] || sleep $((attempt * 5))
		done
	done
	rm -rf "$tmp"
	echo "fetch: could not fetch ${commit:0:8} into $dest from any source" >&2
	exit 1
}

fetch 365c0bd9dbb1bae99fc48f4f5dcda26ce2b7211d extensions/CheckUser \
	https://gerrit.wikimedia.org/r/mediawiki/extensions/CheckUser \
	https://github.com/wikimedia/mediawiki-extensions-CheckUser.git
fetch e4d9ea8afaef71787acb5a020751e068574eaac4 extensions/MobileFrontend \
	https://gerrit.wikimedia.org/r/mediawiki/extensions/MobileFrontend \
	https://github.com/wikimedia/mediawiki-extensions-MobileFrontend.git
fetch cc4fbf5112777f2009364af13d8fcee64765488e skins/Citizen \
	https://github.com/StarCitizenTools/mediawiki-skins-Citizen.git
fetch 89344e0949235e58f75a6dd2c2c5fd6a1729aa4e extensions/FlowThread \
	https://github.com/nbdd0121/MW-FlowThread.git
