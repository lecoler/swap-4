#!/usr/bin/env bash
set -euo pipefail
stage=$(realpath -- "${1:?staging directory}")
[[ $EUID == 0 && $stage == /root/muskswap-candidate-* && $(uname -m) == x86_64 ]]
ip -4 address | grep -q '192.168.0.234/' || { echo 'DATABASE_HOST_MISMATCH'; exit 1; }
if [[ ! -e /etc/muskswap-data/mysql.cnf ]] && [[ -n $(ss -H -ltn '( sport = :3306 or sport = :6379 )') ]]; then
    echo 'DATABASE_PORT_OCCUPIED'; exit 1
fi
export DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=l
apt-get update -qq
# Prevent the distro's unauthenticated default Redis instance from starting.
systemctl mask redis-server.service
apt-get install -y --no-install-recommends ca-certificates curl xz-utils gnupg libaio1 libnuma1 libtinfo5 libncurses5 python3 iptables
bash "$stage/deploy/prepare-redis.sh" --install
for account in muskmysql muskredis; do id "$account" >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin "$account"; done
install -d -m 755 /etc/muskswap-data /opt/muskswap-mysql
install -m 755 "$stage/deploy/data-firewall.sh" /etc/muskswap-data/data-firewall.sh
install -m 644 "$stage/deploy/data-firewall.service" /etc/systemd/system/muskswap-data-firewall.service
systemctl daemon-reload
systemctl enable --now muskswap-data-firewall.service
name=mysql-8.0.37-linux-glibc2.17-x86_64-minimal
base=/opt/muskswap-mysql/mysql-8.0.37
if [[ ! -x $base/bin/mysqld ]]; then
    work=$(mktemp -d /var/tmp/muskswap-mysql.XXXXXXXX)
    curl -fLsS --max-time 240 "https://cdn.mysql.com/archives/mysql-8.0/$name.tar.xz" -o "$work/mysql.tar.xz"
    curl -fLsS --max-time 30 "https://cdn.mysql.com/archives/mysql-8.0/$name.tar.xz.asc" -o "$work/mysql.asc"
    curl -fLsS --max-time 30 https://repo.mysql.com/RPM-GPG-KEY-mysql-2023 -o "$work/mysql-public.asc"
    install -d -m 700 "$work/gnupg"
    gpg --homedir "$work/gnupg" --batch --import "$work/mysql-public.asc" >/dev/null 2>&1
    gpg --homedir "$work/gnupg" --batch --status-fd=1 --verify "$work/mysql.asc" "$work/mysql.tar.xz" >"$work/signature-status" 2>"$work/signature-diagnostic"
    grep -q '^\[GNUPG:\] VALIDSIG BCA43417C3B485DD128EC6D4B7B3B788A8D3785C ' "$work/signature-status"
    install -d -m 755 "$base"
    tar -xJf "$work/mysql.tar.xz" -C "$base" --strip-components=1 --no-same-owner
    # Public verification files remain until deployment verification completes.
fi
"$base/bin/mysqld" --version | grep -q '8.0.37'
"$base/bin/mysql" --version | grep -q '8.0.37'
install -d -o muskmysql -g muskmysql -m 750 /var/lib/muskswap-mysql /var/log/muskswap-mysql
install -m 644 "$stage/deploy/mysql.cnf" /etc/muskswap-data/mysql.cnf
install -m 644 "$stage/deploy/mysql.service" /etc/systemd/system/muskswap-mysql.service
install -m 644 "$stage/deploy/redis.service" /etc/systemd/system/muskswap-redis.service
if [[ ! -d /var/lib/muskswap-mysql/mysql ]]; then
    "$base/bin/mysqld" --defaults-file=/etc/muskswap-data/mysql.cnf --initialize-insecure --user=muskmysql
fi
# Until provision-data.py sets passwords, MySQL only exposes its private Unix socket.
if [[ ! -f /etc/muskswap-data/root.cnf ]]; then
    install -d -m 755 /etc/systemd/system/muskswap-mysql.service.d
    printf '[Service]\nExecStart=\nExecStart=%s/bin/mysqld --defaults-file=/etc/muskswap-data/mysql.cnf --skip-networking\n' "$base" >/etc/systemd/system/muskswap-mysql.service.d/bootstrap.conf
fi
systemctl daemon-reload
systemctl start muskswap-mysql.service
echo DATABASE_PACKAGES_READY
