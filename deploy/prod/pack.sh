#!/usr/bin/env bash
# 出离线安装包。在开发机上、仓库根目录运行：bash deploy/prod/pack.sh [版本号]
# 要 JDK 21、Node、Python 3.9、Docker。做好的包在 dist-release/
set -Eeuo pipefail
cd "$(dirname "$0")/../.."
HERE=deploy/prod
[ -z "$(git status --porcelain)" ] || { echo "有没提交的改动，先提交再打包" >&2; exit 1; }
VERSION=${1:-$(date +%Y.%m.%d.%H%M)}
[[ $VERSION =~ ^[0-9][0-9A-Za-z.-]*$ ]] || { echo "版本号用数字开头，只用数字、字母、点、短横线" >&2; exit 1; }
OUT=$PWD/dist-release
W=$(mktemp -d)
trap 'rm -rf "$W"' EXIT
mkdir -p "$OUT" "$W/pkg"

echo "== 前端"
npm ci --no-audit --no-fund
npm test
npm run build
echo "== 后端"
(cd server && if [ -n "${SKIP_SERVER_TESTS:-}" ]; then ./mvnw -q -DskipTests clean package; else ./mvnw -q clean verify; fi)

echo "== 镜像"
cp -r "$HERE/server" "$HERE/web" "$W/"
cp -r dist "$W/web/dist"
# 开发用的假数据、本机配置、过闸模拟器不进正式包
python3 "$HERE/strip_jar.py" server/target/park-server.jar "$W/server/park-server.jar"
docker build -q --platform linux/amd64 -t "park-server:$VERSION" "$W/server"
docker build -q --platform linux/amd64 -t "park-web:$VERSION" "$W/web"
ZLM=zlmediakit/zlmediakit@sha256:1616734c83558cea0c6fd756e5fb400325c0a5efb904592bbf70b494f90993c9
docker image inspect "$ZLM" >/dev/null 2>&1 || docker pull -q --platform linux/amd64 "$ZLM"
docker tag "$ZLM" park-zlmediakit:1616734c
grep -oE '\$\{[A-Z0-9_]+:\?' "$HERE/compose.yml" | sed -E 's/..([A-Z0-9_]+).*/\1=x/; s/^PARK_VERSION=x/PARK_VERSION='"$VERSION/" | sort -u > "$W/env"
IMAGES=$(docker compose -f "$HERE/compose.yml" --env-file "$W/env" config --images | sort -u)
for i in $IMAGES; do docker image inspect "$i" >/dev/null 2>&1 || docker pull -q --platform linux/amd64 "$i"; done
docker save --platform linux/amd64 -o "$W/pkg/images.tar" $IMAGES

echo "== 安装包"
for f in compose.yml emqx lib.sh install.sh backup.sh restore.sh upgrade.sh cert.sh; do cp -r "$HERE/$f" "$W/pkg/"; done
cp docs/06_部署说明.md "$W/pkg/部署说明.md"
echo "$VERSION" > "$W/pkg/VERSION"
{ echo "提交 $(git rev-parse HEAD)"; echo "镜像"; echo "$IMAGES"; } > "$W/pkg/内容清单.txt"
python3 tools/checks/check_release_zip.py pack "$W/pkg" -o "$OUT/park-$VERSION.zip"
python3 tools/checks/check_release_zip.py verify "$OUT/park-$VERSION.zip" --require install.sh upgrade.sh backup.sh restore.sh compose.yml images.tar 部署说明.md VERSION
(cd "$OUT" && sha256sum "park-$VERSION.zip" | tee "park-$VERSION.zip.sha256")
