#!/usr/bin/env bash
# 用备份恢复。bash restore.sh 备份文件 [--with-version] [--yes]
# --with-version：平台版本也退回备份时的，那一版的镜像要还在这台机器上
cd "$(dirname "$0")" && . ./lib.sh
PARK_HOME=$PWD
FILE='' WITH_VERSION='' YES=''
for a in "$@"; do
  case $a in
    --with-version) WITH_VERSION=1 ;;
    --yes) YES=1 ;;
    *) FILE=$a ;;
  esac
done
require_env
installed || die "先安装平台，再到安装目录里运行"
case $FILE in /*) ;; ?*) [ -f "$FILE" ] || FILE="$OLDPWD/$FILE" ;; esac
[ -f "$FILE" ] || die "写上备份文件，例如 bash restore.sh backups/park-….tar"
lock
W=$(mktemp -d "$PARK_HOME/.restore.XXXXXX")
trap 'backup_clean; rm -rf "$W"' EXIT
say "核对备份"
open_backup "$FILE" "$W" || die "备份文件损坏，换一份"
mkdir "$W/files" && tar -xf "$W/files.tar" -C "$W/files"
OLD=$(cat "$W/VERSION") NOW=$(cat VERSION)
if [ -n "$WITH_VERSION" ]; then
  docker image inspect "park-server:$OLD" "park-web:$OLD" >/dev/null 2>&1 || die "这台机器上没有 $OLD 这一版的镜像"
elif [ "$OLD" != "$NOW" ] && [ "$(printf '%s\n%s\n' "$OLD" "$NOW" | sort -V | tail -1)" = "$OLD" ]; then
  die "备份是 $OLD 的，比现在的 $NOW 新，先升级再恢复"
fi
if [ -z "$YES" ]; then
  read -r -p "现在的数据会换成备份里的（$OLD）。现在的数据会先自动备份一份。输入 yes 继续：" a
  [ "$a" = yes ] || die "已取消"
fi
trap 'exit 1' INT TERM HUP
dc up -d --wait postgres redis storage >/dev/null 2>&1 || die "数据库没起来"
dc stop server >/dev/null 2>&1
if ! make_backup before-restore; then
  dc start server >/dev/null 2>&1
  die "现在的数据没备份成，没有恢复"
fi
say "恢复数据库"
if ! restore_db "$W/db.dump"; then
  dc start server >/dev/null 2>&1
  die "数据库没恢复成，原来的数据没动"
fi
say "恢复照片和附件"
restore_objects "$W/objects.tar" || die "照片没恢复成。退回恢复前的样子：bash restore.sh $BACKUP_FILE"
clear_redis
# 模型密钥是用这个口令加密的，要和数据一起换
old_env() { sed -n "s/^$1=//p" "$W/files/.env" | tail -1; }
put PARK_MODEL_KEY_SECRET "$(old_env PARK_MODEL_KEY_SECRET)"
if [ "$(old_env PARK_HOST)" = "$(get PARK_HOST)" ]; then
  rm -rf certs ca && cp -r "$W/files/certs" "$W/files/ca" . && cert_access
elif [ -f "$W/files/ca/ca.key" ]; then # 换了地址，根证书沿用，网关和电脑不用重装
  rm -rf ca && cp -r "$W/files/ca" . && make_cert "$(get PARK_HOST)"
fi
if [ -n "$WITH_VERSION" ]; then
  copy_program "$W/files"
  put PARK_VERSION "$OLD"
fi
write_configs
say "启动"
up || die "有服务没起来，用 docker compose logs server 看原因"
dc restart web emqx >/dev/null 2>&1 # 证书换过，重新读
up && check_running || die "网页入口打不开"
table_counts > "$W/now.txt"
LESS=$(fewer_rows "$W/counts.txt" "$W/now.txt")
[ -z "$LESS" ] || { echo "$LESS"; die "上面这些表比备份时少"; }
say "恢复好了，每张表都不少于备份时的行数。大家要重新登录"
