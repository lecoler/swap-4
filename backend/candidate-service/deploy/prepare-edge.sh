#!/usr/bin/env bash
# Project application host only; does not install DB or copy credentials.
set -euo pipefail
[[ $EUID == 0 && $(uname -m) == x86_64 ]] || { echo 'Root on Ubuntu x86_64 is required.'; exit 1; }
mode=${1:?bootstrap or tls}
stage=$(realpath -- "${2:?upload directory}")
[[ $stage == /root/muskswap-candidate-edge-* ]] || { echo 'Unexpected staging path.'; exit 1; }
[[ $mode == bootstrap || $mode == tls ]] || exit 1
site=${3:-candidate}
[[ $site == candidate || $site == fafafa ]] || exit 1
if [[ $site == fafafa ]]; then
    command -v nginx >/dev/null
    command -v certbot >/dev/null
    target=/etc/nginx/sites-available/muskswap-fafafa
    enabled=/etc/nginx/sites-enabled/muskswap-fafafa
    certificate=/etc/letsencrypt/live/fafafa.muskswap.ai/fullchain.pem
    hook=/etc/letsencrypt/renewal-hooks/deploy/muskswap-nginx
    [[ ! -e $enabled && ! -L $enabled || -L $enabled && $(readlink -f "$enabled") == "$target" ]] ||
        { echo 'Unexpected existing site link.'; exit 1; }
    if [[ $mode == bootstrap && -f $certificate ]]; then
        echo 'Certificate already exists; use the tls phase without replacing the active site.'; exit 0
    fi
    if [[ $mode == tls ]]; then
        [[ -f $certificate ]] || { echo 'Certificate required.'; exit 1; }
        [[ ! -e $hook ]] || cmp -s "$stage/renew-hook.sh" "$hook" ||
            { echo 'Existing renewal hook differs; inspect before replacing.'; exit 1; }
    fi
    install -d -m 755 /var/lib/letsencrypt/.well-known/acme-challenge
    previous=false
    linked=false
    if [[ -f $target ]]; then cp -- "$target" "$stage/fafafa-previous.conf"; previous=true; fi
    [[ ! -L $enabled ]] || linked=true
    rollback() {
        if $previous; then cp -- "$stage/fafafa-previous.conf" "$target"; else rm -f -- "$target"; fi
        if ! $linked; then rm -f -- "$enabled"; fi
        nginx -t -q && systemctl reload nginx
    }
    trap rollback ERR
    config=fafafa-bootstrap.conf
    [[ $mode != tls ]] || config=fafafa-https.conf
    install -m 644 "$stage/$config" "$target"
    if ! $linked; then ln -s "$target" "$enabled"; fi
    nginx -t -q
    if [[ $mode == tls ]]; then
        install -d -m 755 /etc/letsencrypt/renewal-hooks/deploy
        install -m 755 "$stage/renew-hook.sh" "$hook"
    fi
    systemctl reload nginx
    systemctl enable --now certbot.timer
    trap - ERR
    rm -f -- "$stage/fafafa-previous.conf"
    echo 'fafafa.muskswap.ai site configured.'
    exit 0
fi
candidate_target=/etc/nginx/sites-available/muskswap-candidate
candidate_enabled=/etc/nginx/sites-enabled/muskswap-candidate
[[ ! -e $candidate_enabled && ! -L $candidate_enabled || -L $candidate_enabled && $(readlink -f "$candidate_enabled") == "$candidate_target" ]] ||
    { echo 'Unexpected candidate site link.'; exit 1; }
candidate_linked=false
[[ ! -L $candidate_enabled ]] || candidate_linked=true
candidate_files=("$candidate_target" /etc/nginx/conf.d/muskswap-candidate-maps.conf
    /etc/muskswap-candidate-edge/candidate-request-filter.conf /etc/muskswap-candidate-edge/candidate-cors.conf
    /etc/muskswap-candidate-edge/candidate-real-ip.conf
    /etc/letsencrypt/renewal-hooks/deploy/muskswap-nginx)
candidate_previous=()
for i in "${!candidate_files[@]}"; do
    candidate_previous[i]=false
    if [[ -f ${candidate_files[i]} ]]; then
        cp -- "${candidate_files[i]}" "$stage/candidate-previous-$i.conf"
        candidate_previous[i]=true
    fi
done
rollback_candidate() {
    for i in "${!candidate_files[@]}"; do
        if "${candidate_previous[i]}"; then
            cp -- "$stage/candidate-previous-$i.conf" "${candidate_files[i]}"
        else
            rm -f -- "${candidate_files[i]}"
        fi
    done
    if ! $candidate_linked; then rm -f -- "$candidate_enabled"; fi
    if command -v nginx >/dev/null; then
        nginx -t -q && { systemctl is-active --quiet nginx && systemctl reload nginx || true; }
    fi
}
trap rollback_candidate ERR
if [[ $mode == bootstrap ]]; then
    if ! command -v nginx >/dev/null && [[ -n $(ss -H -ltn '( sport = :80 or sport = :443 or sport = :9999 )') ]]; then
        echo 'A target port is occupied; nothing installed.'; exit 1
    fi
    DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=l apt-get update -qq
    # Site updates must not replace an installed nginx.org runtime with Ubuntu nginx-core.
    packages=(certbot ca-certificates curl)
    if ! command -v nginx >/dev/null; then packages+=(nginx-core); fi
    DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=l apt-get install -y --no-install-recommends "${packages[@]}"
    install -d -m 755 /etc/muskswap-candidate-edge /var/lib/letsencrypt/.well-known/acme-challenge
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
# Refresh candidate-owned includes for TLS updates as well as first install.
install -d -m 755 /etc/muskswap-candidate-edge
install -m 644 "$stage/candidate-request-filter.conf" "$stage/candidate-cors.conf" "$stage/candidate-real-ip.conf" /etc/muskswap-candidate-edge/
install -m 644 "$stage/edge-maps.conf" /etc/nginx/conf.d/muskswap-candidate-maps.conf
nginx -t -q
systemctl enable --now nginx
systemctl reload nginx
systemctl enable --now certbot.timer
trap - ERR
for i in "${!candidate_files[@]}"; do rm -f -- "$stage/candidate-previous-$i.conf"; done
echo 'Candidate edge configured; quote application not enabled by this script.'
