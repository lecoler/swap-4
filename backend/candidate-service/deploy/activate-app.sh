#!/usr/bin/env bash
set -euo pipefail
stage=$(realpath -- "${1:?staging directory}")
[[ $stage == /root/muskswap-candidate-* ]]
release=/opt/muskswap-candidate/releases/${stage##*/}
[[ -f $release/dist/server.mjs && -f $release/dist/compute-worker.mjs && -s $release/dist/quote-probe.json && -s /etc/muskswap-candidate/runtime.json && -s /etc/muskswap-candidate/mysql-ca.pem ]]
previous=$(readlink -f /opt/muskswap-candidate/current || true)
ln -sfn "$release" /opt/muskswap-candidate/current
systemctl restart muskswap-candidate
for i in $(seq 1 30); do
    if [[ $(curl -s --max-time 2 -o /dev/null -w '%{http_code}' \
        -H 'Content-Type: application/json' --data '{}' http://127.0.0.1:18066/v3/quote) == 400 ]]; then
        systemctl enable muskswap-candidate
        echo CANDIDATE_SERVICE_READY
        exit 0
    fi
    sleep 1
done
if [[ -n $previous && -d $previous ]]; then
    ln -sfn "$previous" /opt/muskswap-candidate/current
    systemctl restart muskswap-candidate
else
    systemctl stop muskswap-candidate
fi
echo CANDIDATE_SERVICE_NOT_READY
exit 1
