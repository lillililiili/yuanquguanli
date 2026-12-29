#!/usr/bin/env bash
# 第一次安装。bash install.sh 访问地址
# 可以先设：PARK_HOME 装在哪（默认 /opt/park），PARK_HTTP_PORT、PARK_HTTPS_PORT、PARK_MQTTS_PORT 端口
PKG=$(cd "$(dirname "$0")" && pwd)
. "$PKG/lib.sh"
PARK_HOME=${PARK_HOME:-/opt/park}
HOST=${1:-}
require_env
[ -n "$HOST" ] || die "写上访问地址，例如 bash install.sh 10.1.2.3 或 bash install.sh park.example.cn"
[[ $HOST =~ ^[A-Za-z0-9.-]+$ ]] || die "访问地址只写 IP 或域名，不带 https:// 和端口"
installed && die "$PARK_HOME 已经装过，升级用 upgrade.sh"
[ -z "$(ls -A "$PARK_HOME" 2>/dev/null)" ] || die "$PARK_HOME 不是空目录"
NAME=${COMPOSE_PROJECT_NAME:-park}
for v in $PROJECT_VOLUMES; do
  ! docker volume inspect "${NAME}_$v" >/dev/null 2>&1 || die "发现以前留下的数据 ${NAME}_$v，先确认还要不要"
done
HTTP=${PARK_HTTP_PORT:-80} HTTPS=${PARK_HTTPS_PORT:-443} MQTTS=${PARK_MQTTS_PORT:-8883}
for p in "$HTTP" "$HTTPS" "$MQTTS" 1883; do
  ! (exec 3<>"/dev/tcp/127.0.0.1/$p") 2>/dev/null || die "端口 $p 已经被别的程序用了"
done
mkdir -p "$PARK_HOME"
[ "$(df -Pk "$PARK_HOME" | awk 'NR==2{print $4}')" -gt 20000000 ] || die "磁盘剩余不到 20 GB"
[ "$(awk '/MemTotal/{print $2}' /proc/meminfo)" -gt 7000000 ] || say "提醒：内存不到 8 GB，可能会慢"
lock
check_package
load_images

DONE=
cleanup() {
  [ -n "$DONE" ] && return
  echo "安装没有完成，后端的报错：" >&2
  why_failed
  dc down -v >/dev/null 2>&1 || true
  rm -rf "${PARK_HOME:?}"
  echo "这次装的东西已经清掉，改好后重新运行" >&2
}
trap cleanup EXIT
trap 'exit 1' INT TERM HUP

copy_program "$PKG"
ADMIN=$(random 14)
cat > "$PARK_HOME/.env" <<V
# 安装时随机生成，只留在这台机器上。备份文件里也有一份
COMPOSE_PROJECT_NAME=$NAME
PARK_VERSION=$(cat "$PKG/VERSION")
PARK_HOST=$HOST
PARK_HTTP_PORT=$HTTP
PARK_HTTPS_PORT=$HTTPS
PARK_MQTTS_PORT=$MQTTS
PARK_MQTT_PLAIN=127.0.0.1:1883
PARK_JAVA_OPTS=-Xmx2g
PARK_DB_PASSWORD=$(random 32)
PARK_REDIS_PASSWORD=$(random 32)
PARK_S3_SECRET_KEY=$(random 32)
PARK_MQTT_PASSWORD=$(random 32)
PARK_VIDEO_SECRET=$(random 32)
PARK_EMQX_COOKIE=$(random 32)
PARK_MODEL_KEY_SECRET=$(random 32)
V
write_configs
make_cert "$HOST"
say "启动"
PARK_ADMIN_PASSWORD=$ADMIN up || die "有服务没起来"
check_running || die "网页入口打不开"

URL="https://$HOST"; [ "$HTTPS" = 443 ] || URL="$URL:$HTTPS"
cat > "$PARK_HOME/初始密码.txt" <<V
地址      $URL
账号      admin
初始密码  $ADMIN
第一次登录要改密码。改完就把这个文件删掉。
V
# 每天 2 点半自动备份
if [ -d /etc/cron.d ]; then
  echo "30 2 * * * root bash $PARK_HOME/backup.sh >> $PARK_HOME/backups/backup.log 2>&1" > "/etc/cron.d/$NAME-backup"
  chmod 644 "/etc/cron.d/$NAME-backup"
  mkdir -p "$PARK_HOME/backups"
else
  say "提醒：这台机器没有 cron，自动备份没设上，见部署说明第四节"
fi
DONE=1
say "装好了，版本 $(cat "$PARK_HOME/VERSION")"
echo
cat "$PARK_HOME/初始密码.txt"
