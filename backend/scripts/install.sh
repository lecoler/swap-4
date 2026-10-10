#!/usr/bin/env bash
# 上传后在 Ubuntu 上运行；不安装软件、不停止原 Java、不修改私密配置。
set -euo pipefail
base=/opt/muskswap-backend
unit=muskswap-proxy.service
transit_unit=muskswap-transit.service
node=/opt/muskswap-runtime/node/bin/node
stage=$(realpath -- "${1:?需要上传目录}")
[[ $EUID == 0 ]] || { echo '请通过 sudo 执行。'; exit 1; }
[[ $stage == /home/ubuntu/muskswap-proxy-upload-* ]] || { echo '上传目录不匹配。'; exit 1; }
[[ -x /usr/sbin/nginx ]] || { echo '请先安装 Ubuntu nginx-core、ca-certificates、curl、logrotate。'; exit 1; }
[[ -x $node ]] && "$node" -e 'if(Number(process.versions.node.split(".")[0])<22)process.exit(1)' || {
    echo '请先在 /opt/muskswap-runtime/node 安装 Node 22+，不替换其他项目使用的全局 Node。'; exit 1;
}
for runtime in graph-auth.conf trusted-proxies.conf; do
    [[ -f /etc/muskswap-proxy/$runtime ]] || { echo "缺少服务器配置：$runtime"; exit 1; }
done
if ! systemctl is-active --quiet "$unit" && [[ -n $(ss -H -ltn 'sport = :18064') ]]; then
    echo '18064 仍被占用；请先按切换方案处理原服务。本脚本不会停止 Java。'
    exit 1
fi

install -d -m 755 "$base" "$base/releases"
install -d -o www-data -g www-data -m 750 "$base/logs" "$base/temp" "$base/temp/client" "$base/temp/proxy"
release=$(mktemp -d "$base/releases/config-XXXXXXXX")
chmod 755 "$release"
for file in nginx.conf cors.conf subgraphs.conf muskswap-proxy.service muskswap-transit.service logrotate.conf; do
    install -m 644 "$stage/$file" "$release/$file"
done
install -d -m 755 "$release/transit"
for file in server.mjs pools.mjs; do
    install -m 644 "$stage/$file" "$release/transit/$file"
    "$node" --check "$release/transit/$file"
done
# 校验输出可能涉及服务器私密配置；仅保留在本机，不回传密钥或完整配置。
check_log=$(mktemp /var/tmp/muskswap-nginx-check.XXXXXXXX)
trap 'rm -f -- "$check_log"' EXIT
if ! runuser -u www-data -- /usr/sbin/nginx -t -q -p "$base/" -c "$release/nginx.conf" >"$check_log" 2>&1; then
    echo 'Nginx 配置校验失败；尚未切换。请管理员在服务器本机检查配置。'
    exit 1
fi

old=''
if [[ -L $base/current ]]; then old=$(readlink -f "$base/current" || true); fi
declare -A was_active was_enabled
for service in "$unit" "$transit_unit"; do
    was_active[$service]=false; was_enabled[$service]=false
    systemctl is-active --quiet "$service" && was_active[$service]=true
    systemctl is-enabled --quiet "$service" 2>/dev/null && was_enabled[$service]=true
done
rollback() {
    trap - ERR
    if [[ -n $old && -d $old ]]; then
        ln -sfn "$old" "$base/current.next"
        mv -Tf "$base/current.next" "$base/current"
        install -m 644 "$old/logrotate.conf" /etc/logrotate.d/muskswap-proxy
    else
        rm -f -- "$base/current"
    fi
    for service in "$transit_unit" "$unit"; do
        if [[ -n $old && -f $old/$service ]]; then
            install -m 644 "$old/$service" "/etc/systemd/system/$service"
            systemctl daemon-reload
            if ${was_active[$service]}; then systemctl restart "$service"; else systemctl stop "$service"; fi
        else
            systemctl stop "$service" || true
        fi
        if ! ${was_enabled[$service]}; then systemctl disable "$service" >/dev/null 2>&1 || true; fi
    done
    echo '切换失败，已尝试恢复此前代理配置；原 Java 的恢复按部署文档人工操作。'
    exit 1
}
trap rollback ERR

unit_changed=true
if cmp -s "$release/$unit" "/etc/systemd/system/$unit"; then unit_changed=false; fi
install -m 644 "$release/$unit" "/etc/systemd/system/$unit"
install -m 644 "$release/$transit_unit" "/etc/systemd/system/$transit_unit"
install -m 644 "$release/logrotate.conf" /etc/logrotate.d/muskswap-proxy
ln -sfn "$release" "$base/current.next"
mv -Tf "$base/current.next" "$base/current"
systemctl daemon-reload
systemctl restart "$transit_unit"
transit_healthy=false
for attempt in 1 2 3 4 5; do
    if curl --fail --silent --max-time 2 --unix-socket /run/muskswap-transit/api.sock http://localhost/health | grep -q '"service":"muskswap-transit"'; then
        transit_healthy=true; break
    fi
    sleep 1
done
$transit_healthy
if ${was_active[$unit]} && ! $unit_changed; then systemctl reload "$unit"; else systemctl restart "$unit"; fi
healthy=false
for attempt in 1 2 3 4 5; do
    if curl --fail --silent --max-time 2 http://127.0.0.1:18064/health | grep -q '"service":"muskswap-proxy"'; then
        healthy=true
        break
    fi
    sleep 1
done
$healthy
systemctl enable "$unit" "$transit_unit" >/dev/null
trap - ERR
echo '代理配置已切换；请继续验证域名 CORS、真实 IP 限流及上游查询。'
