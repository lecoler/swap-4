#!/usr/bin/env bash
# New candidate host only; does not install DB, copy credentials or enable quotes.
set -euo pipefail
[[ $EUID == 0 && $(uname -m) == x86_64 ]] || { echo 'Root on Ubuntu x86_64 is required.'; exit 1; }
mode=${1:?bootstrap or tls}
stage=$(realpath -- "${2:?upload directory}")
[[ $stage == /root/muskswap-candidate-edge-* ]] || { echo 'Unexpected staging path.'; exit 1; }
[[ $mode == bootstrap || $mode == tls ]] || exit 1
if [[ $mode == bootstrap ]]; then
    if ! command -v nginx >/dev/null && [[ -n $(ss -H -ltn '( sport = :80 or sport = :443 or sport = :9999 )') ]]; then
        echo 'A target port is occupied; nothing installed.'; exit 1
    fi
    DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=l apt-get update -qq
    DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=l apt-get install -y --no-install-recommends nginx-core certbot ca-certificates curl
    install -d -m 755 /etc/muskswap-candidate-edge /var/lib/letsencrypt/.well-known/acme-challenge
    install -m 644 "$stage/request-filter.conf" "$stage/cors.conf" /etc/muskswap-candidate-edge/
    install -m 644 "$stage/edge-maps.conf" /etc/nginx/conf.d/muskswap-candidate-maps.conf
    if [[ ! -f /etc/letsencrypt/live/api.muskswap.ai/fullchain.pem ]]; then
        install -m 644 "$stage/edge-bootstrap.conf" /etc/nginx/sites-available/muskswap-candidate
        ln -sfn /etc/nginx/sites-available/muskswap-candidate /etc/nginx/sites-enabled/muskswap-candidate
    fi
else
    [[ -f /etc/letsencrypt/live/api.muskswap.ai/fullchain.pem ]] || { echo 'Certificate required.'; exit 1; }
    install -m 644 "$stage/edge-https.conf" /etc/nginx/sites-available/muskswap-candidate
    ln -sfn /etc/nginx/sites-available/muskswap-candidate /etc/nginx/sites-enabled/muskswap-candidate
    install -d -m 755 /etc/letsencrypt/renewal-hooks/deploy
    install -m 755 "$stage/renew-hook.sh" /etc/letsencrypt/renewal-hooks/deploy/muskswap-nginx
fi
nginx -t -q
systemctl enable --now nginx
systemctl reload nginx
systemctl enable --now certbot.timer
echo 'Candidate edge configured; quote application not enabled by this script.'
