#!/usr/bin/env bash
# 升级。在新安装包解压后的目录里运行：bash upgrade.sh
# 先自动备份；新版起不来就自动退回旧版和升级前的数据
PKG=$(cd "$(dirname "$0")" && pwd)
. "$PKG/lib.sh"
PARK_HOME=${PARK_HOME:-/opt/park}
require_env
installed || die "$PARK_HOME 没装过，第一次用 install.sh"
[ "$PKG" != "$PARK_HOME" ] || die "要在新安装包解压后的目录里运行"
OLD=$(cat "$PARK_HOME/VERSION") NEW=$(cat "$PKG/VERSION")
[ "$OLD" != "$NEW" ] || die "已经是 $NEW"
[ "$(printf '%s\n%s\n' "$OLD" "$NEW" | sort -V | tail -1)" = "$NEW" ] || die "现在是 $OLD，安装包 $NEW 更旧"
lock
check_running || die "平台现在就不正常，先修好再升级"
check_package
load_images

W=$(mktemp -d "$PARK_HOME/.upgrade.XXXXXX")
BACKUP_FILE='' CHANGED='' DONE=''
finish() {
  trap '' INT TERM HUP
  set +e
  backup_clean
  if [ -z "$DONE" ] && [ -n "$CHANGED" ]; then
    echo "升级没有成功，后端的报错：" >&2
    why_failed
    say "退回 $OLD"
    dc stop server web >/dev/null 2>&1
    copy_program "$W/old"
    cp "$W/old/.env" "$PARK_HOME/.env"
    write_configs
    if dc up -d --wait postgres redis storage && open_backup "$BACKUP_FILE" "$W" && restore_db "$W/db.dump" && up && check_running; then
      say "已退回 $OLD，数据和升级前一样"
    else
      echo "自动退回也没成功。备份在 $BACKUP_FILE，按部署说明第六节处理" >&2
    fi
  elif [ -z "$DONE" ]; then
    dc start storage server >/dev/null 2>&1
    echo "没有升级，还是 $OLD" >&2
  fi
  rm -rf "$W"
}
trap finish EXIT
trap 'exit 1' INT TERM HUP

say "从 $OLD 升到 $NEW，先停后端。设备的读数会先攒着，升完再补上"
dc stop server >/dev/null 2>&1
make_backup before-upgrade || die "备份没有做完"
table_counts > "$W/before.txt"
mkdir "$W/old"
for f in $OWN_FILES .env; do [ ! -e "$PARK_HOME/$f" ] || cp -r "$PARK_HOME/$f" "$W/old/"; done

CHANGED=1
copy_program "$PKG"
put PARK_VERSION "$NEW"
write_configs
say "启动新版"
up || die "新版没起来"
check_running || die "新版的网页入口打不开"
table_counts > "$W/after.txt"
LESS=$(fewer_rows "$W/before.txt" "$W/after.txt")
[ -z "$LESS" ] || { echo "$LESS"; die "升级后这些表变少了"; }
DONE=1
say "升级好了：$NEW。原有的表一行不少。升级前的备份：$BACKUP_FILE"
