#!/usr/bin/env bash
set -euo pipefail
if [ -f /etc/letsencrypt/live/peifeng.ccwu.cc/fullchain.pem ];then exit 0;fi
name=/etc/nginx/sites-available/jinhua-acme.conf
link=/etc/nginx/sites-enabled/jinhua-acme.conf
install -d -m755 /var/www/jinhua-acme/.well-known/acme-challenge
test ! -e /etc/nginx/sites-enabled/jinhua.conf
cat > "$name" <<'CONF'
server {
    listen 80;
    server_name peifeng.ccwu.cc;
    location ^~ /.well-known/acme-challenge/ {root /var/www/jinhua-acme; default_type text/plain;}
    location / { default_type text/plain; return 503 'Jinhua is being deployed'; }
}
server {
    listen 443 ssl;
    server_name peifeng.ccwu.cc;
    ssl_reject_handshake on;
}
CONF
if ! test -L "$link";then ln -s "$name" "$link"; fi
if ! nginx -t; then unlink "$link"; exit 1;fi
systemctl reload nginx
test -d /etc/letsencrypt/accounts/acme-v02.api.letsencrypt.org
sleep 1
curl -sS -H 'Host: peifeng.ccwu.cc' http://127.0.0.1/
echo
systemctl is-active chaying
