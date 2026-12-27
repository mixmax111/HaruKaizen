#!/usr/bin/env bash
set -euo pipefail
umask 077

# HaruKaizen — Production GHCR Smoke Test & Disaster-Recovery Drill
# Verifies anonymous GHCR pulls, container health, Caddy routing,
# admin auth/diagnostics, 2FA TOTP flow, and a live PostgreSQL backup/restore drill.

usage() {
  cat <<'EOF'
Usage: scripts/smoke-prod.sh [image-tag]

Arguments:
  image-tag              GHCR image tag to verify (default: v1.0.0-rc2)

Optional environment overrides (defaults use safe non-colliding loopback ports):
  CADDY_HTTP_PORT        Host HTTP port for Caddy (default: 18080)
  CADDY_HTTPS_PORT       Host HTTPS port for Caddy (default: 18443)
  WEB_PORT               Host port for Web container (default: 13000)
  API_PORT               Host port for API container (default: 18002)
  HEALTH_TIMEOUT_SECONDS Timeout waiting for healthy containers (default: 150)
  BACKUP_TIMEOUT_SECONDS Timeout waiting for initial daemon backup (default: 60)
EOF
}

if [[ "${1:-}" == "-h" || "${1:-}" == "--help" ]]; then
  usage
  exit 0
fi

