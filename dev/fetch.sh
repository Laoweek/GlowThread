#!/usr/bin/env bash
# Fetch the third-party code the dev wiki needs that the mediawiki:1.47 image does not ship.
# Everything lands in dev/extensions and dev/skins (gitignored) and only ever runs inside the
# containers. Pinned to exact commits, chosen on 2026-12-17:
#   MobileFrontend REL1_47 branch  79c87554 (Wikimedia Gerrit, or its GitHub mirror)
#   Citizen        v3.25.2 tag     d031305b (2026-12-05, needs MediaWiki >= 1.43; its newer master
#                  commits need >= 1.47 but are not released yet)
#   FlowThread     PR #82 head     fada0e31 (2026-11-19, "Support MediaWiki 1.44 through 1.47",
#                  open, not merged), legacy mode only. The last release, v1.3.3, uses class
#                  aliases that MediaWiki 1.44 removed, and master calls ParserOutput::getText(),
#                  which 1.47 removed, so posting a comment fails there.
# The image bundles CheckUser (REL1_47) and its Composer dependency, so it is not fetched.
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

fetch 79c87554b2c501e981766b18cb5be2a3c319d959 extensions/MobileFrontend \
	https://gerrit.wikimedia.org/r/mediawiki/extensions/MobileFrontend \
	https://github.com/wikimedia/mediawiki-extensions-MobileFrontend.git
fetch d031305bca05e3eb8871ec289922ef2495c1508d skins/Citizen \
	https://github.com/StarCitizenTools/mediawiki-skins-Citizen.git
fetch fada0e31bc1708bda9c766d6538c386aef3208ea extensions/FlowThread \
	https://github.com/nbdd0121/MW-FlowThread.git
