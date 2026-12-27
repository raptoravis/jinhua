#!/usr/bin/env bash
set -Eeuo pipefail
id="$1"
[[ "$id" =~ ^[0-9]{14}-[a-f0-9]{8}$ ]]
exec 9>/run/lock/jinhua-deploy.lock
flock -n 9
base=/opt/jinhua
next="$base/releases/$id"
backup=/var/backups/jinhua/"$id"
archive=/tmp/jinhua-"$id".tar.gz
test -s "$archive"
test ! -e "$next"
test -x "$base/bin/node"
test -s /etc/letsencrypt/live/peifeng.ccwu.cc/fullchain.pem
mkdir -m755 "$next"
mkdir -m700 "$backup"
tar xzf "$archive" -C "$next" --no-same-owner
rm -f "$archive"
cd "$next"
"$base/bin/node" --check packages/realm/server.ts
"$base/bin/node" --check packages/realm/client/play.js
"$base/bin/node" --check packages/realm/client/council.js
"$base/bin/node" --input-type=module -e "import {Campaigns} from './packages/realm/campaigns.ts'; import {createApp} from './packages/realm/server.ts';const g=new Campaigns(':memory:');const c=g.join('',0,'fast');g.tick(c.room);createApp(g,false).close();g.dispose()"
previous=$(readlink -f "$base/current" || true)
service=/etc/systemd/system/jinhua.service
config=/etc/nginx/sites-available/jinhua.conf
site=/etc/nginx/sites-enabled/jinhua.conf
boot=/etc/nginx/sites-enabled/jinhua-acme.conf
for f in "$service" "$config" "$site" "$boot" /etc/systemd/system/jinhua-backup.{timer,service}; do
  if [[ -e $f || -L $f ]];then cp -a --parents "$f" "$backup/";fi
done
if test -s /var/lib/jinhua/campaigns.sqlite; then
  python3 - "$backup" <<'PY'
import sqlite3,sys
src=sqlite3.connect('file:/var/lib/jinhua/campaigns.sqlite?mode=ro',uri=True)
db=sqlite3.connect(sys.argv[1]+'/world.sqlite')
src.backup(db)
assert db.execute('pragma integrity_check').fetchone()[0]=='ok'
PY
fi
rollback() {
  err=$?
  trap - EXIT
  set +e
  echo 'Health check failed, reverting Jinhua only.' >&2
  systemctl stop jinhua
  for f in "$site" "$boot" "$service" "$config" /etc/systemd/system/jinhua-backup.{timer,service}; do
    rm -f "$f"
    if [[ -e "$backup$f" || -L "$backup$f" ]];then cp -a "$backup$f" "$f";fi
  done
  systemctl daemon-reload
  if [[ -d $previous && $previous == /opt/jinhua/releases/* ]];then
    ln -s "$previous" "$base/.rollback-$id"
    mv -Tf "$base/.rollback-$id" "$base/current"
    systemctl restart jinhua
  elif [[ -L $base/current ]];then unlink "$base/current";fi
  nginx -t && systemctl reload nginx
  exit "$err"
}
trap rollback EXIT
install -m644 deploy/ecs/jinhua.service "$service"
install -m644 deploy/ecs/jinhua-backup.service deploy/ecs/jinhua-backup.timer /etc/systemd/system/
install -m644 deploy/ecs/nginx.conf "$config"
if [ -L "$boot" ];then unlink "$boot";fi
ln -sfn "$config" "$site"
nginx -t
ln -s "$next" "$base/.next-$id"
mv -Tf "$base/.next-$id" "$base/current"
systemctl daemon-reload
systemctl restart jinhua
curl -fsS --retry 10 --retry-all-errors --retry-delay 1 http://127.0.0.1:27754/api/health | grep -q '"ready":true'
systemctl reload nginx
curl -fsS --resolve peifeng.ccwu.cc:443:127.0.0.1 --retry 6 --retry-all-errors --retry-delay 1 https://peifeng.ccwu.cc/api/health | grep -q '"ready":true'
systemctl enable jinhua
systemctl is-active jinhua
systemctl enable --now jinhua-backup.timer
trap - EXIT
echo "Jinhua $id OK"
