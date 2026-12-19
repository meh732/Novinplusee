#!/usr/bin/env bash
# ==============================================================================
# Hesabdari-Meh Accounting System - Linux Server Management Panel (English CLI)
# Features:
#   - Interactive Install with Custom Port, PostgreSQL Mode, Domain & SSL
#   - Mandatory Pre-Update & Pre-Uninstall Backups (PostgreSQL .sql + .tar.gz)
#   - Complete System Uninstall (systemd, Nginx, cron, SSL, firewall, app files)
#   - Iran National-Intranet Resilient SSL (Hybrid Let's Encrypt + 10-Year Offline CA)
# Repository: https://github.com/meh732/Novinplusee.git
# ==============================================================================

set -u

# Colors
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[0;33m'
BLUE='\033[0;34m'
CYAN='\033[0;36m'
WHITE='\033[1;37m'
DIM='\033[2m'
NC='\033[0m'

# Paths & Constants
INSTALL_DIR="/var/www/accounting"
BACKUP_DIR="/var/backups/accounting"
SSL_ROOT="/etc/accounting-ssl"
SSL_CA_DIR="${SSL_ROOT}/ca"
SSL_OFFLINE_DIR="${SSL_ROOT}/offline"
SSL_CUSTOM_DIR="${SSL_ROOT}/custom"
SSL_ACTIVE_DIR="${SSL_ROOT}/active"
SSL_META_FILE="${SSL_ROOT}/ssl.conf"
SSL_WATCHDOG_BIN="/usr/local/bin/accounting-ssl-watchdog.sh"
SSL_WATCHDOG_CRON="/etc/cron.d/accounting-ssl-watchdog"

SERVICE_NAME="accounting"
SERVICE_FILE="/etc/systemd/system/${SERVICE_NAME}.service"
GIT_REPO="https://github.com/meh732/Novinplusee.git"
DEFAULT_PORT=3000
BIN_PATH="/usr/local/bin/accounting"

# Ensure root privileges
if [[ "${EUID:-$(id -u)}" -ne 0 ]]; then
    echo -e "\n${RED}[ERROR] This management panel must be executed as root (use sudo).${NC}\n"
    exit 1
fi

# ------------------------------------------------------------------------------
# Safe Input & Validation Helpers
# ------------------------------------------------------------------------------

read_input() {
    local prompt="$1"
    local var_name="$2"
    local default_val="${3:-}"
    local raw_input=""

    if [ -e /dev/tty ]; then
        read -rp "$prompt" raw_input < /dev/tty || true
    else
        read -rp "$prompt" raw_input || true
    fi

    if [ -z "$raw_input" ] && [ -n "$default_val" ]; then
        raw_input="$default_val"
    fi

    printf -v "$var_name" '%s' "$raw_input"
}

pause_prompt() {
    echo ""
    read_input "Press [Enter] to return to the main menu..." _dummy ""
}

validate_port() {
    local p="$1"
    [[ "$p" =~ ^[0-9]+$ ]] && [ "$p" -ge 1 ] && [ "$p" -le 65535 ]
}

validate_domain() {
    local d="$1"
    [[ "$d" =~ ^[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(\.[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$ ]]
}

get_env_value() {
    local key="$1"
    local fallback="${2:-}"
    if [ -f "${INSTALL_DIR}/.env" ]; then
        local val
        val=$(grep -E "^${key}=" "${INSTALL_DIR}/.env" | tail -n 1 | cut -d'=' -f2- | tr -d '\r' | sed 's/^"//;s/"$//')
        if [ -n "$val" ]; then
            echo "$val"
            return
        fi
    fi
    echo "$fallback"
}

set_env_value() {
    local key="$1"
    local value="$2"
    mkdir -p "${INSTALL_DIR}"
    touch "${INSTALL_DIR}/.env"
    chmod 600 "${INSTALL_DIR}/.env"
    if grep -qE "^${key}=" "${INSTALL_DIR}/.env"; then
        local escaped
        escaped=$(printf '%s\n' "$value" | sed 's/[\/&]/\\&/g')
        sed -i "s/^${key}=.*/${key}=${escaped}/" "${INSTALL_DIR}/.env"
    else
        printf '%s=%s\n' "$key" "$value" >> "${INSTALL_DIR}/.env"
    fi
}

get_ssl_meta() {
    local key="$1"
    local fallback="${2:-}"
    if [ -f "${SSL_META_FILE}" ]; then
        local val
        val=$(grep -E "^${key}=" "${SSL_META_FILE}" | tail -n 1 | cut -d'=' -f2- | tr -d '\r')
        if [ -n "$val" ]; then
            echo "$val"
            return
        fi
    fi
    echo "$fallback"
}

get_current_port() {
    get_env_value "PORT" "${DEFAULT_PORT}"
}

get_current_domain() {
    local meta_domain
    meta_domain=$(get_ssl_meta "DOMAIN" "")
    if [ -n "$meta_domain" ]; then
        echo "$meta_domain"
        return
    fi
    for cfg in "/etc/nginx/sites-available/${SERVICE_NAME}" "/etc/nginx/conf.d/${SERVICE_NAME}.conf"; do
        if [ -f "$cfg" ]; then
            local found
            found=$(grep -E "^\s*server_name\s+" "$cfg" | head -n 1 | awk '{print $2}' | tr -d ';')
            if [ -n "$found" ] && [ "$found" != "_" ]; then
                echo "$found"
                return
            fi
        fi
    done
    echo ""
}

get_server_ip() {
    local ip=""
    ip=$(hostname -I 2>/dev/null | awk '{print $1}')
    if [ -z "$ip" ]; then
        ip=$(curl -4 -fsS --max-time 3 https://api.ipify.org 2>/dev/null || echo "127.0.0.1")
    fi
    echo "$ip"
}

get_nginx_conf_path() {
    if [ -d "/etc/nginx/sites-available" ] && [ -d "/etc/nginx/sites-enabled" ]; then
        echo "/etc/nginx/sites-available/${SERVICE_NAME}"
    else
        echo "/etc/nginx/conf.d/${SERVICE_NAME}.conf"
    fi
}

detect_pkg_manager() {
    if command -v apt-get >/dev/null 2>&1; then
        echo "apt"
    elif command -v dnf >/dev/null 2>&1; then
        echo "dnf"
    elif command -v yum >/dev/null 2>&1; then
        echo "yum"
    else
        echo "unknown"
    fi
}

open_firewall_port() {
    local port="$1"
    if command -v ufw >/dev/null 2>&1; then
        if ufw status 2>/dev/null | grep -qi "Status: active"; then
            ufw allow "${port}/tcp" >/dev/null 2>&1 || true
        fi
    elif command -v firewall-cmd >/dev/null 2>&1; then
        if systemctl is-active --quiet firewalld 2>/dev/null; then
            firewall-cmd --permanent --add-port="${port}/tcp" >/dev/null 2>&1 || true
            firewall-cmd --reload >/dev/null 2>&1 || true
        fi
    fi
}

close_firewall_port() {
    local port="$1"
    if command -v ufw >/dev/null 2>&1; then
        if ufw status 2>/dev/null | grep -qi "Status: active"; then
            ufw delete allow "${port}/tcp" >/dev/null 2>&1 || true
        fi
    elif command -v firewall-cmd >/dev/null 2>&1; then
        if systemctl is-active --quiet firewalld 2>/dev/null; then
            firewall-cmd --permanent --remove-port="${port}/tcp" >/dev/null 2>&1 || true
            firewall-cmd --reload >/dev/null 2>&1 || true
        fi
    fi
}

# ------------------------------------------------------------------------------
# System Dependencies & Systemd Setup
# ------------------------------------------------------------------------------

install_system_dependencies() {
    local pkg
    pkg=$(detect_pkg_manager)
    echo -e "${BLUE}[INFO] Checking and installing system prerequisites (${pkg})...${NC}"

    if [ "$pkg" = "apt" ]; then
        export DEBIAN_FRONTEND=noninteractive
        apt-get update -y
        apt-get install -y curl wget git tar ca-certificates gnupg openssl socat cron nginx certbot python3-certbot-nginx build-essential
    elif [ "$pkg" = "dnf" ] || [ "$pkg" = "yum" ]; then
        "$pkg" install -y epel-release || true
        "$pkg" install -y curl wget git tar ca-certificates openssl socat cronie nginx certbot python3-certbot-nginx gcc-c++ make
        systemctl enable --now crond >/dev/null 2>&1 || true
    else
        echo -e "${YELLOW}[WARN] Unsupported package manager. Ensure node, npm, git, nginx, openssl, certbot, and cron are installed.${NC}"
    fi

    # Install Node.js 20 LTS if missing or older than v18
    local need_node=0
    if ! command -v node >/dev/null 2>&1; then
        need_node=1
    else
        local node_major
        node_major=$(node -v | sed 's/^v//' | cut -d'.' -f1)
        if [ "${node_major:-0}" -lt 18 ]; then
            need_node=1
        fi
    fi

    if [ "$need_node" -eq 1 ]; then
        echo -e "${BLUE}[INFO] Installing Node.js 20 LTS...${NC}"
        if [ "$pkg" = "apt" ]; then
            curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
            apt-get install -y nodejs
        elif [ "$pkg" = "dnf" ] || [ "$pkg" = "yum" ]; then
            curl -fsSL https://rpm.nodesource.com/setup_20.x | bash -
            "$pkg" install -y nodejs
        fi
    fi

    echo -e "${GREEN}[OK] Node.js $(node -v) & npm $(npm -v) ready.${NC}"
}

setup_native_postgresql() {
    local pkg
    pkg=$(detect_pkg_manager)
    echo -e "${BLUE}[INFO] Installing and configuring local PostgreSQL Server...${NC}"

    if [ "$pkg" = "apt" ]; then
        export DEBIAN_FRONTEND=noninteractive
        apt-get install -y postgresql postgresql-contrib
    elif [ "$pkg" = "dnf" ] || [ "$pkg" = "yum" ]; then
        "$pkg" install -y postgresql-server postgresql-contrib
        postgresql-setup --initdb >/dev/null 2>&1 || true
    fi

    systemctl enable --now postgresql

    local pg_db="accounting_db"
    local pg_user="accounting_user"
    local pg_pass
    pg_pass=$(openssl rand -hex 20)

    su - postgres -c "psql -tc \"SELECT 1 FROM pg_roles WHERE rolname='${pg_user}'\" | grep -q 1 || psql -c \"CREATE USER ${pg_user} WITH PASSWORD '${pg_pass}';\""
    su - postgres -c "psql -c \"ALTER USER ${pg_user} WITH PASSWORD '${pg_pass}';\""
    su - postgres -c "psql -tc \"SELECT 1 FROM pg_database WHERE datname='${pg_db}'\" | grep -q 1 || psql -c \"CREATE DATABASE ${pg_db} OWNER ${pg_user};\""
    su - postgres -c "psql -c \"GRANT ALL PRIVILEGES ON DATABASE ${pg_db} TO ${pg_user};\""

    local db_url="postgresql://${pg_user}:${pg_pass}@127.0.0.1:5432/${pg_db}"
    set_env_value "DATABASE_URL" "${db_url}"
    echo -e "${GREEN}[OK] Local PostgreSQL database '${pg_db}' configured securely in .env.${NC}"
}

install_cli_shortcut() {
    if [ -f "${INSTALL_DIR}/install.sh" ]; then
        chmod +x "${INSTALL_DIR}/install.sh"
        cat <<EOF > "${BIN_PATH}"
#!/usr/bin/env bash
exec "${INSTALL_DIR}/install.sh" "\$@"
EOF
        chmod +x "${BIN_PATH}"
    fi
}

write_systemd_service() {
    local port="$1"
    local node_bin
    node_bin=$(command -v node || echo "/usr/bin/node")

    cat <<EOF > "${SERVICE_FILE}"
[Unit]
Description=Hesabdari-Meh Accounting Server (PostgreSQL + Express)
After=network-online.target postgresql.service
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=${INSTALL_DIR}
EnvironmentFile=-${INSTALL_DIR}/.env
Environment=NODE_ENV=production
Environment=HOST=0.0.0.0
Environment=PORT=${port}
ExecStart=${node_bin} ${INSTALL_DIR}/server.js
Restart=always
RestartSec=3
LimitNOFILE=65536
StandardOutput=journal
StandardError=journal
SyslogIdentifier=${SERVICE_NAME}

[Install]
WantedBy=multi-user.target
EOF

    systemctl daemon-reload
    systemctl enable "${SERVICE_NAME}" >/dev/null 2>&1 || true
}

wait_for_health() {
    local port="$1"
    local retries=15
    local i=1
    while [ "$i" -le "$retries" ]; do
        if curl -fsS --max-time 2 "http://127.0.0.1:${port}/api/health" >/dev/null 2>&1; then
            return 0
        fi
        sleep 1
        i=$((i + 1))
    done
    return 1
}

# ------------------------------------------------------------------------------
# Mandatory Pre-Update / Pre-Uninstall / Manual Full Backup
# Produces BOTH:
#   1. PostgreSQL SQL Dump (.sql)
#   2. Full Application + Data Archive (.tar.gz)
#   3. SSL Root CA copy (if exists)
# ------------------------------------------------------------------------------

create_full_backup() {
    local tag="${1:-manual}"
    local ts
    ts=$(date +"%Y%m%d_%H%M%S")
    mkdir -p "${BACKUP_DIR}"
    chmod 700 "${BACKUP_DIR}"

    local sql_file="${BACKUP_DIR}/accounting_db_${tag}_${ts}.sql"
    local tar_file="${BACKUP_DIR}/accounting_files_${tag}_${ts}.tar.gz"
    local port
    port=$(get_current_port)
    local db_url
    db_url=$(get_env_value "DATABASE_URL" "")

    echo -e "\n${BLUE}[BACKUP] Starting mandatory full backup (reason: ${tag})...${NC}"

    # 1. Generate PostgreSQL .sql Dump
    local sql_ok=0
    if [ -n "$db_url" ] && command -v pg_dump >/dev/null 2>&1; then
        echo -e "${DIM}  -> Exporting external/native PostgreSQL via pg_dump...${NC}"
        if pg_dump "$db_url" --no-owner --no-privileges > "${sql_file}" 2>/dev/null && [ -s "${sql_file}" ]; then
            sql_ok=1
        fi
    fi

    # Fallback / Built-in PGlite: export via running local API first (avoids PGlite lock conflict)
    if [ "$sql_ok" -eq 0 ] && systemctl is-active --quiet "${SERVICE_NAME}" 2>/dev/null; then
        echo -e "${DIM}  -> Exporting PostgreSQL SQL dump from active server engine...${NC}"
        if curl -fsS --max-time 20 "http://127.0.0.1:${port}/api/backup/sql" -o "${sql_file}" 2>/dev/null && [ -s "${sql_file}" ]; then
            sql_ok=1
        fi
    fi

    # Offline PGlite SQL dump fallback if service is stopped or endpoint protected
    local stopped_for_backup=0
    if [ "$sql_ok" -eq 0 ] && [ -f "${INSTALL_DIR}/postgres-engine.cjs" ] && command -v node >/dev/null 2>&1; then
        echo -e "${DIM}  -> Running offline PostgreSQL SQL dump generator...${NC}"
        if systemctl is-active --quiet "${SERVICE_NAME}" 2>/dev/null; then
            stopped_for_backup=1
            systemctl stop "${SERVICE_NAME}" >/dev/null 2>&1 || true
            sleep 1
        fi

        if (cd "${INSTALL_DIR}" && BACKUP_OUT="${sql_file}" node -e "
            const fs = require('fs');
            const path = require('path');
            const { UnifiedPostgresEngine } = require('./postgres-engine.cjs');
            (async () => {
              const engine = new UnifiedPostgresEngine({
                dataDir: process.env.DATA_DIR || path.join(process.cwd(), 'data'),
                pgDataDir: process.env.POSTGRES_DATA_DIR,
              });
              const sql = await engine.generateSqlBackup();
              fs.writeFileSync(process.env.BACKUP_OUT, sql, 'utf8');
              await engine.close();
            })().catch((e) => { console.error(e); process.exit(1); });
        ") 2>/dev/null && [ -s "${sql_file}" ]; then
            sql_ok=1
        fi
    fi

    if [ "$sql_ok" -eq 1 ]; then
        chmod 600 "${sql_file}"
        echo -e "${GREEN}  [OK] PostgreSQL SQL Backup : ${sql_file} ($(du -h "${sql_file}" | cut -f1))${NC}"
    else
        rm -f "${sql_file}"
        echo -e "${YELLOW}  [WARN] Could not produce standalone .sql dump (database may not be initialized yet).${NC}"
    fi

    # 2. Full Application + Data Archive (.tar.gz)
    local tar_ok=0
    if [ -d "${INSTALL_DIR}" ]; then
        echo -e "${DIM}  -> Archiving application data, PostgreSQL files, and configuration...${NC}"
        local tar_err=""
        local tar_rc=0
        tar_err=$(tar --warning=no-file-changed --warning=no-file-removed --ignore-failed-read \
            -czf "${tar_file}" \
            --exclude='node_modules' \
            --exclude='.git' \
            --exclude='release' \
            --exclude='release-client' \
            --exclude='release-server' \
            --exclude='src-tauri/target' \
            -C "$(dirname "${INSTALL_DIR}")" "$(basename "${INSTALL_DIR}")" 2>&1) || tar_rc=$?

        # GNU tar returns 0 on clean archive and 1 if a live file changed while reading
        if { [ "$tar_rc" -eq 0 ] || [ "$tar_rc" -eq 1 ]; } && [ -s "${tar_file}" ] && gzip -t "${tar_file}" 2>/dev/null; then
            chmod 600 "${tar_file}"
            echo -e "${GREEN}  [OK] Full Data Archive     : ${tar_file} ($(du -h "${tar_file}" | cut -f1))${NC}"
            tar_ok=1
        else
            rm -f "${tar_file}"
            echo -e "${RED}  [ERROR] Failed to create .tar.gz archive (exit code: ${tar_rc})!${NC}"
            [ -n "$tar_err" ] && echo -e "${YELLOW}  [DETAIL] ${tar_err}${NC}"
        fi
    else
        tar_ok=1
    fi

    # Restore service if we stopped it for a clean snapshot
    if [ "$stopped_for_backup" -eq 1 ]; then
        systemctl start "${SERVICE_NAME}" >/dev/null 2>&1 || true
    fi

    if [ "$tar_ok" -ne 1 ]; then
        return 1
    fi

    # 3. Preserve Offline SSL Root CA (for Iran-Resilient SSL longevity)
    if [ -d "${SSL_CA_DIR}" ]; then
        mkdir -p "${BACKUP_DIR}/ssl-ca"
        chmod 700 "${BACKUP_DIR}/ssl-ca"
        cp -a "${SSL_CA_DIR}/." "${BACKUP_DIR}/ssl-ca/" 2>/dev/null || true
        echo -e "${GREEN}  [OK] Offline SSL Root CA   : ${BACKUP_DIR}/ssl-ca/${NC}"
    fi

    return 0
}

# ------------------------------------------------------------------------------
# Iran National-Intranet Resilient SSL Engine
# ------------------------------------------------------------------------------

ensure_offline_ca_and_cert() {
    local domain="$1"
    local server_ip
    server_ip=$(get_server_ip)

    mkdir -p "${SSL_CA_DIR}" "${SSL_OFFLINE_DIR}" "${SSL_CUSTOM_DIR}" "${SSL_ACTIVE_DIR}"
    chmod 700 "${SSL_ROOT}" "${SSL_CA_DIR}" "${SSL_OFFLINE_DIR}" "${SSL_CUSTOM_DIR}"

    # Step A: Permanent 10-Year Private Root CA (reused if already generated)
    if [ ! -f "${SSL_CA_DIR}/accounting-root-ca.key" ] || [ ! -f "${SSL_CA_DIR}/accounting-root-ca.crt" ]; then
        echo -e "${BLUE}[SSL] Generating permanent 10-year Offline Root CA...${NC}"
        openssl genrsa -out "${SSL_CA_DIR}/accounting-root-ca.key" 4096 2>/dev/null
        chmod 600 "${SSL_CA_DIR}/accounting-root-ca.key"

        openssl req -x509 -new -nodes \
            -key "${SSL_CA_DIR}/accounting-root-ca.key" \
            -sha256 -days 3650 \
            -subj "/C=IR/O=Hesabdari-Meh Accounting/CN=Hesabdari-Meh Offline Root CA" \
            -out "${SSL_CA_DIR}/accounting-root-ca.crt" 2>/dev/null
        chmod 644 "${SSL_CA_DIR}/accounting-root-ca.crt"
    fi

    # Step B: Permanent 10-Year SAN Leaf Certificate for Domain + Server IP
    echo -e "${BLUE}[SSL] Generating 10-year Offline SAN certificate for ${domain} (IP: ${server_ip})...${NC}"
    local ext_file="${SSL_OFFLINE_DIR}/san.ext"
    cat <<EOF > "${ext_file}"
authorityKeyIdentifier=keyid,issuer
basicConstraints=CA:FALSE
keyUsage = digitalSignature, nonRepudiation, keyEncipherment, dataEncipherment
extendedKeyUsage = serverAuth
subjectAltName = @alt_names

[alt_names]
DNS.1 = ${domain}
DNS.2 = www.${domain}
IP.1 = ${server_ip}
IP.2 = 127.0.0.1
EOF

    openssl genrsa -out "${SSL_OFFLINE_DIR}/privkey.pem" 2048 2>/dev/null
    chmod 600 "${SSL_OFFLINE_DIR}/privkey.pem"

    openssl req -new \
        -key "${SSL_OFFLINE_DIR}/privkey.pem" \
        -subj "/C=IR/O=Hesabdari-Meh Accounting/CN=${domain}" \
        -out "${SSL_OFFLINE_DIR}/server.csr" 2>/dev/null

    openssl x509 -req \
        -in "${SSL_OFFLINE_DIR}/server.csr" \
        -CA "${SSL_CA_DIR}/accounting-root-ca.crt" \
        -CAkey "${SSL_CA_DIR}/accounting-root-ca.key" \
        -CAcreateserial \
        -out "${SSL_OFFLINE_DIR}/cert.pem" \
        -days 3650 -sha256 \
        -extfile "${ext_file}" 2>/dev/null

    cat "${SSL_OFFLINE_DIR}/cert.pem" "${SSL_CA_DIR}/accounting-root-ca.crt" > "${SSL_OFFLINE_DIR}/fullchain.pem"
    chmod 644 "${SSL_OFFLINE_DIR}/fullchain.pem" "${SSL_OFFLINE_DIR}/cert.pem"
    rm -f "${SSL_OFFLINE_DIR}/server.csr" "${ext_file}"

    # Publish public Root CA cert so client devices can import it easily
    mkdir -p "${INSTALL_DIR}/public"
    cp -f "${SSL_CA_DIR}/accounting-root-ca.crt" "${INSTALL_DIR}/public/ca-cert.crt"
    chmod 644 "${INSTALL_DIR}/public/ca-cert.crt"
    if [ -d "${INSTALL_DIR}/dist" ]; then
        cp -f "${SSL_CA_DIR}/accounting-root-ca.crt" "${INSTALL_DIR}/dist/ca-cert.crt"
        chmod 644 "${INSTALL_DIR}/dist/ca-cert.crt"
    fi
}

activate_ssl_target() {
    local target="$1"  # letsencrypt | offline | custom
    local domain="$2"

    mkdir -p "${SSL_ACTIVE_DIR}"
    case "$target" in
        letsencrypt)
            if [ -f "/etc/letsencrypt/live/${domain}/fullchain.pem" ] && [ -f "/etc/letsencrypt/live/${domain}/privkey.pem" ]; then
                ln -sfn "/etc/letsencrypt/live/${domain}/fullchain.pem" "${SSL_ACTIVE_DIR}/fullchain.pem"
                ln -sfn "/etc/letsencrypt/live/${domain}/privkey.pem" "${SSL_ACTIVE_DIR}/privkey.pem"
                return 0
            fi
            return 1
            ;;
        offline)
            ln -sfn "${SSL_OFFLINE_DIR}/fullchain.pem" "${SSL_ACTIVE_DIR}/fullchain.pem"
            ln -sfn "${SSL_OFFLINE_DIR}/privkey.pem" "${SSL_ACTIVE_DIR}/privkey.pem"
            return 0
            ;;
        custom)
            ln -sfn "${SSL_CUSTOM_DIR}/fullchain.pem" "${SSL_ACTIVE_DIR}/fullchain.pem"
            ln -sfn "${SSL_CUSTOM_DIR}/privkey.pem" "${SSL_ACTIVE_DIR}/privkey.pem"
            return 0
            ;;
        *)
            return 1
            ;;
    esac
}

write_nginx_https_config() {
    local domain="$1"
    local port="$2"
    local conf_path
    conf_path=$(get_nginx_conf_path)
    mkdir -p /var/www/certbot

    cat <<EOF > "${conf_path}"
# Hesabdari-Meh Accounting System - Iran National-Intranet Resilient HTTPS Proxy
server {
    listen 80;
    listen [::]:80;
    server_name ${domain};

    # ACME challenge for Let's Encrypt renewal when international internet is reachable
    location /.well-known/acme-challenge/ {
        root /var/www/certbot;
    }

    # Allow 1-click Root CA download over HTTP for initial device trust
    location = /ca-cert.crt {
        alias ${SSL_CA_DIR}/accounting-root-ca.crt;
        default_type application/x-x509-ca-cert;
        add_header Content-Disposition 'attachment; filename="hesabdari-meh-root-ca.crt"';
    }

    location / {
        return 301 https://\$host\$request_uri;
    }
}

server {
    listen 443 ssl http2;
    listen [::]:443 ssl http2;
    server_name ${domain};

    ssl_certificate     ${SSL_ACTIVE_DIR}/fullchain.pem;
    ssl_certificate_key ${SSL_ACTIVE_DIR}/privkey.pem;

    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_prefer_server_ciphers on;
    ssl_session_cache shared:SSL:10m;
    ssl_session_timeout 1d;

    # CRITICAL FOR IRAN NATIONAL INTRANET:
    # Disable OCSP stapling so clients never hang trying to reach foreign OCSP servers.
    ssl_stapling off;
    ssl_stapling_verify off;

    client_max_body_size 50M;

    # Root CA certificate download endpoint
    location = /ca-cert.crt {
        alias ${SSL_CA_DIR}/accounting-root-ca.crt;
        default_type application/x-x509-ca-cert;
        add_header Content-Disposition 'attachment; filename="hesabdari-meh-root-ca.crt"';
    }

    location / {
        proxy_pass http://127.0.0.1:${port};
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_read_timeout 300s;
        proxy_send_timeout 300s;
    }
}
EOF

    if [ -d "/etc/nginx/sites-enabled" ]; then
        ln -sfn "${conf_path}" "/etc/nginx/sites-enabled/${SERVICE_NAME}"
        rm -f /etc/nginx/sites-enabled/default
    fi

    if nginx -t >/dev/null 2>&1; then
        systemctl enable nginx >/dev/null 2>&1 || true
        systemctl reload nginx 2>/dev/null || systemctl restart nginx
        return 0
    else
        echo -e "${RED}[ERROR] Nginx configuration syntax check failed:${NC}"
        nginx -t
        return 1
    fi
}

install_ssl_watchdog() {
    cat <<'EOF' > "${SSL_WATCHDOG_BIN}"
#!/usr/bin/env bash
# Hesabdari-Meh Iran National-Intranet SSL Watchdog
# Automatically renews Let's Encrypt when international internet is up, and
# seamlessly fails over to the 10-year Offline CA cert if international internet
# is disconnected ("National Intranet") so HTTPS never expires or goes down.

set -u

SSL_ROOT="/etc/accounting-ssl"
SSL_META="${SSL_ROOT}/ssl.conf"
SSL_ACTIVE="${SSL_ROOT}/active"
SSL_OFFLINE="${SSL_ROOT}/offline"
LOG_FILE="/var/log/accounting-ssl-watchdog.log"

log_msg() {
    printf '[%s] %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$1" >> "${LOG_FILE}"
}

[ -f "${SSL_META}" ] || exit 0
# shellcheck disable=SC1090
source "${SSL_META}"

[ "${SSL_MODE:-}" = "hybrid" ] || exit 0
[ -n "${DOMAIN:-}" ] || exit 0

LE_FULL="/etc/letsencrypt/live/${DOMAIN}/fullchain.pem"
LE_KEY="/etc/letsencrypt/live/${DOMAIN}/privkey.pem"

cert_valid_for_seconds() {
    local cert_path="$1"
    local secs="$2"
    [ -f "$cert_path" ] && openssl x509 -checkend "$secs" -noout -in "$cert_path" >/dev/null 2>&1
}

# Attempt Let's Encrypt renewal if cert is missing or within 30 days of expiry
if ! cert_valid_for_seconds "${LE_FULL}" 2592000; then
    log_msg "Let's Encrypt certificate missing or within 30 days of expiry. Attempting renewal..."
    if command -v certbot >/dev/null 2>&1; then
        if [ -f "${LE_FULL}" ]; then
            certbot renew --quiet --webroot -w /var/www/certbot >/dev/null 2>&1 || true
        else
            certbot certonly --webroot -w /var/www/certbot -d "${DOMAIN}" \
                --non-interactive --agree-tos --register-unsafely-without-email >/dev/null 2>&1 || true
        fi
    fi
fi

# Decide active symlink target:
# If LE cert is valid for at least 48 hours -> use Public LE cert.
# Otherwise (National Intranet blackout / LE unreachable) -> switch to 10-year Offline CA cert!
CURRENT_TARGET=$(readlink -f "${SSL_ACTIVE}/fullchain.pem" 2>/dev/null || echo "")

if cert_valid_for_seconds "${LE_FULL}" 172800 && [ -f "${LE_KEY}" ]; then
    DESIRED_TARGET=$(readlink -f "${LE_FULL}")
    if [ "${CURRENT_TARGET}" != "${DESIRED_TARGET}" ]; then
        ln -sfn "${LE_FULL}" "${SSL_ACTIVE}/fullchain.pem"
        ln -sfn "${LE_KEY}" "${SSL_ACTIVE}/privkey.pem"
        if nginx -t >/dev/null 2>&1; then
            systemctl reload nginx >/dev/null 2>&1 || true
            log_msg "Switched active HTTPS certificate to valid Public Let's Encrypt certificate."
        fi
    fi
else
    DESIRED_TARGET=$(readlink -f "${SSL_OFFLINE}/fullchain.pem")
    if [ "${CURRENT_TARGET}" != "${DESIRED_TARGET}" ] && [ -f "${SSL_OFFLINE}/fullchain.pem" ]; then
        ln -sfn "${SSL_OFFLINE}/fullchain.pem" "${SSL_ACTIVE}/fullchain.pem"
        ln -sfn "${SSL_OFFLINE}/privkey.pem" "${SSL_ACTIVE}/privkey.pem"
        if nginx -t >/dev/null 2>&1; then
            systemctl reload nginx >/dev/null 2>&1 || true
            log_msg "FAILOVER: International renewal unavailable or cert expiring soon. Switched to 10-year Offline CA certificate!"
        fi
    fi
fi
EOF

    chmod 755 "${SSL_WATCHDOG_BIN}"

    cat <<EOF > "${SSL_WATCHDOG_CRON}"
# Run Hesabdari-Meh Iran-Resilient SSL Watchdog every 6 hours
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/sbin:/bin:/usr/sbin:/usr/bin
17 */6 * * * root ${SSL_WATCHDOG_BIN}
EOF
    chmod 644 "${SSL_WATCHDOG_CRON}"
}

setup_domain_ssl() {
    echo -e "\n${CYAN}================================================================${NC}"
    echo -e "${WHITE}   Domain & Iran National-Intranet Resilient SSL Setup          ${NC}"
    echo -e "${CYAN}================================================================${NC}"
    echo -e "${DIM}Standard Let's Encrypt certificates expire after 90 days if international"
    echo -e "internet is disconnected. This wizard builds a permanent 10-year Offline"
    echo -e "Root CA & SAN certificate and disables OCSP stapling so HTTPS stays"
    echo -e "permanently alive even during National Intranet cutoffs.${NC}\n"

    local current_domain
    current_domain=$(get_current_domain)
    local domain=""

    while true; do
        read_input "Enter your Domain Name (e.g., acc.example.ir) [${current_domain}]: " domain "${current_domain}"
        domain=$(echo "$domain" | tr '[:upper:]' '[:lower:]' | tr -d ' ')
        if validate_domain "$domain"; then
            break
        fi
        echo -e "${RED}[ERROR] Invalid domain format. Example: acc.mydomain.ir${NC}"
    done

    local port
    port=$(get_current_port)

    echo ""
    echo -e "${WHITE}Select SSL Certificate Strategy:${NC}"
    echo -e "  ${GREEN}1)${NC} Hybrid Iran-Resilient SSL ${YELLOW}(Recommended)${NC}"
    echo -e "     ${DIM}Public Let's Encrypt + Permanent 10-Year Offline CA automatic failover via Watchdog.${NC}"
    echo -e "  ${GREEN}2)${NC} Permanent 10-Year Offline / National-Intranet CA Only"
    echo -e "     ${DIM}Zero international internet dependency. Works immediately & never expires for 10 years.${NC}"
    echo -e "  ${GREEN}3)${NC} Import Existing Custom / Iranian CA Certificate (.crt & .key)"
    echo -e "     ${DIM}Use a certificate purchased from an Iranian or private CA.${NC}"
    echo ""

    local ssl_choice=""
    read_input "Choose SSL mode [1-3] (default 1): " ssl_choice "1"

    # Always prepare the 10-year offline CA & SAN cert as permanent safety net
    ensure_offline_ca_and_cert "$domain"
    open_firewall_port 80
    open_firewall_port 443

    local mode_label="hybrid"

    case "$ssl_choice" in
        1)
            mode_label="hybrid"
            local le_email=""
            read_input "Email for Let's Encrypt alerts (optional, press Enter to skip): " le_email ""

            # First activate offline cert + write Nginx config so HTTP /.well-known/acme-challenge works cleanly
            activate_ssl_target "offline" "$domain"
            write_nginx_https_config "$domain" "$port"

            echo -e "\n${BLUE}[SSL] Requesting Public Let's Encrypt certificate via webroot...${NC}"
            local certbot_ok=0
            if [ -n "$le_email" ]; then
                if certbot certonly --webroot -w /var/www/certbot -d "$domain" --non-interactive --agree-tos --email "$le_email"; then
                    certbot_ok=1
                fi
            else
                if certbot certonly --webroot -w /var/www/certbot -d "$domain" --non-interactive --agree-tos --register-unsafely-without-email; then
                    certbot_ok=1
                fi
            fi

            if [ "$certbot_ok" -eq 1 ] && activate_ssl_target "letsencrypt" "$domain"; then
                systemctl reload nginx 2>/dev/null || systemctl restart nginx
                echo -e "${GREEN}[OK] Public Let's Encrypt certificate activated!${NC}"
                echo -e "${GREEN}[OK] 10-Year Offline CA standby certificate is armed for National Intranet failover.${NC}"
            else
                echo -e "${YELLOW}[WARN] Let's Encrypt could not be issued right now (DNS or international access issue).${NC}"
                echo -e "${GREEN}[OK] Activated Permanent 10-Year Offline CA certificate immediately so HTTPS works now!${NC}"
                echo -e "${DIM}     The SSL Watchdog will automatically obtain Let's Encrypt once reachable.${NC}"
            fi
            ;;
        2)
            mode_label="offline"
            activate_ssl_target "offline" "$domain"
            write_nginx_https_config "$domain" "$port"
            echo -e "${GREEN}[OK] Permanent 10-Year Offline / National-Intranet SSL activated!${NC}"
            ;;
        3)
            mode_label="custom"
            local cert_src=""
            local key_src=""
            read_input "Full path to certificate/fullchain file (.crt/.pem): " cert_src ""
            read_input "Full path to private key file (.key/.pem): " key_src ""

            if [ ! -f "$cert_src" ] || [ ! -f "$key_src" ]; then
                echo -e "${RED}[ERROR] Certificate or private key file not found. Falling back to 10-year Offline CA.${NC}"
                mode_label="offline"
                activate_ssl_target "offline" "$domain"
            else
                cp -f "$cert_src" "${SSL_CUSTOM_DIR}/fullchain.pem"
                cp -f "$key_src" "${SSL_CUSTOM_DIR}/privkey.pem"
                chmod 644 "${SSL_CUSTOM_DIR}/fullchain.pem"
                chmod 600 "${SSL_CUSTOM_DIR}/privkey.pem"
                activate_ssl_target "custom" "$domain"
                echo -e "${GREEN}[OK] Custom SSL certificate imported and activated.${NC}"
            fi
            write_nginx_https_config "$domain" "$port"
            ;;
        *)
            echo -e "${RED}[ERROR] Invalid selection.${NC}"
            return 1
            ;;
    esac

    cat <<EOF > "${SSL_META_FILE}"
