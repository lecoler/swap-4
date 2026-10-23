#!/usr/bin/env bash
# Install only Redis packages. The existing custom service is restarted by the
# caller after compatibility checks; never start the distro's default instance.
set -euo pipefail
mode=${1:---download}
[[ $mode == --download || $mode == --install ]]
[[ $EUID == 0 && $(uname -m) == x86_64 ]]
. /etc/os-release
[[ $ID == ubuntu && $VERSION_CODENAME == jammy ]]
ip -4 address | grep -q '192.168.0.234/' || { echo 'DATABASE_HOST_MISMATCH'; exit 1; }
directory=$(cd -- "$(dirname -- "$0")" && pwd)
work=/root/muskswap-redis-8.10.2
version='6:8.10.2-1rl1~jammy1'
install -d -m 700 "$work"
curl -fsSL --max-time 30 https://packages.redis.io/gpg -o "$work/redis-key.asc"
fingerprint=$(gpg --show-keys --with-colons "$work/redis-key.asc" 2>/dev/null | awk -F: '$1=="fpr" {print $10; exit}')
[[ $fingerprint == 54318FA4052D1E61A6B6F7BB5F4349D6BF53AA0C ]] || { echo 'REDIS_SIGNING_KEY_MISMATCH'; exit 1; }
gpg --batch --yes --dearmor -o "$work/redis-key.gpg" "$work/redis-key.asc"
install -m 644 "$work/redis-key.gpg" /usr/share/keyrings/muskswap-redis-archive-keyring.gpg
install -m 644 "$directory/redis-stable.list" /etc/apt/sources.list.d/muskswap-redis.list
install -m 644 "$directory/redis-stable.pref" /etc/apt/preferences.d/muskswap-redis
export DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=l
apt-get update -qq -o Dir::Etc::sourcelist=sources.list.d/muskswap-redis.list -o Dir::Etc::sourceparts=- -o APT::Get::List-Cleanup=0
apt-get -s install --no-install-recommends "redis-server=$version" "redis-tools=$version" > "$work/package-plan.txt"
python3 - "$work/package-plan.txt" <<'PY'
import pathlib, sys
lines = pathlib.Path(sys.argv[1]).read_text().splitlines()
for line in lines:
    if line.startswith('Remv ') or (line.startswith(('Inst ', 'Conf ')) and line.split()[1] not in {'redis-server', 'redis-tools'}):
        raise SystemExit('REDIS_PACKAGE_PLAN_OUT_OF_SCOPE')
PY
systemctl mask redis-server.service
if [[ $mode == --download ]]; then
    apt-get install -y --download-only --no-install-recommends "redis-server=$version" "redis-tools=$version"
else
    apt-get install -y --no-install-recommends -o Dpkg::Options::=--force-confold "redis-server=$version" "redis-tools=$version"
    /usr/bin/redis-server --version | grep -q 'v=8.10.2 '
    [[ $(systemctl is-enabled redis-server.service || true) == masked ]]
fi
