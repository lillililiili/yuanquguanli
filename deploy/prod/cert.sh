#!/usr/bin/env bash
# 重新签证书。bash cert.sh 续期；bash cert.sh 新地址 换访问地址
cd "$(dirname "$0")" && . ./lib.sh
PARK_HOME=$PWD
require_env
installed || die "在安装目录里运行，默认是 /opt/park"
lock
HOST=${1:-$(get PARK_HOST)}
[[ $HOST =~ ^[A-Za-z0-9.-]+$ ]] || die "访问地址只写 IP 或域名"
make_cert "$HOST"
put PARK_HOST "$HOST"
up || die "有服务没起来"
dc restart web emqx >/dev/null 2>&1
up && check_running || die "网页入口打不开"
say "证书换好了，地址是 $HOST，管 825 天"