DOMAIN=${domain}
SSL_MODE=${mode_label}
UPDATED_AT=$(date -u +"%Y-%m-%dT%H:%M:%SZ")
EOF
    chmod 644 "${SSL_META_FILE}"

    install_ssl_watchdog

    echo -e "\n${CYAN}----------------------------------------------------------------${NC}"
    echo -e "${GREEN}HTTPS Endpoint      :${NC} https://${domain}"
    echo -e "${GREEN}SSL Mode            :${NC} ${mode_label}"
    echo -e "${GREEN}OCSP Stapling       :${NC} OFF (Iran National-Intranet optimized)"
    echo -e "${GREEN}Offline Root CA URL :${NC} https://${domain}/ca-cert.crt"
    echo -e "${GREEN}Offline Root CA File:${NC} ${SSL_CA_DIR}/accounting-root-ca.crt"
    echo -e "${DIM}Tip: Download ca-cert.crt once on client devices (or enable offline CA"
    echo -e "     trust in the Electron Client) for permanent 10-year green HTTPS.${NC}"
    echo -e "${CYAN}----------------------------------------------------------------${NC}"
}

manage_ssl_watchdog_menu() {
    echo -e "\n${CYAN}================================================================${NC}"
    echo -e "${WHITE}   Iran-Resilient SSL Status & Failover Control                 ${NC}"
    echo -e "${CYAN}================================================================${NC}"

    local domain
    domain=$(get_current_domain)
    local mode
    mode=$(get_ssl_meta "SSL_MODE" "not-configured")

    if [ -z "$domain" ] || [ ! -f "${SSL_ACTIVE_DIR}/fullchain.pem" ]; then
        echo -e "${YELLOW}No SSL certificate is configured yet. Use Option 3 to set up Domain & SSL.${NC}"
        return
    fi

    local target
    target=$(readlink -f "${SSL_ACTIVE_DIR}/fullchain.pem" 2>/dev/null || echo "unknown")
    local issuer
    issuer=$(openssl x509 -in "${SSL_ACTIVE_DIR}/fullchain.pem" -noout -issuer 2>/dev/null | sed 's/^issuer=//')
    local expiry
    expiry=$(openssl x509 -in "${SSL_ACTIVE_DIR}/fullchain.pem" -noout -enddate 2>/dev/null | sed 's/^notAfter=//')

    echo -e "  Domain          : ${GREEN}${domain}${NC}"
    echo -e "  Configured Mode : ${CYAN}${mode}${NC}"
    echo -e "  Active File     : ${DIM}${target}${NC}"
    echo -e "  Issuer          : ${WHITE}${issuer}${NC}"
    echo -e "  Valid Until     : ${GREEN}${expiry}${NC}"
    echo -e "  Root CA URL     : ${CYAN}https://${domain}/ca-cert.crt${NC}"
    echo ""
    echo "  1) Run SSL Watchdog check & auto-renewal now"
    echo "  2) Force switch to Permanent 10-Year Offline CA (National Intranet Mode)"
    echo "  3) Force switch back to Public Let's Encrypt certificate"
    echo "  4) Regenerate 10-Year Offline SAN certificate for ${domain}"
    echo "  0) Back to Main Menu"
    echo ""

    local ch=""
    read_input "Select action [0-4]: " ch "0"
    case "$ch" in
        1)
            if [ -x "${SSL_WATCHDOG_BIN}" ]; then
                "${SSL_WATCHDOG_BIN}"
                echo -e "${GREEN}[OK] SSL Watchdog check completed.${NC}"
            else
                echo -e "${YELLOW}[WARN] Watchdog script not installed yet.${NC}"
            fi
            ;;
        2)
            ensure_offline_ca_and_cert "$domain"
            activate_ssl_target "offline" "$domain"
            systemctl reload nginx 2>/dev/null || systemctl restart nginx
            echo -e "${GREEN}[OK] Switched active HTTPS to 10-Year Offline CA certificate.${NC}"
            ;;
        3)
            if activate_ssl_target "letsencrypt" "$domain"; then
                systemctl reload nginx 2>/dev/null || systemctl restart nginx
                echo -e "${GREEN}[OK] Switched active HTTPS to Public Let's Encrypt certificate.${NC}"
            else
                echo -e "${RED}[ERROR] No valid Let's Encrypt certificate found for ${domain}.${NC}"
            fi
            ;;
        4)
            ensure_offline_ca_and_cert "$domain"
            systemctl reload nginx 2>/dev/null || systemctl restart nginx
            echo -e "${GREEN}[OK] 10-Year Offline SAN certificate regenerated.${NC}"
            ;;
        *)
            ;;
    esac
}

