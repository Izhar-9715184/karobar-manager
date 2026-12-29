set -e
cd "$(dirname "$0")"
BIN=$(ls -d /usr/lib/postgresql/*/bin); D=$(mktemp -d); chown postgres "$D"
echo pw > /tmp/pwf; chmod 644 /tmp/pwf
su postgres -c "$BIN/initdb -D $D/db -U postgres --pwfile=/tmp/pwf -A md5 >/dev/null && $BIN/pg_ctl -D $D/db -o '-p 5432 -k /tmp' -l $D/log start >/dev/null"
export PGPASSWORD=pw
psql -h 127.0.0.1 -U postgres -qc "create database kb"
psql -h 127.0.0.1 -U postgres -d kb -v ON_ERROR_STOP=1 -q -f stub.sql -f ../database/setup.sql
printf 'db-uri="postgres://authenticator:pw@127.0.0.1:5432/kb"\ndb-schemas="public"\ndb-anon-role="anon"\njwt-secret="local-test-secret-local-test-secret-123"\nserver-port=3999\n' > /tmp/pr.conf
/tmp/prd/postgrest /tmp/pr.conf >/tmp/pr.log 2>&1 & P1=$!
python3 server.py & P2=$!
sleep 3
python3 e2e.py || true
kill $P1 $P2; su postgres -c "$BIN/pg_ctl -D $D/db stop >/dev/null"
