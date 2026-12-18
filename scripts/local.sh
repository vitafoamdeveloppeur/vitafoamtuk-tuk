#!/bin/bash
# Test sur ce PC : base MariaDB dans Docker (tuktuk-essai-db, données conservées) et application sur http://127.0.0.1:3002
set -e
cd "$(dirname "$0")/.."
val() { grep "^$1=" .env.local | cut -d= -f2-; }
if docker container inspect tuktuk-essai-db >/dev/null 2>&1; then docker start tuktuk-essai-db >/dev/null
else
  MARIADB_PASSWORD="$(val DB_PASSWORD)" docker run -d --name tuktuk-essai-db -p "127.0.0.1:$(val DB_PORT):3306" -v tuktuk-essai-data:/var/lib/mysql \
    -e MARIADB_RANDOM_ROOT_PASSWORD=1 -e MARIADB_USER="$(val DB_USER)" -e MARIADB_PASSWORD -e MARIADB_DATABASE="$(val DB_NAME)" mariadb:11 >/dev/null
fi
echo "Démarrage de la base…"
for _ in $(seq 60); do
  docker exec tuktuk-essai-db sh -c 'mariadb -h127.0.0.1 -u"$MARIADB_USER" -p"$MARIADB_PASSWORD" "$MARIADB_DATABASE" -e "SELECT 1"' >/dev/null 2>&1 && exec node --env-file=.env.local backend/server.js
  sleep 1
done
echo "La base ne répond pas : docker logs tuktuk-essai-db" >&2; exit 1