# ------------------------------------------------------------------------------
# Core Actions: Install, Update, Port Change, Complete Uninstall
# ------------------------------------------------------------------------------

install_app() {
    echo -e "\n${CYAN}================================================================${NC}"
    echo -e "${WHITE}   Fresh Installation - Hesabdari-Meh Accounting Server         ${NC}"
    echo -e "${CYAN}================================================================${NC}\n"

    if [ -d "${INSTALL_DIR}" ] && [ -f "${INSTALL_DIR}/package.json" ]; then
        echo -e "${YELLOW}[WARN] An existing installation was detected at ${INSTALL_DIR}.${NC}"
        local confirm_reinstall=""
        read_input "Create a full backup and reinstall cleanly? [y/N]: " confirm_reinstall "n"
        if [[ ! "$confirm_reinstall" =~ ^[Yy]$ ]]; then
            echo -e "${DIM}Installation canceled.${NC}"
            return
        fi
        create_full_backup "pre_reinstall"
    fi

    # 1. Configure Port
    local selected_port=""
    while true; do
        read_input "Enter Web Server Port [${DEFAULT_PORT}]: " selected_port "${DEFAULT_PORT}"
        if validate_port "$selected_port"; then
            break
        fi
        echo -e "${RED}[ERROR] Port must be a number between 1 and 65535.${NC}"
    done

    # 2. Configure PostgreSQL Mode
    echo ""
    echo -e "${WHITE}Select PostgreSQL Database Engine:${NC}"
    echo -e "  ${GREEN}1)${NC} Built-in Zero-Config PostgreSQL (PGlite — stored in data/pgdata)"
    echo -e "  ${GREEN}2)${NC} Local Native PostgreSQL Server (auto-installs PostgreSQL + creates DB)"
    echo ""
    local db_choice=""
    read_input "Select database engine [1-2] (default 1): " db_choice "1"

    # 3. Install OS Prerequisites & Node.js
    install_system_dependencies

    # 4. Clone or Copy Source Code
    mkdir -p "$(dirname "${INSTALL_DIR}")"
    if [ -d "${INSTALL_DIR}/.git" ]; then
        echo -e "${BLUE}[INFO] Updating repository in ${INSTALL_DIR}...${NC}"
        (
            cd "${INSTALL_DIR}" &&
            git remote set-url origin "${GIT_REPO}" &&
            git fetch --all &&
            DEFAULT_BRANCH=$(git remote show origin 2>/dev/null | awk '/HEAD branch/ {print $NF}') &&
            git reset --hard "origin/${DEFAULT_BRANCH:-main}"
        )
    else
        local tmp_data=""
        if [ -d "${INSTALL_DIR}/data" ]; then
            tmp_data="/tmp/accounting_preserve_data_$(date +%s)"
            cp -a "${INSTALL_DIR}/data" "${tmp_data}"
        fi
        rm -rf "${INSTALL_DIR}"
        echo -e "${BLUE}[INFO] Cloning repository from ${GIT_REPO}...${NC}"
        git clone "${GIT_REPO}" "${INSTALL_DIR}"
        if [ -n "$tmp_data" ] && [ -d "$tmp_data" ]; then
            mkdir -p "${INSTALL_DIR}/data"
            cp -a "${tmp_data}/." "${INSTALL_DIR}/data/"
            rm -rf "${tmp_data}"
        fi
    fi

    # 5. Write Base .env
    set_env_value "PORT" "${selected_port}"
    set_env_value "HOST" "0.0.0.0"
    set_env_value "NODE_ENV" "production"
    set_env_value "DATA_DIR" "${INSTALL_DIR}/data"

    if [ "$db_choice" = "2" ]; then
        setup_native_postgresql
    fi

    # 6. Install Dependencies & Build Frontend
    echo -e "${BLUE}[INFO] Installing Node.js dependencies...${NC}"
    (cd "${INSTALL_DIR}" && npm install --no-audit --no-fund)

    echo -e "${BLUE}[INFO] Building production bundle...${NC}"
    (cd "${INSTALL_DIR}" && npm run build)

    # 7. Create Systemd Service, Firewall Rules & Global CLI
    write_systemd_service "${selected_port}"
    open_firewall_port "${selected_port}"
    install_cli_shortcut

    systemctl restart "${SERVICE_NAME}"

    if wait_for_health "${selected_port}"; then
        echo -e "\n${GREEN}[SUCCESS] Accounting Server is online and healthy on port ${selected_port}!${NC}"
    else
        echo -e "\n${YELLOW}[WARN] Service started but health probe timed out. Check logs via Option 9.${NC}"
    fi

    local server_ip
    server_ip=$(get_server_ip)
    echo -e "  Direct LAN / IP Access : ${CYAN}http://${server_ip}:${selected_port}${NC}"
    echo -e "  Management Command     : ${WHITE}accounting${NC}"

    # 8. Optional Domain & Iran-Resilient SSL Setup right during Installation
    echo ""
    local want_ssl=""
    read_input "Configure Domain & Iran-Resilient SSL Certificate now? [Y/n]: " want_ssl "y"
    if [[ "$want_ssl" =~ ^[Yy]$ ]]; then
        setup_domain_ssl
    fi
}

