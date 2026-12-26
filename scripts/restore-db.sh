#!/usr/bin/env bash
set -euo pipefail

# HaruKaizen — PostgreSQL Disaster-Recovery Restore Script
# Ripristina in modo sicuro un backup .sql.gz o .sql verificando integrità,
# creando uno snapshot di sicurezza pre-restore e controllando il conteggio utenti post-restore.

BACKUP_FILE=""
BACKUP_DIR="${BACKUP_DIR:-/backups}"
CONTAINER_NAME=""
DATABASE_URL_ARG="${DATABASE_URL:-}"
TARGET_DB=""
PG_USER="${POSTGRES_USER:-harukaizen}"
USE_LATEST=0
LIST_ONLY=0
DRY_RUN=0
ASSUME_YES=0

usage() {
  cat <<'EOF'
Uso: scripts/restore-db.sh [opzioni]

Opzioni:
  --file <path>          Percorso del backup (.sql.gz o .sql)
  --latest               Seleziona automaticamente il backup più recente in --backup-dir
  --list                 Elenca i backup disponibili in --backup-dir ed esce
  --backup-dir <dir>     Directory dei backup (default: $BACKUP_DIR o /backups)
  --container <name>     Container Docker PostgreSQL target (es. harukaizen-postgres-prod)
  --db <name>            Nome database target quando si usa --container (default: $POSTGRES_DB o harukaizen_db)
  --database-url <url>   Connection string PostgreSQL diretta (alternativa a --container)
  --dry-run              Verifica il file di backup e stampa le azioni senza modificare il DB
  --yes                  Salta la conferma interattiva
  -h, --help             Mostra questa guida
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --file)
      BACKUP_FILE="${2:-}"
      shift 2
      ;;
    --latest)
      USE_LATEST=1
      shift
      ;;
    --list)
      LIST_ONLY=1
      shift
      ;;
    --backup-dir)
      BACKUP_DIR="${2:-}"
      shift 2
      ;;
    --container)
      CONTAINER_NAME="${2:-}"
      shift 2
      ;;
    --db)
      TARGET_DB="${2:-}"
      shift 2
      ;;
    --database-url)
      DATABASE_URL_ARG="${2:-}"
      shift 2
      ;;
    --dry-run)
      DRY_RUN=1
      shift
      ;;
    --yes)
      ASSUME_YES=1
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "Opzione non riconosciuta: $1" >&2
      usage >&2
      exit 1
      ;;
  esac
done

if [[ "$LIST_ONLY" -eq 1 ]]; then
  if [[ ! -d "$BACKUP_DIR" ]]; then
    echo "Directory backup non trovata: $BACKUP_DIR" >&2
    exit 1
  fi
  ls -lht "$BACKUP_DIR"/*.sql* 2>/dev/null || echo "Nessun file backup (.sql / .sql.gz) trovato in $BACKUP_DIR"
  exit 0
fi

if [[ "$USE_LATEST" -eq 1 ]]; then
  if [[ ! -d "$BACKUP_DIR" ]]; then
    echo "Directory backup non trovata: $BACKUP_DIR" >&2
    exit 1
  fi
  BACKUP_FILE="$(ls -1t "$BACKUP_DIR"/*.sql.gz "$BACKUP_DIR"/*.sql 2>/dev/null | head -n 1 || true)"
fi

if [[ -z "$BACKUP_FILE" ]]; then
  echo "Errore: specifica --file <path> oppure --latest." >&2
  usage >&2
  exit 1
fi

if [[ ! -f "$BACKUP_FILE" ]]; then
  echo "Errore: file backup non trovato: $BACKUP_FILE" >&2
  exit 1
fi

IS_GZIP=0
if [[ "$BACKUP_FILE" == *.gz ]]; then
  IS_GZIP=1
  echo "[Restore] Verifica integrità archivio gzip: $BACKUP_FILE"
  gzip -t "$BACKUP_FILE"
fi

if [[ -z "$TARGET_DB" ]]; then
  TARGET_DB="${POSTGRES_DB:-harukaizen_db}"
fi

if [[ "$DRY_RUN" -eq 1 ]]; then
  echo "[DRY-RUN] Backup valido: $BACKUP_FILE (gzip=$IS_GZIP)"
  if [[ -n "$CONTAINER_NAME" ]]; then
    echo "[DRY-RUN] Target Docker container=$CONTAINER_NAME db=$TARGET_DB user=$PG_USER"
  elif [[ -n "$DATABASE_URL_ARG" ]]; then
    echo "[DRY-RUN] Target DATABASE_URL configurato (credenziali omesse)"
  else
    echo "[DRY-RUN] Attenzione: nessun --container o --database-url specificato."
  fi
  exit 0
fi

if [[ -z "$CONTAINER_NAME" && -z "$DATABASE_URL_ARG" ]]; then
  echo "Errore: specifica --container <name> oppure --database-url <url>." >&2
  exit 1
fi

if [[ "$ASSUME_YES" -ne 1 ]]; then
  read -r -p "Procedere con il ripristino di '$BACKUP_FILE' su '$TARGET_DB'? [y/N] " confirm
  if [[ "$confirm" != "y" && "$confirm" != "Y" ]]; then
    echo "[Restore] Operazione annullata."
    exit 0
  fi
fi

SAFETY_TIMESTAMP="$(date +%Y%m%d_%H%M%S)"
SAFETY_DIR="$(dirname "$BACKUP_FILE")"
if [[ ! -w "$SAFETY_DIR" ]]; then
  SAFETY_DIR="/tmp"
fi
SAFETY_BACKUP="${SAFETY_DIR}/pre_restore_safety_${SAFETY_TIMESTAMP}.sql.gz"

run_psql_cmd() {
  local sql_flags=("$@")
  if [[ -n "$CONTAINER_NAME" ]]; then
    docker exec -i "$CONTAINER_NAME" psql -U "$PG_USER" -d "$TARGET_DB" -v ON_ERROR_STOP=1 "${sql_flags[@]}"
  else
    psql "$DATABASE_URL_ARG" -v ON_ERROR_STOP=1 "${sql_flags[@]}"
  fi
}

echo "[Restore] Creazione backup di sicurezza pre-restore in: $SAFETY_BACKUP"
if [[ -n "$CONTAINER_NAME" ]]; then
  docker exec "$CONTAINER_NAME" pg_dump --clean --if-exists -U "$PG_USER" -d "$TARGET_DB" | gzip > "$SAFETY_BACKUP"
else
  pg_dump --clean --if-exists "$DATABASE_URL_ARG" | gzip > "$SAFETY_BACKUP"
fi

echo "[Restore] Ripristino schema e dati da: $BACKUP_FILE"
run_psql_cmd -c "DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;"
if [[ "$IS_GZIP" -eq 1 ]]; then
  gzip -dc "$BACKUP_FILE" | run_psql_cmd
else
  run_psql_cmd < "$BACKUP_FILE"
fi

USER_COUNT="$(run_psql_cmd -At -c "SELECT COUNT(*) FROM users;")"
echo "[Restore] Completato con successo. Utenti presenti in 'users': ${USER_COUNT}"
echo "[Restore] Snapshot di sicurezza conservato in: ${SAFETY_BACKUP}"