if [[ $# -gt 1 ]]; then
  echo "ERROR: Too many arguments." >&2
  usage >&2
  exit 1
fi

IMAGE_TAG="${1:-v1.0.0-rc2}"
if [[ ! "$IMAGE_TAG" =~ ^[A-Za-z0-9._-]+$ ]]; then
  echo "ERROR: Invalid image tag '${IMAGE_TAG}'." >&2
  exit 1
fi

CADDY_HTTP_PORT="${CADDY_HTTP_PORT:-18080}"
CADDY_HTTPS_PORT="${CADDY_HTTPS_PORT:-18443}"
WEB_PORT="${WEB_PORT:-13000}"
API_PORT="${API_PORT:-18002}"
HEALTH_TIMEOUT_SECONDS="${HEALTH_TIMEOUT_SECONDS:-150}"
BACKUP_TIMEOUT_SECONDS="${BACKUP_TIMEOUT_SECONDS:-60}"

validate_port() {
  local name="$1"
  local val="$2"
  if [[ ! "$val" =~ ^[0-9]+$ ]] || (( val < 1 || val > 65535 )); then
    echo "ERROR: Invalid port for ${name}: '${val}'." >&2
    exit 1
  fi
}

validate_positive_int() {
  local name="$1"
  local val="$2"
  if [[ ! "$val" =~ ^[0-9]+$ ]] || (( val < 1 )); then
    echo "ERROR: Invalid positive integer for ${name}: '${val}'." >&2
    exit 1
  fi
}

validate_port "CADDY_HTTP_PORT" "$CADDY_HTTP_PORT"
validate_port "CADDY_HTTPS_PORT" "$CADDY_HTTPS_PORT"
validate_port "WEB_PORT" "$WEB_PORT"
validate_port "API_PORT" "$API_PORT"
validate_positive_int "HEALTH_TIMEOUT_SECONDS" "$HEALTH_TIMEOUT_SECONDS"
validate_positive_int "BACKUP_TIMEOUT_SECONDS" "$BACKUP_TIMEOUT_SECONDS"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
COMPOSE_FILE="${PROJECT_ROOT}/docker-compose.prod.yml"
ENV_EXAMPLE="${PROJECT_ROOT}/.env.prod.example"
RESTORE_SCRIPT="${PROJECT_ROOT}/scripts/restore-db.sh"
COMPOSE_PROJECT="harukaizen-smoke"
GHCR_OWNER="mixmax111"

for cmd in docker openssl curl node gzip grep awk mktemp tr; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "ERROR: Required command not found: ${cmd}" >&2
    exit 1
  fi
done

for req_file in "$COMPOSE_FILE" "$ENV_EXAMPLE" "$RESTORE_SCRIPT"; do
  if [[ ! -f "$req_file" ]]; then
    echo "ERROR: Required file not found: ${req_file}" >&2
    exit 1
  fi
done

TMP_DIR=""
ENV_FILE=""
POSTGRES_PASSWORD=""
REDIS_PASSWORD=""
JWT_SECRET=""
JWT_REFRESH_SECRET=""
ENCRYPTION_KEY=""
ALTCHA_HMAC_KEY=""
SEED_ADMIN_PASSWORD=""
TEST_USER_PASSWORD=""
SENTINEL_PASSWORD=""

cleanup() {
  local exit_code=$?
  set +e
  if [[ -n "$ENV_FILE" && -f "$ENV_FILE" ]]; then
    docker compose -p "$COMPOSE_PROJECT" --env-file "$ENV_FILE" -f "$COMPOSE_FILE" --profile proxy down -v --remove-orphans >/dev/null 2>&1 || true
  fi
  if [[ -n "$TMP_DIR" && -d "$TMP_DIR" ]]; then
    rm -rf "$TMP_DIR"
  fi
  exit "$exit_code"
}

trap 'exit 130' INT
trap 'exit 143' TERM
trap cleanup EXIT

TMP_DIR="$(mktemp -d)"
ENV_FILE="${TMP_DIR}/.env.smoke"
EMPTY_DOCKER_CFG="${TMP_DIR}/docker-empty"

POSTGRES_USER="harukaizen"
POSTGRES_DB="harukaizen_db"
POSTGRES_PASSWORD="$(openssl rand -hex 24)"
REDIS_PASSWORD="$(openssl rand -hex 24)"
JWT_SECRET="$(openssl rand -hex 32)"
JWT_REFRESH_SECRET="$(openssl rand -hex 32)"
ENCRYPTION_KEY="$(openssl rand -hex 32)"
ALTCHA_HMAC_KEY="$(openssl rand -hex 32)"
SEED_ADMIN_EMAIL="admin@harukaizen.local"
SEED_ADMIN_PASSWORD="$(openssl rand -hex 16)"

RUN_TS="$(date +%s)"
TEST_USER_EMAIL="smoke-2fa-${RUN_TS}@harukaizen.local"
TEST_USER_PASSWORD="$(openssl rand -hex 16)"
SENTINEL_EMAIL="smoke-sentinel-${RUN_TS}@harukaizen.local"
SENTINEL_PASSWORD="$(openssl rand -hex 16)"

OVERRIDE_KEYS='^(GHCR_OWNER|HARUKAIZEN_IMAGE_TAG|DOMAIN|HARUKAIZEN_DOMAIN|CADDY_EMAIL|BIND_HOST|CADDY_HTTP_PORT|CADDY_HTTPS_PORT|WEB_PORT|API_PORT|TRUST_PROXY|COOKIE_SECURE|WEB_ORIGIN|API_PUBLIC_URL|NEXT_PUBLIC_API_URL|POSTGRES_USER|POSTGRES_PASSWORD|POSTGRES_DB|REDIS_PASSWORD|REDIS_URL|JWT_SECRET|JWT_REFRESH_SECRET|ENCRYPTION_KEY|ALTCHA_HMAC_KEY|SEED_ADMIN_EMAIL|SEED_ADMIN_PASSWORD|LOG_LEVEL|BACKUP_DIR)='
grep -Ev "$OVERRIDE_KEYS" "$ENV_EXAMPLE" > "$ENV_FILE" || true

cat >> "$ENV_FILE" <<EOF

# Ephemeral smoke overrides (generated at runtime; never committed)
GHCR_OWNER=${GHCR_OWNER}
HARUKAIZEN_IMAGE_TAG=${IMAGE_TAG}
DOMAIN=:80
HARUKAIZEN_DOMAIN=:80
CADDY_EMAIL=
BIND_HOST=127.0.0.1
CADDY_HTTP_PORT=${CADDY_HTTP_PORT}
CADDY_HTTPS_PORT=${CADDY_HTTPS_PORT}
WEB_PORT=${WEB_PORT}
API_PORT=${API_PORT}
TRUST_PROXY=1
COOKIE_SECURE=false
WEB_ORIGIN=http://127.0.0.1:${CADDY_HTTP_PORT}
API_PUBLIC_URL=http://127.0.0.1:${CADDY_HTTP_PORT}/api/v1
NEXT_PUBLIC_API_URL=/api/v1
POSTGRES_USER=${POSTGRES_USER}
POSTGRES_PASSWORD=${POSTGRES_PASSWORD}
POSTGRES_DB=${POSTGRES_DB}
REDIS_PASSWORD=${REDIS_PASSWORD}
REDIS_URL=redis://:${REDIS_PASSWORD}@redis:6379
JWT_SECRET=${JWT_SECRET}
JWT_REFRESH_SECRET=${JWT_REFRESH_SECRET}
ENCRYPTION_KEY=${ENCRYPTION_KEY}
ALTCHA_HMAC_KEY=${ALTCHA_HMAC_KEY}
SEED_ADMIN_EMAIL=${SEED_ADMIN_EMAIL}
SEED_ADMIN_PASSWORD=${SEED_ADMIN_PASSWORD}
LOG_LEVEL=info
BACKUP_DIR=/backups
EOF
chmod 600 "$ENV_FILE"

COMPOSE_CMD=(docker compose -p "$COMPOSE_PROJECT" --env-file "$ENV_FILE" -f "$COMPOSE_FILE" --profile proxy)

redact_stream() {
  R_PG="$POSTGRES_PASSWORD" \
  R_REDIS="$REDIS_PASSWORD" \
  R_JWT="$JWT_SECRET" \
  R_JWT_REF="$JWT_REFRESH_SECRET" \
  R_ENC="$ENCRYPTION_KEY" \
  R_ALTCHA="$ALTCHA_HMAC_KEY" \
  R_ADMIN="$SEED_ADMIN_PASSWORD" \
  R_TEST="$TEST_USER_PASSWORD" \
  R_SENTINEL="$SENTINEL_PASSWORD" \
  node -e '
    const fs = require("node:fs");
    let text = fs.readFileSync(0, "utf8");
    const keys = [
      "R_PG", "R_REDIS", "R_JWT", "R_JWT_REF", "R_ENC",
      "R_ALTCHA", "R_ADMIN", "R_TEST", "R_SENTINEL"
    ];
    for (const k of keys) {
      const secret = process.env[k];
      if (secret && secret.length > 0) {
        text = text.split(secret).join("[REDACTED]");
      }
    }
    process.stdout.write(text);
  '
}

dump_container_diagnostics() {
  local containers=(
    harukaizen-postgres-prod
    harukaizen-redis-prod
    harukaizen-db-backup-prod
    harukaizen-api-prod
    harukaizen-web-prod
    harukaizen-caddy-prod
  )
  echo "[smoke] Container diagnostics:" >&2
  for c in "${containers[@]}"; do
    local state
    state="$(docker inspect --format '{{.State.Status}} health={{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}} restarts={{.RestartCount}}' "$c" 2>/dev/null || echo 'missing')"
    echo "  - ${c}: ${state}" >&2
    if [[ "$state" != "missing" && "$state" != "running health=healthy restarts=0" && "$state" != "running health=none restarts=0" ]]; then
      echo "    --- last 30 log lines (${c}) ---" >&2
      docker logs --tail 30 "$c" 2>&1 | redact_stream >&2 || true
    fi
  done
}

# 1. Anonymous GHCR pull BEFORE starting stack
echo "[smoke] Step 1/6: Testing anonymous GHCR pull for tag '${IMAGE_TAG}'..."
mkdir -p "$EMPTY_DOCKER_CFG"
chmod 700 "$EMPTY_DOCKER_CFG"
printf '{}\n' > "${EMPTY_DOCKER_CFG}/config.json"

AUTH_FAILED_IMAGES=()
OTHER_FAILED_IMAGES=()
FIRST_OTHER_EXIT=0

for svc in api web; do
  img_ref="ghcr.io/${GHCR_OWNER}/harukaizen-${svc}:${IMAGE_TAG}"
  set +e
  pull_out="$(env -u DOCKER_AUTH_CONFIG DOCKER_CONFIG="$EMPTY_DOCKER_CFG" "${COMPOSE_CMD[@]}" pull "$svc" 2>&1)"
  pull_rc=$?
  set -e
  if [[ "$pull_rc" -ne 0 ]]; then
    if printf '%s\n' "$pull_out" | grep -Eiq '(unauthorized|denied|forbidden|authentication required|pull access denied|(http(/[0-9.]+)?|status([[:space:]]+code)?|code|error([[:space:]]+from[[:space:]]+registry)?|daemon)[[:space:]:=]+(401|403)([^0-9A-Za-z]|$)|unexpected[[:space:]]+status[[:space:]]+from[[:space:]]+[^[:space:]]+[[:space:]]+request[[:space:]]+to[[:space:]]+[^[:space:]]+:[[:space:]]*(401|403)([^0-9A-Za-z]|$))'; then
      AUTH_FAILED_IMAGES+=("$img_ref")
    else
      OTHER_FAILED_IMAGES+=("$img_ref")
      if [[ "$FIRST_OTHER_EXIT" -eq 0 ]]; then
        FIRST_OTHER_EXIT="$pull_rc"
      fi
      printf '%s\n' "$pull_out" | redact_stream >&2
    fi
  fi
done

if [[ "${#AUTH_FAILED_IMAGES[@]}" -gt 0 ]]; then
  echo "GHCR_PACKAGE_PRIVATE_ERROR: Anonymous pull failed due to authentication/authorization for:" >&2
  for failed_img in "${AUTH_FAILED_IMAGES[@]}"; do
    echo "  - ${failed_img}" >&2
  done
  echo "Set the GHCR package visibility to Public and re-run scripts/smoke-prod.sh." >&2
  exit 42
fi

if [[ "${#OTHER_FAILED_IMAGES[@]}" -gt 0 ]]; then
  echo "ERROR: Failed to pull image(s) from GHCR:" >&2
  for failed_img in "${OTHER_FAILED_IMAGES[@]}"; do
    echo "  - ${failed_img}" >&2
  done
  exit "${FIRST_OTHER_EXIT:-1}"
fi
echo "[smoke] Anonymous GHCR pull succeeded for api and web."

# 2. Pull infra images and start stack without building
echo "[smoke] Step 2/6: Pulling infra images and starting stack (--no-build)..."
"${COMPOSE_CMD[@]}" pull postgres redis db-backup caddy
"${COMPOSE_CMD[@]}" up -d --no-build

# 3. Poll container health & zero restarts
echo "[smoke] Step 3/6: Waiting for containers to become healthy/running (timeout=${HEALTH_TIMEOUT_SECONDS}s)..."
HEALTHY_CONTAINERS=(
  harukaizen-postgres-prod
  harukaizen-redis-prod
  harukaizen-api-prod
  harukaizen-web-prod
)
RUNNING_CONTAINERS=(
  harukaizen-db-backup-prod
  harukaizen-caddy-prod
)

deadline=$(( $(date +%s) + HEALTH_TIMEOUT_SECONDS ))
while true; do
  all_ready=1
  for c in "${HEALTHY_CONTAINERS[@]}"; do
    info="$(docker inspect --format '{{.State.Status}}|{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}|{{.RestartCount}}' "$c" 2>/dev/null || echo 'missing|none|0')"
    IFS='|' read -r c_status c_health c_restarts <<< "$info"
    if [[ "$c_restarts" != "0" ]]; then
      echo "ERROR: Container '${c}' restarted (RestartCount=${c_restarts})." >&2
      dump_container_diagnostics
      exit 1
    fi
    if [[ "$c_status" != "running" || "$c_health" != "healthy" ]]; then
      all_ready=0
    fi
  done

  for c in "${RUNNING_CONTAINERS[@]}"; do
    info="$(docker inspect --format '{{.State.Status}}|{{.RestartCount}}' "$c" 2>/dev/null || echo 'missing|0')"
    IFS='|' read -r c_status c_restarts <<< "$info"
    if [[ "$c_restarts" != "0" ]]; then
      echo "ERROR: Container '${c}' restarted (RestartCount=${c_restarts})." >&2
      dump_container_diagnostics
      exit 1
    fi
    if [[ "$c_status" != "running" ]]; then
      all_ready=0
    fi
  done

  if [[ "$all_ready" -eq 1 ]]; then
    break
  fi
  if (( $(date +%s) >= deadline )); then
    echo "ERROR: Timed out waiting for containers to become ready." >&2
    dump_container_diagnostics
    exit 1
  fi
  sleep 3
done
echo "[smoke] All 6 containers are ready with RestartCount=0."

# 4. Verify Caddy routing
BASE_URL="http://127.0.0.1:${CADDY_HTTP_PORT}"
echo "[smoke] Step 4/6: Verifying Caddy routing at ${BASE_URL}..."

wait_for_http_200() {
  local url="$1"
  local label="$2"
  local attempts=10
  local code=""
  for ((i = 1; i <= attempts; i += 1)); do
    code="$(curl -sS -o /dev/null -w '%{http_code}' --max-time 5 "$url" || true)"
    if [[ "$code" == "200" ]]; then
      echo "[smoke] ${label} -> HTTP 200"
      return 0
    fi
    sleep 2
  done
  echo "ERROR: ${label} (${url}) expected HTTP 200, got '${code}'." >&2
  dump_container_diagnostics
  return 1
}

verify_health_endpoint() {
  local url="${BASE_URL}/api/v1/health"
  local attempts=10
  local body_file="${TMP_DIR}/health.json"
  local code=""
  for ((i = 1; i <= attempts; i += 1)); do
    code="$(curl -sS -o "$body_file" -w '%{http_code}' --max-time 5 "$url" || true)"
    if [[ "$code" == "200" ]] && node -e '
      const fs = require("node:fs");
      const data = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
      if (data.status !== "ok" || data.dbStatus !== "CONNECTED" || data.redisStatus !== "CONNECTED") {
        process.exit(1);
      }
    ' "$body_file" 2>/dev/null; then
      echo "[smoke] GET /api/v1/health -> HTTP 200 (dbStatus=CONNECTED, redisStatus=CONNECTED)"
      return 0
    fi
    sleep 2
  done
  echo "ERROR: GET /api/v1/health failed (last HTTP='${code}')." >&2
  if [[ -f "$body_file" ]]; then
    redact_stream < "$body_file" >&2 || true
    echo "" >&2
  fi
  dump_container_diagnostics
  return 1
}

wait_for_http_200 "${BASE_URL}/" "GET /"
wait_for_http_200 "${BASE_URL}/privacy" "GET /privacy"
verify_health_endpoint

# 5. Inline Node E2E smoke helper (all credentials passed via env vars)
run_node_e2e() {
  local phase="$1"
  SMOKE_PHASE="$phase" \
  SMOKE_BASE_URL="$BASE_URL" \
  SMOKE_ADMIN_EMAIL="$SEED_ADMIN_EMAIL" \
  SMOKE_ADMIN_PASSWORD="$SEED_ADMIN_PASSWORD" \
  SMOKE_TEST_EMAIL="$TEST_USER_EMAIL" \
  SMOKE_TEST_PASSWORD="$TEST_USER_PASSWORD" \
  SMOKE_SENTINEL_EMAIL="$SENTINEL_EMAIL" \
  SMOKE_SENTINEL_PASSWORD="$SENTINEL_PASSWORD" \
  node -e '
    const { createHash, createHmac } = require("node:crypto");

    const baseUrl = process.env.SMOKE_BASE_URL;
    const phase = process.env.SMOKE_PHASE;

    function assert(cond, msg) {
      if (!cond) {
        throw new Error(msg);
      }
    }

    async function jsonRequest(method, path, { token, body } = {}) {
      const headers = {};
      if (token) headers.Authorization = `Bearer ${token}`;
      if (body !== undefined) headers["Content-Type"] = "application/json";
      const res = await fetch(`${baseUrl}${path}`, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      const text = await res.text();
      let data = null;
      if (text) {
        try {
          data = JSON.parse(text);
        } catch {
          data = { raw: text.slice(0, 200) };
        }
      }
      return { status: res.status, data };
    }

    async function solveAltcha() {
      const res = await jsonRequest("GET", "/api/v1/auth/altcha-challenge");
      assert(res.status === 200, `ALTCHA challenge failed with HTTP ${res.status}`);
      const { algorithm, challenge, maxnumber, salt, signature } = res.data || {};
      assert(algorithm === "SHA-256", `Unexpected ALTCHA algorithm: ${algorithm}`);
      assert(typeof challenge === "string" && typeof salt === "string" && typeof signature === "string", "Incomplete ALTCHA challenge");
      assert(typeof maxnumber === "number" && maxnumber >= 0, "Invalid ALTCHA maxnumber");

      for (let i = 0; i <= maxnumber; i += 1) {
        const hash = createHash("sha256").update(salt + String(i)).digest("hex");
        if (hash === challenge) {
          return Buffer.from(
            JSON.stringify({ algorithm, challenge, number: i, salt, signature }),
            "utf8",
          ).toString("base64");
        }
      }
      throw new Error("Unable to solve ALTCHA challenge within maxnumber");
    }

    function base32Decode(encoded) {
      const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
      const cleaned = String(encoded).toUpperCase().replace(/[\s=-]+/g, "");
      let bits = 0;
      let value = 0;
      const bytes = [];
      for (let i = 0; i < cleaned.length; i += 1) {
        const idx = alphabet.indexOf(cleaned[i]);
        if (idx === -1) throw new Error("Invalid Base32 secret");
        value = (value << 5) | idx;
        bits += 5;
        if (bits >= 8) {
          bytes.push((value >>> (bits - 8)) & 0xff);
          bits -= 8;
        }
      }
      return Buffer.from(bytes);
    }

    function totpCode(secretBase32, step, digits = 6) {
      const key = base32Decode(secretBase32);
      const counterBuf = Buffer.alloc(8);
      const high = Math.floor(step / 0x100000000);
      const low = step >>> 0;
      counterBuf.writeUInt32BE(high, 0);
      counterBuf.writeUInt32BE(low, 4);
      const hmac = createHmac("sha1", key).update(counterBuf).digest();
      const offset = hmac[hmac.length - 1] & 0x0f;
      const codeInt =
        ((hmac[offset] & 0x7f) << 24) |
        ((hmac[offset + 1] & 0xff) << 16) |
        ((hmac[offset + 2] & 0xff) << 8) |
        (hmac[offset + 3] & 0xff);
      return String(codeInt % (10 ** digits)).padStart(digits, "0");
    }

    async function assertAdminLogin(checkDiagnostics) {
      const altchaPayload = await solveAltcha();
      const email = process.env.SMOKE_ADMIN_EMAIL;
      const password = process.env.SMOKE_ADMIN_PASSWORD;
      const login = await jsonRequest("POST", "/api/v1/auth/login", {
        body: { email, password, altchaPayload },
      });
      assert(login.status === 200, `Admin login failed with HTTP ${login.status}`);
      assert(typeof login.data?.accessToken === "string" && login.data.accessToken.length > 0, "Missing admin accessToken");
      assert(typeof login.data?.refreshToken === "string" && login.data.refreshToken.length > 0, "Missing admin refreshToken");
      assert(typeof login.data?.user?.id === "string" && login.data.user.id.length > 0, "Missing admin user.id");
      assert(login.data?.user?.email === email.toLowerCase(), "Unexpected admin user.email");
      assert(login.data?.user?.role === "ADMIN", "Unexpected admin user.role");

      if (checkDiagnostics) {
        const sys = await jsonRequest("GET", "/api/v1/admin/system", {
          token: login.data.accessToken,
        });
        assert(sys.status === 200, `GET /api/v1/admin/system failed with HTTP ${sys.status}`);
        assert(sys.data?.status === "ok", `Unexpected /api/v1/admin/system status: ${sys.data?.status}`);
      }
    }

    async function runTwoFactorFlow() {
      const email = process.env.SMOKE_TEST_EMAIL;
      const password = process.env.SMOKE_TEST_PASSWORD;

      const regAltcha = await solveAltcha();
      const reg = await jsonRequest("POST", "/api/v1/auth/register", {
        body: { email, password, altchaPayload: regAltcha },
      });
      assert(reg.status === 201, `2FA test user register failed with HTTP ${reg.status}`);
      assert(typeof reg.data?.accessToken === "string" && reg.data.accessToken.length > 0, "Missing test user accessToken");

      const setup = await jsonRequest("POST", "/api/v1/auth/2fa/setup", {
        token: reg.data.accessToken,
        body: {},
      });
      assert(setup.status === 200 || setup.status === 201, `POST /api/v1/auth/2fa/setup failed with HTTP ${setup.status}`);
      const secret = setup.data?.secret;
      assert(typeof secret === "string" && secret.length > 0, "Missing TOTP secret from setup");

      // Avoid 30s rollover edge between 2fa/enable (step-1) and login/2fa (currentStep)
      const secInStep = Math.floor(Date.now() / 1000) % 30;
      if (secInStep >= 20) {
        const waitMs = (30 - secInStep + 1) * 1000;
        await new Promise((resolve) => setTimeout(resolve, waitMs));
      }
      const enableStep = Math.floor(Date.now() / 1000 / 30) - 1;
      const enable = await jsonRequest("POST", "/api/v1/auth/2fa/enable", {
        token: reg.data.accessToken,
        body: { code: totpCode(secret, enableStep) },
      });
      assert(enable.status === 200, `POST /api/v1/auth/2fa/enable failed with HTTP ${enable.status}`);
      assert(enable.data?.enabled === true, "2FA enable did not return enabled=true");

      const loginAltcha = await solveAltcha();
      const login1 = await jsonRequest("POST", "/api/v1/auth/login", {
        body: { email, password, altchaPayload: loginAltcha },
      });
      assert(login1.status === 200, `2FA login step 1 failed with HTTP ${login1.status}`);
      assert(login1.data?.requiresTwoFactor === true, "Expected requiresTwoFactor=true");
      assert(typeof login1.data?.twoFactorToken === "string" && login1.data.twoFactorToken.length > 0, "Missing twoFactorToken");

      const loginStep = Math.floor(Date.now() / 1000 / 30);
      assert(loginStep !== enableStep, "TOTP anti-replay guard tripped (step collision)");
      const login2 = await jsonRequest("POST", "/api/v1/auth/login/2fa", {
        body: { twoFactorToken: login1.data.twoFactorToken, code: totpCode(secret, loginStep) },
      });
      assert(login2.status === 200, `POST /api/v1/auth/login/2fa failed with HTTP ${login2.status}`);
      assert(typeof login2.data?.accessToken === "string" && login2.data.accessToken.length > 0, "Missing 2FA accessToken");
      assert(typeof login2.data?.refreshToken === "string" && login2.data.refreshToken.length > 0, "Missing 2FA refreshToken");
      assert(typeof login2.data?.user?.id === "string" && login2.data.user.id.length > 0, "Missing 2FA user.id");
      assert(login2.data?.user?.email === email.toLowerCase(), "Unexpected 2FA user.email");
      assert(typeof login2.data?.user?.role === "string" && login2.data.user.role.length > 0, "Missing 2FA user.role");
    }

    async function registerSentinel() {
      const email = process.env.SMOKE_SENTINEL_EMAIL;
      const password = process.env.SMOKE_SENTINEL_PASSWORD;
      const altchaPayload = await solveAltcha();
      const reg = await jsonRequest("POST", "/api/v1/auth/register", {
        body: { email, password, altchaPayload },
      });
      assert(reg.status === 201, `Sentinel register failed with HTTP ${reg.status}`);
      assert(typeof reg.data?.accessToken === "string" && reg.data.accessToken.length > 0, "Missing sentinel accessToken");
    }

    (async () => {
      if (phase === "auth_and_2fa") {
        await assertAdminLogin(true);
        console.log("[smoke] Admin login and GET /api/v1/admin/system OK");
        await runTwoFactorFlow();
        console.log("[smoke] 2FA TOTP setup/enable/challenge/login OK");
      } else if (phase === "register_sentinel") {
        await registerSentinel();
        console.log("[smoke] Sentinel user registered via API");
      } else if (phase === "admin_login") {
        await assertAdminLogin(false);
        console.log("[smoke] Post-restore admin login OK");
      } else {
        throw new Error(`Unknown SMOKE_PHASE: ${phase}`);
      }
    })().catch((err) => {
      console.error(`[smoke] ERROR (${phase}): ${err instanceof Error ? err.message : String(err)}`);
      process.exit(1);
    });
  '
}

echo "[smoke] Step 5/6: Running Admin diagnostics & 2FA TOTP E2E checks..."
run_node_e2e "auth_and_2fa"

# 6. Real Disaster-Recovery Drill
echo "[smoke] Step 6/6: Running PostgreSQL backup/restore Disaster-Recovery drill..."

backup_deadline=$(( $(date +%s) + BACKUP_TIMEOUT_SECONDS ))
INITIAL_BACKUP=""
while true; do
  INITIAL_BACKUP="$(docker exec harukaizen-db-backup-prod sh -c 'ls -1 /backups/harukaizen_db_*.sql.gz 2>/dev/null | head -n 1' || true)"
  if [[ -n "$INITIAL_BACKUP" ]]; then
    break
  fi
  if (( $(date +%s) >= backup_deadline )); then
    echo "ERROR: Timed out waiting for backup daemon to write /backups/harukaizen_db_*.sql.gz." >&2
    dump_container_diagnostics
    exit 1
  fi
  sleep 2
done
echo "[smoke] Backup daemon healthy (found ${INITIAL_BACKUP})."

run_node_e2e "register_sentinel"

query_user_count() {
  local target_email="$1"
  local raw
  raw="$(docker exec -i harukaizen-postgres-prod \
    psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -At -v target_email="$target_email" <<'SQL'
SELECT COUNT(*) FROM users WHERE email = :'target_email';
SQL
)"
  printf '%s' "$raw" | tr -d '[:space:]'
}

SENTINEL_INITIAL="$(query_user_count "$SENTINEL_EMAIL")"
if [[ "$SENTINEL_INITIAL" != "1" ]]; then
  echo "ERROR: Expected sentinel count 1 before dump, got '${SENTINEL_INITIAL}'." >&2
  exit 1
fi

SENTINEL_DUMP="${TMP_DIR}/smoke_sentinel.sql.gz"
docker exec harukaizen-db-backup-prod sh -c 'pg_dump --clean --if-exists -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" -d "$PGDATABASE"' | gzip > "$SENTINEL_DUMP"
test -s "$SENTINEL_DUMP"
gzip -t "$SENTINEL_DUMP"
echo "[smoke] Fresh sentinel backup created and verified with gzip -t."

# Delete sentinel user cleanly (user_settings cascades via ON DELETE CASCADE in 0_init migration)
docker exec -i harukaizen-postgres-prod \
  psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -v sentinel_email="$SENTINEL_EMAIL" <<'SQL'
BEGIN;
DELETE FROM users WHERE email = :'sentinel_email';
COMMIT;
SQL

SENTINEL_DELETED="$(query_user_count "$SENTINEL_EMAIL")"
if [[ "$SENTINEL_DELETED" != "0" ]]; then
  echo "ERROR: Expected sentinel count 0 after deletion, got '${SENTINEL_DELETED}'." >&2
  exit 1
fi
echo "[smoke] Sentinel user deleted (verified count=0)."

POSTGRES_USER="$POSTGRES_USER" "$RESTORE_SCRIPT" \
  --file "$SENTINEL_DUMP" \
  --container harukaizen-postgres-prod \
  --db "$POSTGRES_DB" \
  --yes

SENTINEL_RESTORED="$(query_user_count "$SENTINEL_EMAIL")"
ADMIN_RESTORED="$(query_user_count "$SEED_ADMIN_EMAIL")"
if [[ "$SENTINEL_RESTORED" != "1" ]]; then
  echo "ERROR: Expected sentinel count 1 after restore, got '${SENTINEL_RESTORED}'." >&2
  exit 1
fi
if [[ "$ADMIN_RESTORED" != "1" ]]; then
  echo "ERROR: Expected admin count 1 after restore, got '${ADMIN_RESTORED}'." >&2
  exit 1
fi
echo "[smoke] Post-restore counts verified (sentinel=1, admin=1)."

verify_health_endpoint
run_node_e2e "admin_login"

echo "[smoke] ALL CHECKS PASSED for ghcr.io/${GHCR_OWNER}/harukaizen-{api,web}:${IMAGE_TAG}"