update_app() {
    echo -e "\n${CYAN}================================================================${NC}"
    echo -e "${WHITE}   Safe Application Update (With Mandatory Pre-Update Backup)   ${NC}"
    echo -e "${CYAN}================================================================${NC}"

    if [ ! -d "${INSTALL_DIR}" ]; then
        echo -e "${RED}[ERROR] Installation not found at ${INSTALL_DIR}. Run Option 1 first.${NC}"
        return 1
    fi

    # Ask user BEFORE starting backup/update whether to use default or a custom GitHub link
    local current_origin=""
    if [ -d "${INSTALL_DIR}/.git" ]; then
        current_origin=$(git -C "${INSTALL_DIR}" remote get-url origin 2>/dev/null || true)
    fi
    local default_repo="${GIT_REPO}"
    if [ -n "${current_origin}" ] && [ "${current_origin}" != "${GIT_REPO}" ]; then
        echo -e "\n${YELLOW}Current saved origin:${NC} ${current_origin}"
        echo -e "${DIM}Built-in default repo:${NC} ${GIT_REPO}"
    fi

    echo -e "\n${WHITE}Select GitHub repository source for update:${NC}"
    echo -e "  ${GREEN}1)${NC} Default GitHub repository (${default_repo})"
    if [ -n "${current_origin}" ] && [ "${current_origin}" != "${default_repo}" ]; then
        echo -e "  ${GREEN}2)${NC} Current saved repository (${current_origin})"
        echo -e "  ${CYAN}3)${NC} Enter a new custom GitHub link"
    else
        echo -e "  ${CYAN}2)${NC} Enter a new custom GitHub link"
    fi

    local target_repo="${default_repo}"
    local repo_choice=""
    if [ -n "${current_origin}" ] && [ "${current_origin}" != "${default_repo}" ]; then
        read_input "Choose source [1-3] (default 2): " repo_choice "2"
        if [ "${repo_choice}" = "2" ]; then
            target_repo="${current_origin}"
        elif [ "${repo_choice}" = "3" ]; then
            repo_choice="custom"
        else
            target_repo="${default_repo}"
        fi
    else
        read_input "Choose source [1-2] (default 1): " repo_choice "1"
        if [ "${repo_choice}" = "2" ]; then
            repo_choice="custom"
        else
            target_repo="${default_repo}"
        fi
    fi

    if [ "${repo_choice}" = "custom" ]; then
        local custom_repo=""
        while true; do
            read_input "Enter new GitHub repository URL (https://github.com/user/repo.git): " custom_repo ""
            custom_repo=$(printf '%s' "${custom_repo}" | tr -d '\r' | sed 's/^[[:space:]]*//;s/[[:space:]]*$//')
            if [ -z "${custom_repo}" ]; then
                echo -e "${YELLOW}[INFO] Empty URL — update cancelled.${NC}"
                return 0
            fi
            if [[ "${custom_repo}" =~ ^https?://[A-Za-z0-9._-]+(:[0-9]+)?/[A-Za-z0-9._/@-]+$ ]]; then
                target_repo="${custom_repo}"
                break
            else
                echo -e "${RED}[ERROR] Invalid repository URL. Must start with https:// or http:// and contain no spaces or special shell characters.${NC}"
            fi
        done
    fi

    echo -e "${BLUE}[INFO] Update source selected:${NC} ${target_repo}"

    # MANDATORY PRE-UPDATE BACKUP
    if ! create_full_backup "pre_update"; then
        echo -e "${RED}[ERROR] Mandatory pre-update backup failed. Update aborted to protect your data.${NC}"
        return 1
    fi

    echo -e "\n${BLUE}[UPDATE] Stopping ${SERVICE_NAME} service...${NC}"
    systemctl stop "${SERVICE_NAME}" 2>/dev/null || true

    # Preserve .env and offline Root CA cert
    local tmp_env="/tmp/accounting_env_$(date +%s)"
    [ -f "${INSTALL_DIR}/.env" ] && cp -a "${INSTALL_DIR}/.env" "${tmp_env}"

    echo -e "${BLUE}[UPDATE] Pulling latest code from ${target_repo}...${NC}"
    if [ -d "${INSTALL_DIR}/.git" ]; then
        if ! (
            cd "${INSTALL_DIR}" &&
            git remote set-url origin "${target_repo}" &&
            git fetch --all &&
            DEFAULT_BRANCH=$(git remote show origin 2>/dev/null | awk '/HEAD branch/ {print $NF}') &&
            git reset --hard "origin/${DEFAULT_BRANCH:-main}"
        ); then
            echo -e "${RED}[ERROR] Failed to pull code from ${target_repo}. Restoring service...${NC}"
            [ -f "${tmp_env}" ] && mv -f "${tmp_env}" "${INSTALL_DIR}/.env" && chmod 600 "${INSTALL_DIR}/.env"
            systemctl start "${SERVICE_NAME}" 2>/dev/null || true
            return 1
        fi
    else
        echo -e "${RED}[ERROR] ${INSTALL_DIR} is not a git repository.${NC}"
        [ -f "${tmp_env}" ] && mv -f "${tmp_env}" "${INSTALL_DIR}/.env"
        systemctl start "${SERVICE_NAME}" 2>/dev/null || true
        return 1
    fi

    [ -f "${tmp_env}" ] && mv -f "${tmp_env}" "${INSTALL_DIR}/.env" && chmod 600 "${INSTALL_DIR}/.env"

    echo -e "${BLUE}[UPDATE] Installing dependencies and building frontend...${NC}"
    (cd "${INSTALL_DIR}" && npm install --no-audit --no-fund && npm run build)

    # Restore published Root CA file into dist/public if present
    if [ -f "${SSL_CA_DIR}/accounting-root-ca.crt" ]; then
        mkdir -p "${INSTALL_DIR}/public"
        cp -f "${SSL_CA_DIR}/accounting-root-ca.crt" "${INSTALL_DIR}/public/ca-cert.crt"
        [ -d "${INSTALL_DIR}/dist" ] && cp -f "${SSL_CA_DIR}/accounting-root-ca.crt" "${INSTALL_DIR}/dist/ca-cert.crt"
    fi

    local port
    port=$(get_current_port)
    write_systemd_service "${port}"
    install_cli_shortcut

    echo -e "${BLUE}[UPDATE] Starting ${SERVICE_NAME} service...${NC}"
    systemctl restart "${SERVICE_NAME}"

    if wait_for_health "${port}"; then
        echo -e "\n${GREEN}[SUCCESS] Update completed cleanly! Server is live on port ${port}.${NC}"
        echo -e "${DIM}Pre-update backups are safely stored in: ${BACKUP_DIR}${NC}"
    else
        echo -e "\n${RED}[ERROR] Server failed health check after update. Check logs (Option 9).${NC}"
        echo -e "${YELLOW}You can restore from your pre-update backup in ${BACKUP_DIR}.${NC}"
    fi
}

change_server_port() {
    echo -e "\n${CYAN}================================================================${NC}"
    echo -e "${WHITE}   Change Server Web Port                                       ${NC}"
    echo -e "${CYAN}================================================================${NC}"

    if [ ! -d "${INSTALL_DIR}" ]; then
        echo -e "${RED}[ERROR] Application is not installed.${NC}"
        return 1
    fi

    local old_port
    old_port=$(get_current_port)
    local new_port=""

    while true; do
        read_input "Enter new Web Port (current: ${old_port}): " new_port "${old_port}"
        if validate_port "$new_port"; then
            break
        fi
        echo -e "${RED}[ERROR] Invalid port. Must be 1-65535.${NC}"
    done

    set_env_value "PORT" "${new_port}"
    write_systemd_service "${new_port}"
    open_firewall_port "${new_port}"

    if [ "$old_port" != "$new_port" ]; then
        close_firewall_port "${old_port}"
    fi

    # Update Nginx upstream port if domain is configured
    local domain
    domain=$(get_current_domain)
    if [ -n "$domain" ]; then
        local conf_path
        conf_path=$(get_nginx_conf_path)
        if [ -f "$conf_path" ]; then
            sed -i "s|proxy_pass http://127\.0\.0\.1:[0-9]\+;|proxy_pass http://127.0.0.1:${new_port};|g" "$conf_path"
            nginx -t >/dev/null 2>&1 && systemctl reload nginx >/dev/null 2>&1 || true
        fi
    fi

    systemctl restart "${SERVICE_NAME}"

    if wait_for_health "${new_port}"; then
        echo -e "${GREEN}[OK] Server port updated to ${new_port} and service restarted.${NC}"
    else
        echo -e "${YELLOW}[WARN] Port updated to ${new_port}, but service did not respond yet. Check logs.${NC}"
    fi
}

restore_backup_menu() {
    echo -e "\n${CYAN}================================================================${NC}"
    echo -e "${WHITE}   Restore Backup (.sql or .tar.gz)                             ${NC}"
    echo -e "${CYAN}================================================================${NC}"

    if [ ! -d "${BACKUP_DIR}" ] || [ -z "$(ls -A "${BACKUP_DIR}" 2>/dev/null)" ]; then
        echo -e "${YELLOW}No backup files found in ${BACKUP_DIR}.${NC}"
        return
    fi

    echo -e "${WHITE}Available backups in ${BACKUP_DIR}:${NC}\n"
    local files=()
    local idx=1
    while IFS= read -r f; do
        files+=("$f")
        printf "  %2d) %s (%s)\n" "$idx" "$(basename "$f")" "$(du -h "$f" | cut -f1)"
        idx=$((idx + 1))
    done < <(find "${BACKUP_DIR}" -maxdepth 1 -type f \( -name "*.tar.gz" -o -name "*.sql" \) | sort -r)

    if [ "${#files[@]}" -eq 0 ]; then
        echo -e "${YELLOW}No .sql or .tar.gz backups available.${NC}"
        return
    fi

    echo "   0) Cancel"
    echo ""
    local sel=""
    read_input "Select backup number to restore: " sel "0"
    if [ "$sel" = "0" ] || ! [[ "$sel" =~ ^[0-9]+$ ]] || [ "$sel" -lt 1 ] || [ "$sel" -gt "${#files[@]}" ]; then
        echo -e "${DIM}Restore canceled.${NC}"
        return
    fi

    local chosen="${files[$((sel - 1))]}"
    echo -e "\n${YELLOW}Selected: ${chosen}${NC}"
    local ok=""
    read_input "Take a safety backup first and restore this file? [y/N]: " ok "n"
    if [[ ! "$ok" =~ ^[Yy]$ ]]; then
        return
    fi

    create_full_backup "pre_restore" || true
    systemctl stop "${SERVICE_NAME}" 2>/dev/null || true

    if [[ "$chosen" == *.tar.gz ]]; then
        echo -e "${BLUE}[RESTORE] Extracting archive into $(dirname "${INSTALL_DIR}")...${NC}"
        tar -xzf "$chosen" -C "$(dirname "${INSTALL_DIR}")"
        (cd "${INSTALL_DIR}" && npm install --no-audit --no-fund)
    elif [[ "$chosen" == *.sql ]]; then
        local db_url
        db_url=$(get_env_value "DATABASE_URL" "")
        if [ -n "$db_url" ] && command -v psql >/dev/null 2>&1; then
            echo -e "${BLUE}[RESTORE] Restoring SQL into external/native PostgreSQL...${NC}"
            psql "$db_url" -f "$chosen"
        else
            echo -e "${BLUE}[RESTORE] Restoring SQL into Built-in PostgreSQL engine...${NC}"
            (cd "${INSTALL_DIR}" && RESTORE_IN="$chosen" node -e "
                const fs = require('fs');
                const path = require('path');
                const { UnifiedPostgresEngine } = require('./postgres-engine.cjs');
                (async () => {
                  const sqlText = fs.readFileSync(process.env.RESTORE_IN, 'utf8');
                  const engine = new UnifiedPostgresEngine({
                    dataDir: process.env.DATA_DIR || path.join(process.cwd(), 'data'),
                    pgDataDir: process.env.POSTGRES_DATA_DIR,
                  });
                  await engine.restoreFromSqlDump(sqlText, 'linux_cli_restore');
                  await engine.close();
                })().catch((e) => { console.error(e); process.exit(1); });
            ")
        fi
    fi

    systemctl restart "${SERVICE_NAME}" 2>/dev/null || true
    echo -e "${GREEN}[OK] Restore finished and service restarted.${NC}"
}

complete_uninstall() {
    echo -e "\n${RED}================================================================${NC}"
    echo -e "${WHITE}   COMPLETE UNINSTALL (With Mandatory Pre-Uninstall Backup)     ${NC}"
    echo -e "${RED}================================================================${NC}"
    echo -e "${YELLOW}This will completely remove:${NC}"
    echo "  - Systemd service (${SERVICE_NAME}.service)"
    echo "  - Application files & directory (${INSTALL_DIR})"
    echo "  - Nginx reverse proxy site & symlinks"
    echo "  - SSL Watchdog script & cron jobs"
    echo "  - Global CLI command (${BIN_PATH})"
    echo "  - Optional: SSL certificates, firewall port rules, and native PostgreSQL DB"
    echo ""
    echo -e "${GREEN}SAFETY GUARANTEE:${NC} A full PostgreSQL (.sql) dump AND (.tar.gz) archive"
    echo -e "will be saved to ${CYAN}${BACKUP_DIR}${NC} BEFORE anything is deleted."
    echo ""

    local confirm_word=""
    read_input "Type UNINSTALL in uppercase to confirm complete removal: " confirm_word ""
    if [ "$confirm_word" != "UNINSTALL" ]; then
        echo -e "${DIM}Uninstall canceled. Nothing was modified.${NC}"
        return
    fi

    # 1. MANDATORY PRE-UNINSTALL BACKUP
    if [ -d "${INSTALL_DIR}" ]; then
        if ! create_full_backup "pre_uninstall"; then
            echo -e "${RED}[ERROR] Pre-uninstall backup failed! Aborting uninstall to prevent data loss.${NC}"
            return 1
        fi
    fi

    local port
    port=$(get_current_port)
    local db_url
    db_url=$(get_env_value "DATABASE_URL" "")

    # 2. Stop & Remove Systemd Service
    echo -e "\n${BLUE}[UNINSTALL] Removing systemd service...${NC}"
    systemctl stop "${SERVICE_NAME}" 2>/dev/null || true
    systemctl disable "${SERVICE_NAME}" 2>/dev/null || true
    rm -f "${SERVICE_FILE}"
    systemctl daemon-reload
    systemctl reset-failed 2>/dev/null || true

    # 3. Remove Nginx Configurations
    echo -e "${BLUE}[UNINSTALL] Removing Nginx reverse proxy configuration...${NC}"
    rm -f "/etc/nginx/sites-enabled/${SERVICE_NAME}"
    rm -f "/etc/nginx/sites-available/${SERVICE_NAME}"
    rm -f "/etc/nginx/conf.d/${SERVICE_NAME}.conf"
    if command -v nginx >/dev/null 2>&1; then
        nginx -t >/dev/null 2>&1 && systemctl reload nginx >/dev/null 2>&1 || true
    fi

    # 4. Remove SSL Watchdog & Cron
    echo -e "${BLUE}[UNINSTALL] Removing SSL Watchdog & scheduled cron jobs...${NC}"
    rm -f "${SSL_WATCHDOG_BIN}" "${SSL_WATCHDOG_CRON}" /var/log/accounting-ssl-watchdog.log

    # 5. Optional SSL directory removal
    if [ -d "${SSL_ROOT}" ]; then
        local rm_ssl=""
        read_input "Remove local SSL & Offline CA directory (${SSL_ROOT})? [Y/n]: " rm_ssl "y"
        if [[ "$rm_ssl" =~ ^[Yy]$ ]]; then
            rm -rf "${SSL_ROOT}"
            echo -e "${GREEN}  [OK] Removed ${SSL_ROOT} (CA copy preserved in ${BACKUP_DIR}/ssl-ca/).${NC}"
        fi
    fi

    # 6. Optional Native PostgreSQL Database Removal
    if [ -n "$db_url" ] && command -v psql >/dev/null 2>&1; then
        local rm_pg=""
        read_input "Drop local PostgreSQL database 'accounting_db' and user 'accounting_user'? [y/N]: " rm_pg "n"
        if [[ "$rm_pg" =~ ^[Yy]$ ]]; then
            su - postgres -c "psql -c \"DROP DATABASE IF EXISTS accounting_db;\"" >/dev/null 2>&1 || true
            su - postgres -c "psql -c \"DROP ROLE IF EXISTS accounting_user;\"" >/dev/null 2>&1 || true
            echo -e "${GREEN}  [OK] Local PostgreSQL database dropped (SQL dump preserved in ${BACKUP_DIR}).${NC}"
        fi
    fi

    # 7. Close App Port in Firewall
    echo -e "${BLUE}[UNINSTALL] Cleaning firewall rule for port ${port}...${NC}"
    close_firewall_port "${port}"

    # 8. Remove Application Directory & Global CLI Shortcut
    echo -e "${BLUE}[UNINSTALL] Deleting application directory (${INSTALL_DIR}) and CLI (${BIN_PATH})...${NC}"
    rm -rf "${INSTALL_DIR}"
    rm -f "${BIN_PATH}"

    echo -e "\n${GREEN}================================================================${NC}"
    echo -e "${WHITE}   Complete Uninstall Finished Successfully!                    ${NC}"
    echo -e "${GREEN}================================================================${NC}"
    echo -e "All system files, services, Nginx rules, and cron jobs were removed."
    echo -e "Your pre-uninstall backups (.sql + .tar.gz) are preserved safely in:"
    echo -e "  ${CYAN}${BACKUP_DIR}${NC}\n"
    exit 0
}

# ------------------------------------------------------------------------------
# Dashboard Header & Interactive English Menu
# ------------------------------------------------------------------------------

show_status_banner() {
    clear 2>/dev/null || true
    local status_label="${RED}NOT INSTALLED${NC}"
    local port_label="-"
    local domain_label="None"
    local ssl_label="None"
    local db_label="Not Configured"
    local server_ip
    server_ip=$(get_server_ip)

    if [ -d "${INSTALL_DIR}" ] && [ -f "${INSTALL_DIR}/package.json" ]; then
        port_label=$(get_current_port)
        domain_label=$(get_current_domain)
        [ -z "$domain_label" ] && domain_label="None (IP Mode)"

        if [ -n "$(get_env_value "DATABASE_URL" "")" ]; then
            db_label="External / Native PostgreSQL"
        else
            db_label="Built-in Zero-Config PostgreSQL"
        fi

        if [ -f "${SSL_META_FILE}" ]; then
            local m
            m=$(get_ssl_meta "SSL_MODE" "none")
            ssl_label="${GREEN}${m^^} (Iran-Resilient)${NC}"
        fi

        if systemctl is-active --quiet "${SERVICE_NAME}" 2>/dev/null; then
            status_label="${GREEN}RUNNING${NC}"
        else
            status_label="${YELLOW}STOPPED${NC}"
        fi
    fi

    echo -e "${CYAN}======================================================================${NC}"
    echo -e "${WHITE}     HESABDARI-MEH ACCOUNTING — LINUX SERVER MANAGEMENT PANEL        ${NC}"
    echo -e "${CYAN}======================================================================${NC}"
    echo -e "  Service Status  : ${status_label}"
    echo -e "  Server IP / Port: ${WHITE}${server_ip}:${port_label}${NC}"
    echo -e "  Database Engine : ${CYAN}${db_label}${NC}"
    echo -e "  Domain / SSL    : ${WHITE}${domain_label}${NC} | ${ssl_label}"
    echo -e "  Backup Folder   : ${DIM}${BACKUP_DIR}${NC}"
    echo -e "${CYAN}----------------------------------------------------------------------${NC}"
}

main_menu() {
    while true; do
        show_status_banner
        echo -e "  ${GREEN} 1)${NC} Install Accounting Server (Port, PostgreSQL, Domain & SSL)"
        echo -e "  ${GREEN} 2)${NC} Update Application (Auto Pre-Update Backup + GitHub Pull)"
        echo -e "  ${CYAN} 3)${NC} Setup Domain & Iran-Resilient SSL Certificate"
        echo -e "  ${CYAN} 4)${NC} SSL Watchdog Status & National-Intranet Failover Control"
        echo -e "  ${BLUE} 5)${NC} Change Server Web Port"
        echo -e "  ${BLUE} 6)${NC} Create Manual Full Backup (PostgreSQL .sql + .tar.gz)"
        echo -e "  ${BLUE} 7)${NC} Restore from Backup (.sql or .tar.gz)"
        echo -e "  ${YELLOW} 8)${NC} Restart / Start / Stop Server Service"
        echo -e "  ${YELLOW} 9)${NC} View Live Server Logs (Ctrl+C to exit)"
        echo -e "  ${YELLOW}10)${NC} Check Server Health & LAN / HTTPS URLs"
        echo -e "  ${YELLOW}11)${NC} List Saved Backups"
        echo -e "  ${RED}12)${NC} Complete Uninstall (Auto Pre-Uninstall Backup + Full Wipe)"
        echo -e "  ${DIM} 0)${NC} Exit"
        echo -e "${CYAN}----------------------------------------------------------------------${NC}"

        local choice=""
        read_input "Select an option [0-12]: " choice ""

        case "$choice" in
            1)
                install_app
                pause_prompt
                ;;
            2)
                update_app
                pause_prompt
                ;;
            3)
                setup_domain_ssl
                pause_prompt
                ;;
            4)
                manage_ssl_watchdog_menu
                pause_prompt
                ;;
            5)
                change_server_port
                pause_prompt
                ;;
            6)
                create_full_backup "manual"
                pause_prompt
                ;;
            7)
                restore_backup_menu
                pause_prompt
                ;;
            8)
                echo ""
                echo "  1) Restart Service"
                echo "  2) Start Service"
                echo "  3) Stop Service"
                local sc=""
                read_input "Action [1-3]: " sc "1"
                case "$sc" in
                    1) systemctl restart "${SERVICE_NAME}" && echo -e "${GREEN}[OK] Service restarted.${NC}" ;;
                    2) systemctl start "${SERVICE_NAME}" && echo -e "${GREEN}[OK] Service started.${NC}" ;;
                    3) systemctl stop "${SERVICE_NAME}" && echo -e "${YELLOW}[OK] Service stopped.${NC}" ;;
                esac
                pause_prompt
                ;;
            9)
                echo -e "${DIM}Showing last 80 lines & following logs (Press Ctrl+C to return)...${NC}"
                journalctl -u "${SERVICE_NAME}" -n 80 -f || true
                ;;
            10)
                local p
                p=$(get_current_port)
                local ip
                ip=$(get_server_ip)
                local dom
                dom=$(get_current_domain)
                echo -e "\n${WHITE}Health Check Response:${NC}"
                curl -sS --max-time 4 "http://127.0.0.1:${p}/api/health" || echo -e "${RED}Server not responding on port ${p}${NC}"
                echo -e "\n\n${WHITE}Access URLs:${NC}"
                echo -e "  LAN / Direct : http://${ip}:${p}"
                [ -n "$dom" ] && echo -e "  HTTPS Domain : https://${dom}"
                [ -f "${SSL_CA_DIR}/accounting-root-ca.crt" ] && [ -n "$dom" ] && echo -e "  Root CA Cert : https://${dom}/ca-cert.crt"
                pause_prompt
                ;;
            11)
                echo -e "\n${WHITE}Backups in ${BACKUP_DIR}:${NC}"
                if [ -d "${BACKUP_DIR}" ]; then
                    ls -lh "${BACKUP_DIR}"
                else
                    echo -e "${YELLOW}No backup directory exists yet.${NC}"
                fi
                pause_prompt
                ;;
            12)
                complete_uninstall
                pause_prompt
                ;;
            0)
                echo -e "${GREEN}Goodbye!${NC}"
                exit 0
                ;;
            *)
                echo -e "${RED}Invalid option. Please choose 0-12.${NC}"
                sleep 1
                ;;
        esac
    done
}

# Support direct subcommands for automation (e.g., accounting backup | accounting update)
case "${1:-}" in
    install)    install_app ;;
    update)     update_app ;;
    ssl)        setup_domain_ssl ;;
    backup)     create_full_backup "cli" ;;
    uninstall)  complete_uninstall ;;
    *)          main_menu ;;
esac
