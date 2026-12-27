#!/usr/bin/env bash
set -euo pipefail
test "$(getent ahostsv4 peifeng.ccwu.cc | awk 'NR==1{print $1}')" = '8.153.191.157'
certbot certonly --non-interactive --keep-until-expiring --webroot -w /var/www/jinhua-acme --cert-name peifeng.ccwu.cc -d peifeng.ccwu.cc --deploy-hook 'nginx -t && systemctl reload nginx'
openssl x509 -in /etc/letsencrypt/live/peifeng.ccwu.cc/cert.pem -noout -dates -subject
