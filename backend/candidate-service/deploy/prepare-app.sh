#!/usr/bin/env bash
set -euo pipefail
stage=$(realpath -- "${1:?staging directory}")
[[ $EUID == 0 && $stage == /root/muskswap-candidate-* ]]
ip -4 address | grep -q '192.168.0.104/' || { echo 'APPLICATION_HOST_MISMATCH'; exit 1; }
# Reuse the existing isolated, verified Node 24 installer; no global Node change.
bash "$stage/deploy/bootstrap-runtime.sh"
id muskcandidate >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin muskcandidate
install -d -m 755 /opt/muskswap-candidate/releases
install -d -o root -g muskcandidate -m 750 /etc/muskswap-candidate
release=/opt/muskswap-candidate/releases/${stage##*/}
install -d -m 755 "$release/dist" "$release/deploy"
install -m 644 "$stage/package.json" "$stage/package-lock.json" "$stage/schema.sql" "$release/"
install -m 644 "$stage/dist/server.mjs" "$stage/dist/verify-service.mjs" "$stage/dist/subgraphs.conf" "$release/dist/"
install -m 644 "$stage/deploy/launch.mjs" "$release/deploy/"
cd "$release"
PATH=/opt/muskswap-runtime/node/bin:$PATH npm ci --omit=dev --ignore-scripts --no-audit --no-fund
/opt/muskswap-runtime/node/bin/node --check dist/server.mjs
install -m 644 "$stage/deploy/candidate.service" /etc/systemd/system/muskswap-candidate.service
systemctl daemon-reload
echo APPLICATION_RELEASE_PREPARED
