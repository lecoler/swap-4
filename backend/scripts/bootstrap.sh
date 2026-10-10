#!/usr/bin/env bash
# 首次安装环境；不停止 Java，不更换全局 Node，不配置服务密钥。
set -euo pipefail
[[ $EUID == 0 ]] || { echo 'Run with sudo.'; exit 1; }
[[ $(uname -m) == x86_64 ]] || { echo 'This bootstrap targets x86_64 Ubuntu.'; exit 1; }
if ! command -v nginx >/dev/null; then
    systemctl mask nginx.service
fi
apt_log=$(mktemp /var/tmp/muskswap-apt.XXXXXXXX)
work=$(mktemp -d /var/tmp/muskswap-node.XXXXXXXX)
trap 'rm -f -- "$apt_log"; rm -f -- "$work/node.tar.xz" "$work/checksums"; rmdir -- "$work"' EXIT
if ! DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=l apt-get update >"$apt_log" 2>&1 ||
   ! DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=l apt-get install -y --no-install-recommends nginx-core ca-certificates curl logrotate xz-utils >>"$apt_log" 2>&1; then
    echo 'Package installation failed. Inspect the package configuration on the server.'; exit 1
fi
if [[ ! -x /opt/muskswap-runtime/node/bin/node ]]; then
    curl --fail --silent --show-error --max-time 60 https://nodejs.org/dist/latest-v24.x/SHASUMS256.txt -o "$work/checksums"
    row=$(grep -E '^[a-f0-9]{64}  node-v24\.[0-9]+\.[0-9]+-linux-x64.tar.xz$' "$work/checksums")
    [[ $(printf '%s\n' "$row" | wc -l) == 1 ]]
    archive=${row##* }
    checksum=${row%% *}
    curl --fail --silent --show-error --max-time 120 "https://nodejs.org/dist/latest-v24.x/$archive" -o "$work/node.tar.xz"
    printf '%s  %s\n' "$checksum" "$work/node.tar.xz" | sha256sum --check --status
    install -d -m 755 /opt/muskswap-runtime
    tar --extract --xz --file "$work/node.tar.xz" --directory /opt/muskswap-runtime --no-same-owner
    ln -s "${archive%.tar.xz}" /opt/muskswap-runtime/node
fi
/opt/muskswap-runtime/node/bin/node --version
/usr/sbin/nginx -v
echo 'Runtime ready; existing applications have not been stopped.'
