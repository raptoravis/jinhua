#!/usr/bin/env bash
set -euo pipefail
test "$(id -u)" = 0
test "$(uname -m)" = x86_64
base=/opt/jinhua
if ! id jinhua >/dev/null 2>&1; then useradd --system --user-group -s /usr/sbin/nologin -d /var/lib/jinhua jinhua; fi
test "$(getent passwd jinhua | cut -d: -f6)" = /var/lib/jinhua
install -d -m 755 "$base" "$base/releases" "$base/bin"
install -d -m 750 -o jinhua -g jinhua /var/lib/jinhua
install -d -m 700 /etc/jinhua /var/backups/jinhua
if ! test -x "$base/bin/node"; then
  tmp=$(mktemp -d /opt/jinhua/.download-XXXXXXXX)
  cd "$tmp"
  curl -fsSL --retry 3 --max-time 240 -o runtime.tar.xz 'https://nodejs.org/dist/v24.16.0/node-v24.16.0-linux-x64.tar.xz'
  echo 'd804845d34eddc21dc1092b519d643ef40b1f58ec5dec5c22b1f4bd8fabde6c9  runtime.tar.xz' | sha256sum -c -
  tar xJf runtime.tar.xz --strip-components=2 node-v24.16.0-linux-x64/bin/node
  install -m755 node "$base/bin/node"
  rm -f runtime.tar.xz node
  cd "$base"
  rmdir "$tmp"
fi
"$base/bin/node" --version
if ! test -e /etc/jinhua/app.env; then
  umask 077
  printf '%s\n' 'JINHUA_DATA=/var/lib/jinhua' 'JINHUA_PORT=27754' 'JINHUA_ORIGIN=https://peifeng.ccwu.cc' >/etc/jinhua/app.env
fi
test -s /etc/jinhua/app.env
echo 'isolated runtime ready'
