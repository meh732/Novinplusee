/**
 * Secure API Proxy Gateway ("درگاه اتصال امن API") for Hesabdari Meh
 * -----------------------------------------------------------------------------
 * Guarantees that ALL external API integrations pass strictly through the server:
 *   1. Outbound Proxy (/api/proxy/call/:slug & /api/v1/outbound/:slug):
 *      - Secrets encrypted at rest with AES-256-GCM (PROXY_ENCRYPTION_KEY) or referenced via env:VAR_NAME
 *      - Strict SSRF guard: HTTPS-only by default, DNS resolution, blocks loopback/private/link-local/metadata IPs
 *      - Optional host allowlist via API_PROXY_ALLOWED_HOSTS
 *      - Manual redirect handling (blocks 3xx pivot to internal hosts), size cap & strict timeout
 *      - Strips sensitive inbound headers before forwarding
 *   2. Inbound Scoped API (/api/v1/*):
 *      - SHA-256 hashed scoped API keys (constant-time timingSafeEqual verification)
 *      - Per-key scopes, expiry date, active flag, and sliding-window rate limits
 *      - Exposes only clean, non-sensitive projections (never password hashes or bot tokens)
 *   3. Audit Logging:
 *      - Every inbound and outbound proxy call is logged in PostgreSQL (zero secrets stored)
 */

const crypto = require('crypto');
const dns = require('dns').promises;
const net = require('net');

// ---------- Encryption Key (env with in-memory fallback) ----------
const ENV_ENC_KEY = String(process.env.PROXY_ENCRYPTION_KEY || '').trim();
const ENCRYPTION_SOURCE = ENV_ENC_KEY.length >= 16 ? 'env' : 'ephemeral';
const MASTER_KEY_MATERIAL =
  ENCRYPTION_SOURCE === 'env'
    ? ENV_ENC_KEY
    : crypto.randomBytes(32).toString('hex');
const AES_KEY = crypto.createHash('sha256').update(MASTER_KEY_MATERIAL, 'utf8').digest();

function encryptSecret(plainText) {
  const value = String(plainText || '');
  if (!value) return '';
  // Allow safe env:VAR_NAME reference without encrypting the reference name itself
  if (/^env:[A-Z][A-Z0-9_]{1,63}$/.test(value)) {
    return value;
  }
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', AES_KEY, iv);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc:v1:${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

function decryptSecret(storedValue) {
  const raw = String(storedValue || '').trim();
  if (!raw) return '';
  if (/^env:[A-Z][A-Z0-9_]{1,63}$/.test(raw)) {
    const varName = raw.slice(4);
    return String(process.env[varName] || '').trim();
  }
  if (!raw.startsWith('enc:v1:')) {
    return '';
  }
  try {
    const parts = raw.split(':');
    if (parts.length !== 5) return '';
    const iv = Buffer.from(parts[2], 'hex');
    const tag = Buffer.from(parts[3], 'hex');
    const ciphertext = Buffer.from(parts[4], 'hex');
    const decipher = crypto.createDecipheriv('aes-256-gcm', AES_KEY, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}

function describeSecretMask(storedValue) {
  const raw = String(storedValue || '').trim();
  if (!raw) return { configured: false, label: 'تنظیم نشده' };
  if (/^env:[A-Z][A-Z0-9_]{1,63}$/.test(raw)) {
    const varName = raw.slice(4);
    const present = Boolean(process.env[varName]);
    return { configured: present, label: present ? `env:${varName}` : `env:${varName} (خالی)` };
  }
  return { configured: true, label: 'رمزنگاری‌شده (AES-256-GCM)' };
}

function sha256Hex(str) {
  return crypto.createHash('sha256').update(String(str), 'utf8').digest('hex');
}

function safeEqualHex(aHex, bHex) {
  try {
    const a = Buffer.from(String(aHex || ''), 'hex');
    const b = Buffer.from(String(bHex || ''), 'hex');
    if (a.length === 0 || a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

// ---------- Strict SSRF & URL Safety Validator ----------
function isPrivateOrBlockedIpv4(ip) {
  const parts = ip.split('.').map((n) => parseInt(n, 10));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true;
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 192 && b === 0) return true; // 192.0.0.0/24 / TEST-NET-1
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmark
  if (a >= 224) return true; // multicast & reserved
  return false;
}

function isPrivateOrBlockedIp(ip) {
  const clean = String(ip || '').trim().toLowerCase();
  if (!clean) return true;
  const version = net.isIP(clean);
  if (version === 4) {
    return isPrivateOrBlockedIpv4(clean);
  }
  if (version === 6) {
    if (clean === '::' || clean === '::1') return true;
    if (clean.startsWith('::ffff:')) {
      const v4Part = clean.slice(7);
      if (net.isIP(v4Part) === 4) return isPrivateOrBlockedIpv4(v4Part);
    }
    if (clean.startsWith('fc') || clean.startsWith('fd')) return true; // unique local
    if (clean.startsWith('fe8') || clean.startsWith('fe9') || clean.startsWith('fea') || clean.startsWith('feb')) {
      return true; // link-local fe80::/10
    }
    if (clean.startsWith('ff')) return true; // multicast
    return false;
  }
  return true;
}

function getAllowedHostsList() {
  return String(process.env.API_PROXY_ALLOWED_HOSTS || '')
    .split(/[,;\s]+/)
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
}

async function validateSafeUpstreamUrl(rawUrl, options = { skipDns: false }) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    throw new Error('آدرس URL سرویس مقصد نامعتبر است.');
  }

  const allowHttp = process.env.ALLOW_HTTP_UPSTREAM === 'true';
  if (parsed.protocol !== 'https:' && !(allowHttp && parsed.protocol === 'http:')) {
    throw new Error('فقط پروتکل امن HTTPS برای اتصال پراکسی مجاز است.');
  }

  if (parsed.username || parsed.password) {
    throw new Error('درج نام کاربری یا رمز عبور داخل URL مجاز نیست.');
  }

  const hostname = parsed.hostname.toLowerCase();
  if (
    !hostname ||
    hostname === 'localhost' ||
    hostname === 'metadata.google.internal' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    throw new Error('اتصال پراکسی به آدرس‌های داخلی یا محلی مسدود شده است.');
  }

  if (net.isIP(hostname) && isPrivateOrBlockedIp(hostname)) {
    throw new Error('اتصال پراکسی به IP خصوصی، لوکال یا متادیتا مسدود شده است.');
  }

  const allowList = getAllowedHostsList();
  if (allowList.length > 0) {
    const allowed = allowList.some((entry) => {
      if (entry.startsWith('*.')) {
        const suffix = entry.slice(1);
        return hostname.endsWith(suffix) && hostname.length > suffix.length;
      }
      return hostname === entry;
    });
    if (!allowed) {
      throw new Error(`دامنه ${hostname} در لیست مجاز سرور (API_PROXY_ALLOWED_HOSTS) تعریف نشده است.`);
    }
  }

  if (!options.skipDns && !net.isIP(hostname)) {
    let addresses;
    try {
      addresses = await dns.lookup(hostname, { all: true });
    } catch {
      throw new Error(`امکان شناسایی DNS دامنه ${hostname} وجود ندارد.`);
    }
    if (!Array.isArray(addresses) || addresses.length === 0) {
      throw new Error(`هیچ IP معتبری برای دامنه ${hostname} یافت نشد.`);
    }
    for (const addr of addresses) {
      if (isPrivateOrBlockedIp(addr.address)) {
        throw new Error('دامنه مقصد به یک آدرس شبکه داخلی/خصوصی اشاره می‌کند و توسط سپر امنیتی مسدود شد.');
      }
    }
  }

  return parsed;
}

// ---------- Sliding-Window Rate Limiter ----------
function createSlidingRateLimiter() {
  const buckets = new Map();
  // Cleanup stale buckets periodically
  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [k, v] of buckets.entries()) {
      if (now - v.windowStart > 120000) buckets.delete(k);
    }
  }, 60000);
  if (cleanupTimer.unref) cleanupTimer.unref();

  return function check(key, maxPerMinute) {
    const limit = Math.max(1, Number(maxPerMinute) || 60);
    const now = Date.now();
    const rec = buckets.get(key);
    if (!rec || now - rec.windowStart >= 60000) {
      buckets.set(key, { count: 1, windowStart: now });
      return { allowed: true, remaining: limit - 1 };
    }
    if (rec.count >= limit) {
      return { allowed: false, remaining: 0 };
    }
    rec.count += 1;
    return { allowed: true, remaining: limit - rec.count };
  };
}

