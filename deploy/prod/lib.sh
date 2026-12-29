# 几个脚本共用的函数。用 bash 运行，要 root。
set -Eeuo pipefail
umask 077
PROJECT_VOLUMES="pgdata redis objects emqx"
OWN_FILES="compose.yml emqx VERSION lib.sh install.sh backup.sh restore.sh upgrade.sh cert.sh 部署说明.md"

say() { echo "[$(date +%H:%M:%S)] $*"; }
die() { echo "没成功：$*" >&2; exit 1; }

require_env() {
  [ "$(id -u)" = 0 ] || die "要用 root 运行，前面加 sudo"
  command -v docker >/dev/null || die "没有装 Docker，见部署说明第一节"
  docker info >/dev/null 2>&1 || die "Docker 没有启动，运行 systemctl start docker"
  docker compose version >/dev/null 2>&1 || die "没有 docker compose 插件，见部署说明第一节"
  [ "$(uname -m)" = x86_64 ] || die "这个安装包只能装在 x86_64 的机器上"
}

# 同一时间只让一个脚本动这套平台
lock() {
  exec 9>"$PARK_HOME/.lock"
  flock -n 9 || die "另一个安装、备份、恢复或升级还在进行，等它结束"
}

dc() { docker compose --progress quiet --project-directory "$PARK_HOME" -f "$PARK_HOME/compose.yml" --env-file "$PARK_HOME/.env" "$@"; }
get() { sed -n "s/^$1=//p" "$PARK_HOME/.env" | tail -1; }
put() { # 改 .env 里的一项，没有就加上
  local tmp="$PARK_HOME/.env.tmp"
  grep -v "^$1=" "$PARK_HOME/.env" > "$tmp" || true
  echo "$1=$2" >> "$tmp"
  mv "$tmp" "$PARK_HOME/.env"
}
project() { get COMPOSE_PROJECT_NAME; }
random() { local s; s=$(head -c 1024 /dev/urandom | base64 -w0 | tr -d '+/=\n'); echo "${s:0:$1}"; }
installed() { [ -f "$PARK_HOME/.env" ] && [ -f "$PARK_HOME/VERSION" ]; }

# 核对安装包里每个文件的 SHA-256
check_package() {
  [ -f "$PKG/SHA256SUMS" ] && [ -f "$PKG/images.tar" ] || die "要在解压后的安装包目录里运行"
  say "核对安装包"
  (cd "$PKG" && sha256sum --quiet -c SHA256SUMS) || die "安装包有文件损坏，重新拷贝一份"
}

load_images() {
  say "载入镜像，要几分钟"
  docker load -q -i "$PKG/images.tar" >/dev/null
}

copy_program() { # 程序文件换成 $1 里的，不动密码、证书和数据
  local f
  for f in $OWN_FILES; do
    [ -e "$1/$f" ] || continue
    rm -rf "${PARK_HOME:?}/$f"
    cp -r "$1/$f" "$PARK_HOME/$f"
  done
  chmod 755 "$PARK_HOME/emqx"
  chmod 644 "$PARK_HOME/emqx/emqx.conf"
}

# 用现在的密码生成对象存储和视频服务的配置
write_configs() {
  mkdir -p "$PARK_HOME/storage" "$PARK_HOME/zlm"
  cat > "$PARK_HOME/storage/s3.json" <<J
{"identities":[{"name":"park","credentials":[{"accessKey":"park","secretKey":"$(get PARK_S3_SECRET_KEY)"}],"actions":["Admin","Read","Write","List"]}]}
J
  cat > "$PARK_HOME/zlm/config.ini" <<J
[api]
apiDebug=0
secret=$(get PARK_VIDEO_SECRET)
defaultSnap=
[hook]
enable=1
on_play=http://server:8080/api/v1/video/hooks/play
on_flow_report=http://server:8080/api/v1/video/hooks/stop
timeoutSec=3
[protocol]
enable_hls=0
enable_ts=0
[general]
flowThreshold=0
J
  # 上一级目录只有 root 能进，这里放开是给容器里的普通用户读
  chmod 755 "$PARK_HOME/storage" "$PARK_HOME/zlm"
  chmod 644 "$PARK_HOME/storage/s3.json" "$PARK_HOME/zlm/config.ini"
}

