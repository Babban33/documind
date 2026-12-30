#!/usr/bin/env bash
# Uses the packaged application on a system whose only network leads nowhere, and records every
# attempt to reach it. Needs root for the separate network, `nft` and `xvfb-run`.
#
# Usage: npm run pack && npm run models:fetch -- llm-small embedding && scripts/verify-offline-linux.sh
set -euo pipefail
cd "$(dirname "$0")/.."

if [ "${1:-}" != inside ]; then
  exec sudo env "PATH=$PATH" "HOME=$HOME" "TEST_USER=$(id -un)" unshare --net "$0" inside
fi

# Programs see a normal connection to the internet, but the interface drops everything.
ip link set lo up
ip link add outside type dummy
ip address add 192.0.2.2/24 dev outside
ip address add 2001:db8::2/64 dev outside nodad
ip link set outside up
ip route add default via 192.0.2.1
ip -6 route add default via 2001:db8::1

nft -f - <<'RULES'
table inet watch {
  set seen4 { type ipv4_addr . inet_service; flags dynamic; }
  set seen6 { type ipv6_addr . inet_service; flags dynamic; }
  counter attempts { }
  chain output {
    type filter hook output priority 0;
    # Names are looked up by a service on this computer, so these count although they stay on it.
    oifname "lo" th dport != 53 accept
    meta l4proto { tcp, udp } counter name attempts
    ip version 4 add @seen4 { ip daddr . th dport }
    ip6 version 6 add @seen6 { ip6 daddr . th dport }
  }
}
RULES
# Shows which names were asked for.
lookups=$(mktemp)
tcpdump -i any -nn -l 'udp dst port 53 or tcp dst port 53' >"$lookups" 2>/dev/null &
trap 'kill %1 2>/dev/null; rm -f "$lookups"' EXIT
sleep 2

attempts() { nft list counter inet watch attempts | grep -oP 'packets \K\d+'; }
as_user() { runuser -u "$TEST_USER" -- env "PATH=$PATH" "HOME=$HOME" "$@"; }

as_user curl --silent --max-time 3 http://198.51.100.7/ && { echo 'The network is not blocked'; exit 1; }
as_user curl --silent --max-time 3 http://example.com/ && { echo 'The network is not blocked'; exit 1; }
control=$(attempts)
[ "$control" -ge 2 ] || { echo 'Attempts are not recorded'; exit 1; }
nft reset counters >/dev/null
nft flush set inet watch seen4
sleep 1
: >"$lookups"
echo "Control: curl caused $control recorded packets."

# Not through npm, which itself looks for updates.
as_user xvfb-run --auto-servernum node node_modules/@playwright/test/cli.js test \
  --config playwright.packaged.config.ts full-flow

found=$(attempts)
echo "The application caused $found recorded packets."
if [ "$found" -ne 0 ]; then
  nft list table inet watch
  cat "$lookups"
  exit 1
fi