const VALID_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);
const VALID_AUTH_TYPES = new Set(['none', 'bearer', 'header_key', 'basic']);
const ALL_SCOPES = [
  'read:summary',
  'read:contacts',
  'read:products',
  'read:invoices',
  'read:cheques',
  'read:reports',
  'proxy:outbound',
];

function sanitizeHeaderName(raw) {
  const cleaned = String(raw || '').trim();
  if (!cleaned) return 'X-API-Key';
  if (!/^[A-Za-z0-9-]{1,64}$/.test(cleaned)) {
    throw new Error('نام هدر احراز هویت نامعتبر است.');
  }
  const lower = cleaned.toLowerCase();
  if (['host', 'cookie', 'set-cookie', 'content-length', 'transfer-encoding', 'connection'].includes(lower)) {
    throw new Error('امکان استفاده از این نام هدر رزروشده وجود ندارد.');
  }
  return cleaned;
}

function sanitizeSlug(raw) {
  const cleaned = String(raw || '').trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9_-]{1,48}$/.test(cleaned)) {
    throw new Error('شناسه مسیر (slug) باید ۲ تا ۴۹ کاراکتر انگلیسی کوچک، عدد، خط تیره یا زیرخط باشد.');
  }
  return cleaned;
}

function sanitizeExtraHeaders(rawHeaders) {
  if (!rawHeaders || typeof rawHeaders !== 'object' || Array.isArray(rawHeaders)) return {};
  const blocked = new Set([
    'host', 'authorization', 'cookie', 'set-cookie', 'content-length',
    'transfer-encoding', 'connection', 'proxy-authorization',
  ]);
  const out = {};
  for (const [k, v] of Object.entries(rawHeaders).slice(0, 15)) {
    const key = String(k || '').trim();
    if (!/^[A-Za-z0-9-]{1,64}$/.test(key)) continue;
    if (blocked.has(key.toLowerCase())) continue;
    if (key.toLowerCase().startsWith('x-forwarded-')) continue;
    out[key] = String(v ?? '').slice(0, 512);
  }
  return out;
}

function sanitizeSubPath(rawPath) {
  const p = String(rawPath || '').trim();
  if (!p) return '';
  if (p.includes('..') || p.includes('://') || p.startsWith('//') || p.includes('\\') || /[\r\n\0]/.test(p)) {
    throw new Error('مسیر فرعی (subPath) نامعتبر یا ناامن است.');
  }
  return p.startsWith('/') ? p : `/${p}`;
}