tool() { docker run --rm --network none --log-driver none "$@"; } # 借数据库镜像里的 openssl 和 tar 用

# 给访问地址签一张证书。第一次运行时先建平台自己的根证书
make_cert() {
  local host=$1 san
  if [[ $host =~ ^[0-9.]+$ ]]; then san="IP:$host"; else san="DNS:$host"; fi
  mkdir -p "$PARK_HOME/certs" "$PARK_HOME/ca"
  tool -v "$PARK_HOME/certs:/certs:z" -v "$PARK_HOME/ca:/ca:z" -e HOST="$host" -e SAN="$san" --entrypoint bash postgres:17 -ec '
    if [ ! -f /ca/ca.key ]; then
      openssl req -x509 -newkey rsa:3072 -nodes -days 7300 -keyout /ca/ca.key -out /ca/ca.crt -subj "/CN=Park Platform CA" \
        -addext basicConstraints=critical,CA:TRUE -addext keyUsage=critical,keyCertSign,cRLSign
    fi
    openssl req -newkey rsa:2048 -nodes -keyout /certs/server.key.new -out /tmp/s.csr -subj "/CN=$HOST"
    printf "subjectAltName=%s\nextendedKeyUsage=serverAuth\nbasicConstraints=CA:FALSE\n" "$SAN" > /tmp/ext
    openssl x509 -req -in /tmp/s.csr -CA /ca/ca.crt -CAkey /ca/ca.key -CAcreateserial -days 825 -extfile /tmp/ext -out /certs/server.crt.new
    mv /certs/server.key.new /certs/server.key; mv /certs/server.crt.new /certs/server.crt; cp /ca/ca.crt /certs/ca.crt
  ' 2>/dev/null || die "证书没有生成"
  cert_access
}
cert_access() { # EMQX 用 1000 号用户读
  chown -R 1000:1000 "$PARK_HOME/certs"
  chmod 755 "$PARK_HOME/certs"
  chmod 644 "$PARK_HOME"/certs/*.crt
  chmod 600 "$PARK_HOME/certs/server.key"
}

up() { dc up -d --wait --wait-timeout 420 --remove-orphans; }

# 从网页入口走一遍：入口、后端都通才算好
check_running() {
  dc exec -T web wget -qO- --no-check-certificate https://127.0.0.1/api/v1/health 2>/dev/null | grep -q '"UP"'
}

psql_park() { dc exec -T -e PGOPTIONS='-c client_min_messages=warning' postgres psql -U park -d "${1:-park}" -v ON_ERROR_STOP=1 -qAt; }

why_failed() { dc logs --no-log-prefix --tail 400 server 2>/dev/null | grep -E ' ERROR |Caused by|^Message|ERROR:' | cut -c1-240 | tail -8 >&2 || true; } # 后端为什么没起来

# 每张表有多少行，一行一张表
table_counts() {
  psql_park "${1:-park}" <<'Q'
SELECT c.relname || ' ' || (xpath('/row/n/text()', query_to_xml(format('SELECT count(*) AS n FROM public.%I', c.relname), false, true, '')))[1]
FROM pg_class c JOIN pg_namespace s ON s.oid = c.relnamespace
WHERE s.nspname = 'public' AND c.relkind IN ('r','p') AND NOT c.relispartition AND c.relname <> 'flyway_schema_history' ORDER BY 1;
Q
}
# 哪些表变少了。$1 以前的清单，$2 现在的清单
fewer_rows() { awk 'NR==FNR{old[$1]=$2;next} {now[$1]=$2} END{for(t in old) if(now[t]+0<old[t]+0) print t": "old[t]" -> "(t in now?now[t]:"没有这张表")}' "$1" "$2"; }

# 做一份备份，路径写进 BACKUP_FILE。$1 是文件名开头
BACKUP_WORK=''
make_backup() {
  local ok=0
  backup_steps "$1" || ok=1
  backup_clean
  return $ok
}
backup_clean() { # 不管成不成，都把存储重新开起来，临时文件删掉
  [ -n "$BACKUP_WORK" ] || return 0
  dc start storage >/dev/null 2>&1 || true
  rm -rf "$BACKUP_WORK"
  BACKUP_WORK=''
}
backup_steps() {
  local dir="$PARK_HOME/backups" name need free p work
  p=$(project)
  mkdir -p "$dir"
# 照片原样打包，数据库压缩后按四分之一算；打包时要临时放两份
  need=$(tool -v "${p}_objects:/o:ro" -v "${p}_pgdata:/d:ro" --entrypoint du postgres:17 -sk /o /d | awk '{n += $2 == "/d" ? $1 / 4 : $1} END{printf "%d", n * 2 + 102400}')
  free=$(df -Pk "$dir" | awk 'NR==2{print $4}')
  if [ "$free" -le "$need" ]; then
    echo "磁盘不够：备份大约要 $((need / 1024)) MB，还剩 $((free / 1024)) MB" >&2
    return 1
  fi
  name="$1-$(cat "$PARK_HOME/VERSION")-$(date +%Y%m%d-%H%M%S)"
  work=$(mktemp -d "$dir/.doing.XXXXXX") || return 1
  BACKUP_WORK=$work
  say "备份数据库"
  dc exec -T postgres pg_dump -U park -d park -Fc > "$work/db.dump" || return 1
  dc exec -T postgres pg_restore -l < "$work/db.dump" > /dev/null || return 1
  table_counts > "$work/counts.txt" || return 1
  say "备份照片和附件，约一分钟传不了照片"
  dc stop storage >/dev/null 2>&1 || return 1
  tool -v "${p}_objects:/o:ro" --entrypoint tar postgres:17 -C /o --numeric-owner -cf - . > "$work/objects.tar" || return 1
  dc up -d --wait --no-recreate storage >/dev/null 2>&1 || return 1
  (cd "$PARK_HOME" && tar -cf "$work/files.tar" .env certs ca $(for f in $OWN_FILES; do [ ! -e "$f" ] || echo "$f"; done)) || return 1
  cp "$PARK_HOME/VERSION" "$work/VERSION" || return 1
  (cd "$work" && sha256sum VERSION db.dump objects.tar files.tar counts.txt > SHA256SUMS &&
    tar -cf all.tar SHA256SUMS VERSION counts.txt db.dump objects.tar files.tar) || return 1
  mv "$work/all.tar" "$dir/$name.tar" || return 1
  BACKUP_FILE="$dir/$name.tar"
  say "备份好了：$BACKUP_FILE，$(du -h "$BACKUP_FILE" | cut -f1)"
}

# 解开备份并核对，放到 $2
open_backup() {
  tar -xf "$1" -C "$2" 2>/dev/null && (cd "$2" && sha256sum --quiet -c SHA256SUMS)
}

# 先恢复到新库，成功了再换名，中途失败原来的数据还在
restore_db() {
  psql_park postgres <<< 'DROP DATABASE IF EXISTS park_new WITH (FORCE); CREATE DATABASE park_new;' || return 1
  dc exec -T postgres pg_restore -U park -d park_new --no-owner --exit-on-error < "$1" || return 1
  psql_park postgres <<< 'DROP DATABASE IF EXISTS park WITH (FORCE); ALTER DATABASE park_new RENAME TO park;' || return 1
}
restore_objects() {
  dc stop storage >/dev/null 2>&1 || return 1
  tool -i -v "$(project)_objects:/o" --entrypoint bash postgres:17 -ec '
    rm -rf /o/.new; mkdir /o/.new; tar -C /o/.new --numeric-owner -xf -
    find /o -mindepth 1 -maxdepth 1 ! -name .new -exec rm -rf {} +
    find /o/.new -mindepth 1 -maxdepth 1 -exec mv -t /o {} +; rmdir /o/.new; chown --reference=/o /o' < "$1" || return 1
}
# 登录状态和防重复记录不跟着备份走，大家重新登录
clear_redis() { dc exec -T redis redis-cli FLUSHALL >/dev/null; }
