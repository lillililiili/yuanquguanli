#!/usr/bin/env bash
# 备份数据库、照片附件、密码和证书。bash backup.sh
# 自动删掉超过 PARK_BACKUP_DAYS 天（默认 14）的，至少留 3 份
cd "$(dirname "$0")" && . ./lib.sh
PARK_HOME=$PWD
require_env
installed || die "在安装目录里运行，默认是 /opt/park"
lock
trap backup_clean EXIT
trap 'exit 1' INT TERM HUP
make_backup park || die "备份没有做完，原来的数据没动"
DAYS=$(get PARK_BACKUP_DAYS)
ls -1t "$PARK_HOME"/backups/park-*.tar | tail -n +4 | while read -r f; do
  [ -z "$(find "$f" -mtime +"${DAYS:-14}")" ] || { rm -f "$f"; say "删掉旧备份 $(basename "$f")"; }
done
tool -v "$PARK_HOME/certs:/c:ro,z" --entrypoint openssl postgres:17 x509 -checkend 2592000 -noout -in /c/server.crt >/dev/null ||
  say "提醒：网页证书一个月内到期，运行 bash cert.sh"