async function readBodyWithLimit(response, maxBytes = 5 * 1024 * 1024) {
  const declaredLen = Number(response.headers.get('content-length') || 0);
  if (declaredLen > maxBytes) {
    throw new Error('حجم پاسخ سرویس مقصد از سقف مجاز (۵ مگابایت) بیشتر است.');
  }
  const reader = response.body && typeof response.body.getReader === 'function' ? response.body.getReader() : null;
  if (!reader) {
    const text = await response.text();
    if (Buffer.byteLength(text, 'utf8') > maxBytes) {
      throw new Error('حجم پاسخ سرویس مقصد از سقف مجاز (۵ مگابایت) بیشتر است.');
    }
    return text;
  }
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      try { await reader.cancel(); } catch {}
      throw new Error('حجم پاسخ سرویس مقصد از سقف مجاز (۵ مگابایت) بیشتر است.');
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks).toString('utf8');
}

function mountApiProxyGateway(app, { pgEngine, resolveRequestUser, requireAdmin }) {
  const rateLimiter = createSlidingRateLimiter();

  async function logProxyCall({
    direction,
    routeSlug,
    method,
    statusCode,
    latencyMs,
    actor,
    clientIp,
    errorSummary = '',
  }) {
    try {
      const id = `plog-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
      await pgEngine.query(
        `INSERT INTO api_proxy_logs (id, direction, route_slug, method, status_code, latency_ms, actor, client_ip, error_summary, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW())`,
        [
          id,
          String(direction || 'outbound'),
          String(routeSlug || '').slice(0, 80),
          String(method || 'GET').slice(0, 12),
          Number(statusCode || 0),
          Math.max(0, Math.round(Number(latencyMs || 0))),
          String(actor || 'system').slice(0, 120),
          String(clientIp || '').slice(0, 64),
          String(errorSummary || '').slice(0, 300),
        ]
      );
    } catch {
      // Never break API flow on audit insert failure
    }
  }

  function formatRoutePublic(row) {
    const mask = describeSecretMask(row.auth_secret_encrypted);
    return {
      id: row.id,
      name: row.name,
      slug: row.slug,
      targetUrl: row.target_url,
      allowedMethods: Array.isArray(row.allowed_methods) ? row.allowed_methods : ['GET', 'POST'],
      authType: row.auth_type || 'none',
      authHeaderName: row.auth_header_name || 'Authorization',
      secretConfigured: mask.configured,
      secretMask: mask.label,
      timeoutMs: Number(row.timeout_ms || 10000),
      rateLimitPerMin: Number(row.rate_limit_per_min || 30),
      isActive: Boolean(row.is_active),
      description: row.description || '',
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      lastUsedAt: row.last_used_at || null,
    };
  }

  function formatKeyPublic(row) {
    return {
      id: row.id,
      name: row.name,
      keyPrefix: row.key_prefix,
      scopes: Array.isArray(row.scopes) ? row.scopes : [],
      rateLimitPerMin: Number(row.rate_limit_per_min || 60),
      expiresAt: row.expires_at || null,
      isActive: Boolean(row.is_active),
      createdBy: row.created_by || 'admin',
      createdAt: row.created_at,
      lastUsedAt: row.last_used_at || null,
      lastIp: row.last_ip || null,
    };
  }

  async function executeOutboundProxy(routeRow, reqBody, actorLabel, clientIp) {
    const startMs = Date.now();
    const slug = routeRow.slug;
    const method = String(reqBody?.method || 'GET').toUpperCase();
    const allowedMethods = Array.isArray(routeRow.allowed_methods)
      ? routeRow.allowed_methods.map((m) => String(m).toUpperCase())
      : ['GET', 'POST'];

    if (!VALID_METHODS.has(method) || !allowedMethods.includes(method)) {
      const errMsg = `متد ${method} برای این مسیر پراکسی مجاز نیست.`;
      await logProxyCall({
        direction: 'outbound',
        routeSlug: slug,
        method,
        statusCode: 405,
        latencyMs: Date.now() - startMs,
        actor: actorLabel,
        clientIp,
        errorSummary: errMsg,
      });
      return { status: 405, payload: { ok: false, error: errMsg } };
    }

    const rateCheck = rateLimiter(`out:${slug}:${actorLabel}`, Number(routeRow.rate_limit_per_min || 30));
    if (!rateCheck.allowed) {
      const errMsg = 'سقف مجاز درخواست در دقیقه برای این مسیر پر شده است.';
      await logProxyCall({
        direction: 'outbound',
        routeSlug: slug,
        method,
        statusCode: 429,
        latencyMs: Date.now() - startMs,
        actor: actorLabel,
        clientIp,
        errorSummary: errMsg,
      });
      return { status: 429, payload: { ok: false, error: errMsg } };
    }

    try {
      const baseParsed = await validateSafeUpstreamUrl(routeRow.target_url);
      const subPath = sanitizeSubPath(reqBody?.subPath || '');
      let finalUrlStr = baseParsed.toString();
      if (subPath) {
        const baseClean = `${baseParsed.origin}${baseParsed.pathname.replace(/\/+$/, '')}`;
        finalUrlStr = `${baseClean}${subPath}`;
      }
      const finalParsed = await validateSafeUpstreamUrl(finalUrlStr);

      if (finalParsed.origin !== baseParsed.origin) {
        throw new Error('تغییر دامنه مقصد از طریق subPath مجاز نیست.');
      }

      if (reqBody?.query && typeof reqBody.query === 'object' && !Array.isArray(reqBody.query)) {
        for (const [k, v] of Object.entries(reqBody.query).slice(0, 30)) {
          if (/^[A-Za-z0-9_.-]{1,64}$/.test(String(k))) {
            finalParsed.searchParams.set(String(k), String(v ?? '').slice(0, 256));
          }
        }
      }

      const headers = {
        Accept: 'application/json, text/plain, */*',
        'User-Agent': 'HesabdariMeh-SecureProxy/1.0',
        ...sanitizeExtraHeaders(reqBody?.headers),
      };

      const secret = decryptSecret(routeRow.auth_secret_encrypted);
      if (routeRow.auth_type === 'bearer' && secret) {
        headers['Authorization'] = `Bearer ${secret}`;
      } else if (routeRow.auth_type === 'header_key' && secret) {
        headers[sanitizeHeaderName(routeRow.auth_header_name || 'X-API-Key')] = secret;
      } else if (routeRow.auth_type === 'basic' && secret) {
        headers['Authorization'] = `Basic ${Buffer.from(secret, 'utf8').toString('base64')}`;
      }

      const fetchOpts = {
        method,
        headers,
        redirect: 'manual',
        signal: AbortSignal.timeout(Math.min(30000, Math.max(1000, Number(routeRow.timeout_ms || 10000)))),
      };

      if (method !== 'GET' && method !== 'DELETE' && reqBody?.body !== undefined && reqBody?.body !== null) {
        if (typeof reqBody.body === 'string') {
          headers['Content-Type'] = headers['Content-Type'] || 'application/json';
          fetchOpts.body = reqBody.body;
        } else {
          headers['Content-Type'] = headers['Content-Type'] || 'application/json';
          fetchOpts.body = JSON.stringify(reqBody.body);
        }
      }

      const upstreamRes = await fetch(finalParsed.toString(), fetchOpts);
      const latencyMs = Date.now() - startMs;

      if (upstreamRes.status >= 300 && upstreamRes.status < 400) {
        const msg = `سرویس مقصد درخواست را تغییر مسیر (HTTP ${upstreamRes.status}) داد که جهت امنیت مسدود شد.`;
        await logProxyCall({
          direction: 'outbound',
          routeSlug: slug,
          method,
          statusCode: upstreamRes.status,
          latencyMs,
          actor: actorLabel,
          clientIp,
          errorSummary: msg,
        });
        return { status: 502, payload: { ok: false, error: msg } };
      }

      const rawText = await readBodyWithLimit(upstreamRes);
      const contentType = String(upstreamRes.headers.get('content-type') || 'text/plain');
      let parsedData = rawText;
      if (contentType.includes('application/json')) {
        try {
          parsedData = JSON.parse(rawText);
        } catch {
          parsedData = rawText;
        }
      }

      await pgEngine.query('UPDATE api_proxy_routes SET last_used_at = NOW() WHERE id = $1', [routeRow.id]);
      await logProxyCall({
        direction: 'outbound',
        routeSlug: slug,
        method,
        statusCode: upstreamRes.status,
        latencyMs,
        actor: actorLabel,
        clientIp,
        errorSummary: upstreamRes.ok ? '' : `HTTP ${upstreamRes.status}`,
      });

      return {
        status: 200,
        payload: {
          ok: upstreamRes.ok,
          upstreamStatus: upstreamRes.status,
          contentType,
          latencyMs,
          data: parsedData,
        },
      };
    } catch (err) {
      const latencyMs = Date.now() - startMs;
      const errMsg = err?.name === 'TimeoutError'
        ? 'زمان انتظار پاسخ از سرویس مقصد به پایان رسید.'
        : (err?.message || 'خطا در برقراری ارتباط پراکسی با سرویس مقصد.');
      await logProxyCall({
        direction: 'outbound',
        routeSlug: slug,
        method,
        statusCode: 502,
        latencyMs,
        actor: actorLabel,
        clientIp,
        errorSummary: errMsg,
      });
      return { status: 502, payload: { ok: false, error: errMsg, latencyMs } };
    }
  }

  // ==================== Admin Proxy Management Routes (/api/proxy/*) ====================

  app.get('/api/proxy/status', async (req, res) => {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    try {
      const [routesCnt, keysCnt, logsCnt] = await Promise.all([
        pgEngine.query('SELECT COUNT(*)::int AS cnt FROM api_proxy_routes WHERE is_active = TRUE'),
        pgEngine.query('SELECT COUNT(*)::int AS cnt FROM api_proxy_keys WHERE is_active = TRUE'),
        pgEngine.query('SELECT COUNT(*)::int AS cnt FROM api_proxy_logs'),
      ]);
      res.json({
        ok: true,
        mode: 'strict-server-proxy',
        encryptionSource: ENCRYPTION_SOURCE,
        allowHttpUpstream: process.env.ALLOW_HTTP_UPSTREAM === 'true',
        allowedHosts: getAllowedHostsList(),
        corsAllowlistConfigured: Boolean(String(process.env.ALLOWED_CORS_ORIGINS || '').trim()),
        activeRoutes: Number(routesCnt.rows[0]?.cnt || 0),
        activeApiKeys: Number(keysCnt.rows[0]?.cnt || 0),
        totalLogs: Number(logsCnt.rows[0]?.cnt || 0),
        availableScopes: ALL_SCOPES,
        pgMode: pgEngine.mode,
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: err?.message || 'خطا در دریافت وضعیت درگاه API' });
    }
  });

  app.get('/api/proxy/routes', async (req, res) => {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    try {
      const result = await pgEngine.query('SELECT * FROM api_proxy_routes ORDER BY created_at DESC');
      res.json({ ok: true, routes: result.rows.map(formatRoutePublic) });
    } catch (err) {
      res.status(500).json({ ok: false, error: err?.message || 'خطا در دریافت لیست مسیرهای پراکسی' });
    }
  });

  app.post('/api/proxy/routes', async (req, res) => {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    try {
      const {
        name,
        slug,
        targetUrl,
        allowedMethods,
        authType,
        authHeaderName,
        authSecret,
        timeoutMs,
        rateLimitPerMin,
        isActive = true,
        description = '',
      } = req.body || {};

      const cleanName = String(name || '').trim();
      if (!cleanName) {
        res.status(400).json({ ok: false, error: 'نام سرویس پراکسی الزامی است.' });
        return;
      }
      const cleanSlug = sanitizeSlug(slug);
      await validateSafeUpstreamUrl(targetUrl, { skipDns: false });

      const cleanAuthType = VALID_AUTH_TYPES.has(authType) ? authType : 'none';
      const cleanHeaderName = cleanAuthType === 'header_key'
        ? sanitizeHeaderName(authHeaderName || 'X-API-Key')
        : 'Authorization';

      const cleanMethods = Array.isArray(allowedMethods)
        ? Array.from(new Set(allowedMethods.map((m) => String(m).toUpperCase()).filter((m) => VALID_METHODS.has(m))))
        : ['GET', 'POST'];
      if (cleanMethods.length === 0) {
        res.status(400).json({ ok: false, error: 'حداقل یک متد HTTP مجاز باید انتخاب شود.' });
        return;
      }

      const id = `prx-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
      const encrypted = cleanAuthType === 'none' ? '' : encryptSecret(authSecret);

      const ins = await pgEngine.query(
        `INSERT INTO api_proxy_routes (
          id, name, slug, target_url, allowed_methods, auth_type, auth_header_name,
          auth_secret_encrypted, timeout_ms, rate_limit_per_min, is_active, description, created_at, updated_at
        ) VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9, $10, $11, $12, NOW(), NOW())
        RETURNING *`,
        [
          id,
          cleanName.slice(0, 120),
          cleanSlug,
          String(targetUrl).trim(),
          JSON.stringify(cleanMethods),
          cleanAuthType,
          cleanHeaderName,
          encrypted,
          Math.min(30000, Math.max(1000, Number(timeoutMs) || 10000)),
          Math.min(600, Math.max(1, Number(rateLimitPerMin) || 30)),
          Boolean(isActive),
          String(description || '').slice(0, 300),
        ]
      );

      await pgEngine.appendAuditLog({
        userId: admin.id,
        username: admin.username,
        fullName: admin.fullName,
        role: admin.role,
        actionType: 'create',
        module: 'settings',
        entityLabel: `مسیر پراکسی API (${cleanSlug})`,
        details: `تعریف اتصال پراکسی امن: ${cleanName}`,
      });

      res.status(201).json({ ok: true, route: formatRoutePublic(ins.rows[0]) });
    } catch (err) {
      const isDup = String(err?.message || '').toLowerCase().includes('unique');
      res.status(400).json({
        ok: false,
        error: isDup ? 'این شناسه مسیر (slug) قبلاً ثبت شده است.' : (err?.message || 'خطا در ثبت مسیر پراکسی'),
      });
    }
  });

  app.put('/api/proxy/routes/:id', async (req, res) => {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    try {
      const existingRes = await pgEngine.query('SELECT * FROM api_proxy_routes WHERE id = $1 LIMIT 1', [
        String(req.params.id),
      ]);
      const existing = existingRes.rows[0];
      if (!existing) {
        res.status(404).json({ ok: false, error: 'مسیر پراکسی مورد نظر یافت نشد.' });
        return;
      }

      const body = req.body || {};
      const nextName = String(body.name ?? existing.name).trim() || existing.name;
      const nextUrl = String(body.targetUrl ?? existing.target_url).trim();
      await validateSafeUpstreamUrl(nextUrl, { skipDns: false });

      const nextAuthType = body.authType && VALID_AUTH_TYPES.has(body.authType) ? body.authType : existing.auth_type;
      const nextHeaderName = nextAuthType === 'header_key'
        ? sanitizeHeaderName(body.authHeaderName || existing.auth_header_name || 'X-API-Key')
        : 'Authorization';

      let nextEncrypted = existing.auth_secret_encrypted;
      if (nextAuthType === 'none') {
        nextEncrypted = '';
      } else if (typeof body.authSecret === 'string' && body.authSecret.trim().length > 0) {
        nextEncrypted = encryptSecret(body.authSecret.trim());
      }

      const nextMethods = Array.isArray(body.allowedMethods)
        ? Array.from(new Set(body.allowedMethods.map((m) => String(m).toUpperCase()).filter((m) => VALID_METHODS.has(m))))
        : existing.allowed_methods;

      const upd = await pgEngine.query(
        `UPDATE api_proxy_routes
         SET name = $1, target_url = $2, allowed_methods = $3::jsonb, auth_type = $4,
             auth_header_name = $5, auth_secret_encrypted = $6, timeout_ms = $7,
             rate_limit_per_min = $8, is_active = $9, description = $10, updated_at = NOW()
         WHERE id = $11
         RETURNING *`,
        [
          nextName.slice(0, 120),
          nextUrl,
          JSON.stringify(nextMethods.length > 0 ? nextMethods : ['GET']),
          nextAuthType,
          nextHeaderName,
          nextEncrypted,
          Math.min(30000, Math.max(1000, Number(body.timeoutMs ?? existing.timeout_ms) || 10000)),
          Math.min(600, Math.max(1, Number(body.rateLimitPerMin ?? existing.rate_limit_per_min) || 30)),
          typeof body.isActive === 'boolean' ? body.isActive : Boolean(existing.is_active),
          String(body.description ?? existing.description ?? '').slice(0, 300),
          String(req.params.id),
        ]
      );

      await pgEngine.appendAuditLog({
        userId: admin.id,
        username: admin.username,
        fullName: admin.fullName,
        role: admin.role,
        actionType: 'update',
        module: 'settings',
        entityLabel: `ویرایش مسیر پراکسی (${existing.slug})`,
        details: `بروزرسانی تنظیمات اتصال امن ${nextName}`,
      });

      res.json({ ok: true, route: formatRoutePublic(upd.rows[0]) });
    } catch (err) {
      res.status(400).json({ ok: false, error: err?.message || 'خطا در ویرایش مسیر پراکسی' });
    }
  });

  app.delete('/api/proxy/routes/:id', async (req, res) => {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    try {
      const del = await pgEngine.query('DELETE FROM api_proxy_routes WHERE id = $1 RETURNING slug, name', [
        String(req.params.id),
      ]);
      if (del.rows.length === 0) {
        res.status(404).json({ ok: false, error: 'مسیر پراکسی یافت نشد.' });
        return;
      }
      await pgEngine.appendAuditLog({
        userId: admin.id,
        username: admin.username,
        fullName: admin.fullName,
        role: admin.role,
        actionType: 'delete',
        module: 'settings',
        entityLabel: `حذف مسیر پراکسی (${del.rows[0].slug})`,
        details: `حذف اتصال ${del.rows[0].name}`,
      });
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ ok: false, error: err?.message || 'خطا در حذف مسیر پراکسی' });
    }
  });

  // Execute outbound proxy route on behalf of signed-in user (strictly server-side!)
  app.post('/api/proxy/call/:slug', async (req, res) => {
    const user = await resolveRequestUser(req);
    if (!user) {
      res.status(401).json({ ok: false, error: 'لطفاً ابتدا وارد حساب کاربری خود شوید.' });
      return;
    }
    try {
      const slug = sanitizeSlug(req.params.slug);
      const result = await pgEngine.query(
        'SELECT * FROM api_proxy_routes WHERE slug = $1 AND is_active = TRUE LIMIT 1',
        [slug]
      );
      const route = result.rows[0];
      if (!route) {
        res.status(404).json({ ok: false, error: 'مسیر پراکسی فعال با این شناسه یافت نشد.' });
        return;
      }
      const outcome = await executeOutboundProxy(route, req.body || {}, user.username, req.ip || 'local');
      res.status(outcome.status).json(outcome.payload);
    } catch (err) {
      res.status(400).json({ ok: false, error: err?.message || 'درخواست پراکسی نامعتبر است.' });
    }
  });

  // ==================== Inbound API Keys Management (Admin Only) ====================

  app.get('/api/proxy/keys', async (req, res) => {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    try {
      const result = await pgEngine.query('SELECT * FROM api_proxy_keys ORDER BY created_at DESC');
      res.json({ ok: true, keys: result.rows.map(formatKeyPublic) });
    } catch (err) {
      res.status(500).json({ ok: false, error: err?.message || 'خطا در دریافت لیست کلیدهای API' });
    }
  });

  app.post('/api/proxy/keys', async (req, res) => {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    try {
      const { name, scopes, rateLimitPerMin, expiresInDays } = req.body || {};
      const cleanName = String(name || '').trim();
      if (!cleanName) {
        res.status(400).json({ ok: false, error: 'نام یا توضیح کلید API الزامی است.' });
        return;
      }
      const cleanScopes = Array.isArray(scopes)
        ? Array.from(new Set(scopes.filter((s) => ALL_SCOPES.includes(s))))
        : ['read:summary'];
      if (cleanScopes.length === 0) {
        res.status(400).json({ ok: false, error: 'حداقل یک دسترسی (scope) برای کلید انتخاب کنید.' });
        return;
      }

      const plainKey = `meh_live_${crypto.randomBytes(24).toString('base64url')}`;
      const keyHash = sha256Hex(plainKey);
      const keyPrefix = `${plainKey.slice(0, 14)}...${plainKey.slice(-4)}`;
      const id = `key-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
      const days = Number(expiresInDays || 0);
      const expiresAt = days > 0 ? new Date(Date.now() + days * 86400000).toISOString() : null;

      const ins = await pgEngine.query(
        `INSERT INTO api_proxy_keys (
          id, name, key_prefix, key_hash, scopes, rate_limit_per_min, expires_at, is_active, created_by, created_at
        ) VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, TRUE, $8, NOW())
        RETURNING *`,
        [
          id,
          cleanName.slice(0, 120),
          keyPrefix,
          keyHash,
          JSON.stringify(cleanScopes),
          Math.min(600, Math.max(1, Number(rateLimitPerMin) || 60)),
          expiresAt,
          admin.username,
        ]
      );

      await pgEngine.appendAuditLog({
        userId: admin.id,
        username: admin.username,
        fullName: admin.fullName,
        role: admin.role,
        actionType: 'create',
        module: 'settings',
        entityLabel: `صدور کلید API (${keyPrefix})`,
        details: `نام: ${cleanName} | دسترسی‌ها: ${cleanScopes.join(', ')}`,
      });

      // Full API key is returned ONLY ONCE at creation time
      res.status(201).json({
        ok: true,
        apiKey: plainKey,
        key: formatKeyPublic(ins.rows[0]),
      });
    } catch (err) {
      res.status(400).json({ ok: false, error: err?.message || 'خطا در صدور کلید API' });
    }
  });

  app.post('/api/proxy/keys/:id/revoke', async (req, res) => {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    try {
      const upd = await pgEngine.query(
        'UPDATE api_proxy_keys SET is_active = FALSE WHERE id = $1 RETURNING *',
        [String(req.params.id)]
      );
      if (upd.rows.length === 0) {
        res.status(404).json({ ok: false, error: 'کلید API یافت نشد.' });
        return;
      }
      await pgEngine.appendAuditLog({
        userId: admin.id,
        username: admin.username,
        fullName: admin.fullName,
        role: admin.role,
        actionType: 'update',
        module: 'settings',
        entityLabel: `ابطال کلید API (${upd.rows[0].key_prefix})`,
        details: `ابطال فوری دسترسی کلید ${upd.rows[0].name}`,
      });
      res.json({ ok: true, key: formatKeyPublic(upd.rows[0]) });
    } catch (err) {
      res.status(500).json({ ok: false, error: err?.message || 'خطا در ابطال کلید API' });
    }
  });

  app.delete('/api/proxy/keys/:id', async (req, res) => {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    try {
      const del = await pgEngine.query('DELETE FROM api_proxy_keys WHERE id = $1 RETURNING key_prefix, name', [
        String(req.params.id),
      ]);
      if (del.rows.length === 0) {
        res.status(404).json({ ok: false, error: 'کلید API یافت نشد.' });
        return;
      }
      await pgEngine.appendAuditLog({
        userId: admin.id,
        username: admin.username,
        fullName: admin.fullName,
        role: admin.role,
        actionType: 'delete',
        module: 'settings',
        entityLabel: `حذف کلید API (${del.rows[0].key_prefix})`,
        details: `حذف کلید ${del.rows[0].name}`,
      });
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ ok: false, error: err?.message || 'خطا در حذف کلید API' });
    }
  });

  app.get('/api/proxy/logs', async (req, res) => {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    try {
      const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 60));
      const result = await pgEngine.query(
        `SELECT id, direction, route_slug, method, status_code, latency_ms, actor, client_ip, error_summary, created_at
         FROM api_proxy_logs ORDER BY created_at DESC LIMIT $1`,
        [limit]
      );
      res.json({ ok: true, logs: result.rows });
    } catch (err) {
      res.status(500).json({ ok: false, error: err?.message || 'خطا در دریافت لاگ‌های پراکسی' });
    }
  });

  // ==================== Inbound Scoped External API (/api/v1/*) ====================
  async function authenticateExternalApiKey(req, res, requiredScope) {
    const startMs = Date.now();
    const rawHeaderKey =
      String(req.headers['x-api-key'] || '').trim() ||
      (String(req.headers.authorization || '').toLowerCase().startsWith('bearer meh_')
        ? String(req.headers.authorization || '').slice(7).trim()
        : '');

    if (!rawHeaderKey) {
      await logProxyCall({
        direction: 'inbound',
        routeSlug: req.path,
        method: req.method,
        statusCode: 401,
        latencyMs: Date.now() - startMs,
        actor: 'anonymous',
        clientIp: req.ip || '',
        errorSummary: 'Missing API key',
      });
      res.status(401).json({ ok: false, error: 'Missing X-API-Key header' });
      return null;
    }

    const incomingHash = sha256Hex(rawHeaderKey);
    const keysRes = await pgEngine.query('SELECT * FROM api_proxy_keys WHERE is_active = TRUE');
    const matched = keysRes.rows.find((row) => safeEqualHex(row.key_hash, incomingHash));

    if (!matched) {
      await logProxyCall({
        direction: 'inbound',
        routeSlug: req.path,
        method: req.method,
        statusCode: 401,
        latencyMs: Date.now() - startMs,
        actor: 'invalid_key',
        clientIp: req.ip || '',
        errorSummary: 'Invalid or revoked API key',
      });
      res.status(401).json({ ok: false, error: 'Invalid or revoked API key' });
      return null;
    }

    if (matched.expires_at && new Date(matched.expires_at).getTime() < Date.now()) {
      res.status(401).json({ ok: false, error: 'API key has expired' });
      return null;
    }

    const rl = rateLimiter(`in:${matched.id}`, Number(matched.rate_limit_per_min || 60));
    if (!rl.allowed) {
      await logProxyCall({
        direction: 'inbound',
        routeSlug: req.path,
        method: req.method,
        statusCode: 429,
        latencyMs: Date.now() - startMs,
        actor: matched.key_prefix,
        clientIp: req.ip || '',
        errorSummary: 'Rate limit exceeded',
      });
      res.status(429).json({ ok: false, error: 'Rate limit exceeded' });
      return null;
    }

    const scopes = Array.isArray(matched.scopes) ? matched.scopes : [];
    if (requiredScope && !scopes.includes(requiredScope)) {
      await logProxyCall({
        direction: 'inbound',
        routeSlug: req.path,
        method: req.method,
        statusCode: 403,
        latencyMs: Date.now() - startMs,
        actor: matched.key_prefix,
        clientIp: req.ip || '',
        errorSummary: `Missing scope: ${requiredScope}`,
      });
      res.status(403).json({ ok: false, error: `Forbidden: missing required scope '${requiredScope}'` });
      return null;
    }

    await pgEngine.query('UPDATE api_proxy_keys SET last_used_at = NOW(), last_ip = $1 WHERE id = $2', [
      String(req.ip || '').slice(0, 64),
      matched.id,
    ]);
    await logProxyCall({
      direction: 'inbound',
      routeSlug: req.path,
      method: req.method,
      statusCode: 200,
      latencyMs: Date.now() - startMs,
      actor: matched.key_prefix,
      clientIp: req.ip || '',
      errorSummary: '',
    });

    return matched;
  }

  app.get('/api/v1/summary', async (req, res) => {
    const keyRow = await authenticateExternalApiKey(req, res, 'read:summary');
    if (!keyRow) return;
    try {
      const summary = await pgEngine.getFinancialSummaryForBot();
      res.json({ ok: true, data: summary });
    } catch {
      res.status(500).json({ ok: false, error: 'Failed to compute summary' });
    }
  });

  app.get('/api/v1/contacts', async (req, res) => {
    const keyRow = await authenticateExternalApiKey(req, res, 'read:contacts');
    if (!keyRow) return;
    try {
      const db = await pgEngine.getDatabaseSnapshot();
      const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 100));
      const contacts = (db.contacts || []).slice(0, limit).map((c) => ({
        id: c.id,
        code: c.code,
        name: c.name,
        companyName: c.companyName || '',
        type: c.type,
        phone: c.phone || '',
        mobile: c.mobile || '',
      }));
      res.json({ ok: true, count: contacts.length, data: contacts });
    } catch {
      res.status(500).json({ ok: false, error: 'Failed to load contacts' });
    }
  });

  app.get('/api/v1/products', async (req, res) => {
    const keyRow = await authenticateExternalApiKey(req, res, 'read:products');
    if (!keyRow) return;
    try {
      const db = await pgEngine.getDatabaseSnapshot();
      const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 100));
      const products = (db.products || []).slice(0, limit).map((p) => ({
        id: p.id,
        code: p.code,
        title: p.title,
        unit: p.unit,
        stockQuantity: Number(p.stockQuantity || 0),
        salePrice: Number(p.salePrice || 0),
        isService: Boolean(p.isService),
      }));
      res.json({ ok: true, count: products.length, data: products });
    } catch {
      res.status(500).json({ ok: false, error: 'Failed to load products' });
    }
  });

  app.get('/api/v1/invoices', async (req, res) => {
    const keyRow = await authenticateExternalApiKey(req, res, 'read:invoices');
    if (!keyRow) return;
    try {
      const db = await pgEngine.getDatabaseSnapshot();
      const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 100));
      const invoices = (db.invoices || []).slice(0, limit).map((inv) => ({
        id: inv.id,
        invoiceNumber: inv.invoiceNumber,
        type: inv.type,
        date: inv.date,
        contactId: inv.contactId,
        contactName: inv.contactName,
        grandTotal: Number(inv.grandTotal || 0),
        status: inv.status,
      }));
      res.json({ ok: true, count: invoices.length, data: invoices });
    } catch {
      res.status(500).json({ ok: false, error: 'Failed to load invoices' });
    }
  });

  app.get('/api/v1/cheques', async (req, res) => {
    const keyRow = await authenticateExternalApiKey(req, res, 'read:cheques');
    if (!keyRow) return;
    try {
      const db = await pgEngine.getDatabaseSnapshot();
      const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 100));
      const cheques = (db.cheques || []).slice(0, limit).map((ch) => ({
        id: ch.id,
        type: ch.type,
        chequeNumber: ch.chequeNumber,
        sayadId: ch.sayadId || ch.sayadNumber || '',
        amount: Number(ch.amount || 0),
        dueDate: ch.dueDate,
        bankName: ch.bankName,
        contactName: ch.contactName,
        status: ch.status,
      }));
      res.json({ ok: true, count: cheques.length, data: cheques });
    } catch {
      res.status(500).json({ ok: false, error: 'Failed to load cheques' });
    }
  });

  app.get('/api/v1/reports/debtors-creditors', async (req, res) => {
    const keyRow = await authenticateExternalApiKey(req, res, 'read:reports');
    if (!keyRow) return;
    try {
      const db = await pgEngine.getDatabaseSnapshot();
      const balMap = new Map();
      for (const c of db.contacts || []) {
        balMap.set(c.id, { id: c.id, name: c.name, type: c.type, debit: 0, credit: 0 });
      }
      for (const v of db.vouchers || []) {
        for (const it of v.items || []) {
          if (it.contactId && balMap.has(it.contactId) && (it.accountCode === '10301' || it.accountCode === '30101')) {
            const row = balMap.get(it.contactId);
            row.debit += Number(it.debit || 0);
            row.credit += Number(it.credit || 0);
          }
        }
      }
      const rows = Array.from(balMap.values())
        .map((r) => ({ ...r, balance: r.debit - r.credit }))
        .filter((r) => r.balance !== 0)
        .sort((a, b) => b.balance - a.balance);

      res.json({
        ok: true,
        currency: db.settings?.currency || 'تومان',
        count: rows.length,
        data: rows,
      });
    } catch {
      res.status(500).json({ ok: false, error: 'Failed to compute report' });
    }
  });

  app.post('/api/v1/outbound/:slug', async (req, res) => {
    const keyRow = await authenticateExternalApiKey(req, res, 'proxy:outbound');
    if (!keyRow) return;
    try {
      const slug = sanitizeSlug(req.params.slug);
      const result = await pgEngine.query(
        'SELECT * FROM api_proxy_routes WHERE slug = $1 AND is_active = TRUE LIMIT 1',
        [slug]
      );
      const route = result.rows[0];
      if (!route) {
        res.status(404).json({ ok: false, error: 'Active proxy route not found' });
        return;
      }
      const outcome = await executeOutboundProxy(route, req.body || {}, `key:${keyRow.key_prefix}`, req.ip || '');
      res.status(outcome.status).json(outcome.payload);
    } catch (err) {
      res.status(400).json({ ok: false, error: err?.message || 'Invalid proxy call' });
    }
  });

  return {
    encryptionSource: ENCRYPTION_SOURCE,
    validateSafeUpstreamUrl,
    ALL_SCOPES,
  };
}

module.exports = {
  mountApiProxyGateway,
  validateSafeUpstreamUrl,
  encryptSecret,
  decryptSecret,
};
