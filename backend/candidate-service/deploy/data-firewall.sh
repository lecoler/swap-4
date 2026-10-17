#!/usr/bin/env bash
set -euo pipefail
# Only these two data ports are affected; SSH and other traffic stay untouched.
iptables -N MUSKSWAP_DATA 2>/dev/null || iptables -S MUSKSWAP_DATA >/dev/null
iptables -F MUSKSWAP_DATA
iptables -A MUSKSWAP_DATA -i lo -j RETURN
iptables -A MUSKSWAP_DATA -s 192.168.0.104/32 -j RETURN
iptables -A MUSKSWAP_DATA -j REJECT
iptables -C INPUT -p tcp -m multiport --dports 3306,6379 -j MUSKSWAP_DATA 2>/dev/null || \
  iptables -I INPUT 1 -p tcp -m multiport --dports 3306,6379 -j MUSKSWAP_DATA
