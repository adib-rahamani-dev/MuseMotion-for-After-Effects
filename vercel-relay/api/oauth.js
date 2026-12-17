'use strict';

const querystring = require('node:querystring');
const {
  sendJson,
  handlePreflight,
  enforceRateLimit,
  getClientIp
} = require('./_auth');
const { getRedisClient } = require('./_redis');
const { buildIdentityRegistry, sha256Hex, safeJsonParse } = require('../lib/security');
const { ALL_SCOPES } = require('../lib/scopes');
const {
  DEFAULT_OAUTH_SCOPES,
  normalizeRequestedScopes,
  isValidRedirectUri,
  registerClient,
  getClient,
  createAuthRequest,
  getAuthRequest,
  approveAuthRequest,
  exchangeAuthorizationCode,
  refreshOAuthToken,
  revokeOAuthToken,
  introspectOAuthToken
} = require('./_oauth');

const ISSUER = 'https://musemotion-relay.vercel.app';
const RESOURCE_URI = 'https://musemotion-relay.vercel.app/mcp';

const SCOPE_LABELS_FA = {
  'project:read': 'خواندن اطلاعات و دارایی‌های پروژه',
  'composition:read': 'خواندن کامپوزیشن‌ها و فریم‌ها',
  'layer:read': 'خواندن لایه‌ها، افکت‌ها و کی‌فریم‌ها',
  'text:edit': 'ویرایش متن و فونت لایه‌ها',
  'layer:edit': 'ساخت و ویرایش لایه‌ها و تایم‌لاین',
  'effect:edit': 'اعمال و ویرایش افکت‌ها و انیمیشن',
  'audio:edit': 'افزودن و تنظیم لایه‌های صوتی',
  'project:save': 'ذخیرهٔ پروژه (نیازمند تأیید)',
  'render:start': 'افزودن به صف رندر و خروجی (نیازمند تأیید)',
  'computer:observe': 'مشاهدهٔ صفحه در Desktop Companion',
  'computer:control': 'کنترل ماوس و کیبورد (فقط در Full Access)',
  'avatar:control': 'تغییر حالت و پیام آواتار Muse'
};

function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function readRawBody(req, maxBytes = 65536) {
  if (req.body !== undefined) {
    if (typeof req.body === 'string') return req.body;
    if (typeof req.body === 'object' && req.body !== null) return JSON.stringify(req.body);
  }
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > maxBytes) {
        reject(new Error('Body too large'));
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function parseFlexibleBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  const raw = await readRawBody(req);
  const ct = String((req.headers && req.headers['content-type']) || '').toLowerCase();
  if (ct.includes('application/x-www-form-urlencoded')) {
    return querystring.parse(raw);
  }
  const parsed = safeJsonParse(raw);
  if (parsed.ok) return parsed.value;
  return querystring.parse(raw);
}

function renderConsentHtml({ authReq, errorMsg = '' }) {
  const redirectHost = (() => {
    try { return new URL(authReq.redirect_uri).origin; } catch (_e) { return authReq.redirect_uri; }
  })();
  const scopeItems = authReq.scopes.map((s) => (
    `<li><span class="scope-fa">${escapeHtml(SCOPE_LABELS_FA[s] || s)}</span><code class="scope-code">${escapeHtml(s)}</code></li>`
  )).join('');

  return `<!doctype html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>تأیید اتصال امن MuseMotion</title>
<style>
  :root { color-scheme: light; }
  body { margin:0; font-family: Tahoma, system-ui, -apple-system, sans-serif; background:#FAF7F1; color:#211B16; display:flex; align-items:center; justify-content:center; min-height:100vh; padding:20px; }
  .card { width:100%; max-width:460px; background:#FFFDF9; border:1px solid rgba(60,45,35,0.09); border-radius:22px; padding:26px; box-shadow:0 18px 48px rgba(45,32,20,0.07); }
  .brand { display:flex; align-items:center; gap:10px; margin-bottom:16px; }
  .dot { width:12px; height:12px; border-radius:50%; background:#F97316; }
  h1 { font-size:18px; margin:0; font-weight:700; }
  .sub { color:#7A6F66; font-size:13px; margin:8px 0 18px; line-height:1.7; }
  .meta { background:#FAF7F1; border-radius:14px; padding:12px 14px; font-size:12px; margin-bottom:16px; line-height:1.8; }
  ul.scopes { list-style:none; padding:0; margin:0 0 18px; }
  ul.scopes li { display:flex; justify-content:space-between; align-items:center; gap:8px; padding:8px 0; border-bottom:1px solid rgba(60,45,35,0.06); font-size:12px; }
  ul.scopes li:last-child { border-bottom:none; }
  .scope-code { font-family:monospace; font-size:11px; color:#7A6F66; direction:ltr; }
  label { display:block; font-size:12px; font-weight:600; margin-bottom:6px; }
  input[type=password] { width:100%; box-sizing:border-box; padding:11px 13px; border-radius:12px; border:1px solid rgba(60,45,35,0.16); background:#fff; font-size:13px; margin-bottom:14px; }
  .actions { display:flex; gap:10px; }
  button { flex:1; border:none; border-radius:14px; padding:12px 16px; font-size:13px; font-weight:600; cursor:pointer; }
  .approve { background:#F97316; color:#fff; }
  .deny { background:rgba(60,45,35,0.08); color:#211B16; }
  .err { background:rgba(220,38,38,0.08); color:#991B1B; padding:10px 12px; border-radius:12px; font-size:12px; margin-bottom:14px; }
</style>
</head>
<body>
  <div class="card">
    <div class="brand"><span class="dot"></span><h1>درخواست اتصال امن به MuseMotion</h1></div>
    <p class="sub">کلاینت <strong>${escapeHtml(authReq.client_name)}</strong> درخواست دسترسی به After Effects شما را دارد. این اتصال بدون تأیید شما انجام نمی‌شود.</p>
    ${errorMsg ? `<div class="err">${escapeHtml(errorMsg)}</div>` : ''}
    <div class="meta">
      <div><strong>مقصد بازگشت:</strong> <span dir="ltr">${escapeHtml(redirectHost)}</span></div>
      <div><strong>دستگاه:</strong> <span dir="ltr">${escapeHtml(authReq.deviceId)}</span></div>
      <div><strong>اعتبار توکن:</strong> دسترسی کوتاه‌مدت (۱۵ دقیقه) + Refresh چرخشی</div>
    </div>
    <ul class="scopes">${scopeItems}</ul>
    <form method="POST" action="/oauth/approve">
      <input type="hidden" name="request_id" value="${escapeHtml(authReq.id)}" />
      <label for="owner_token">توکن مدیریتی صاحب دستگاه (Owner / Panel Token از <code>config.json</code>)</label>
      <input id="owner_token" name="owner_token" type="password" autocomplete="off" placeholder="توکن مدیریتی را برای تأیید وارد کنید…" required />
      <div class="actions">
        <button class="approve" type="submit" name="decision" value="approve">تأیید و اتصال امن</button>
        <button class="deny" type="submit" name="decision" value="deny" formnovalidate>رد درخواست</button>
      </div>
    </form>
  </div>
</body>
</html>`;
}

module.exports = async (req, res) => {
  if (req.method === 'OPTIONS') return handlePreflight(req, res);

  const u = new URL(req.url, ISSUER);
  const op = u.searchParams.get('op') || '';

  if (op === 'protected_resource') {
    return sendJson(req, res, 200, {
      resource: RESOURCE_URI,
      authorization_servers: [ISSUER],
      scopes_supported: ALL_SCOPES.filter((s) => s !== 'admin:manage' && s !== 'destructive:approve'),
      bearer_methods_supported: ['header'],
      resource_name: 'MuseMotion for After Effects MCP'
    });
  }

  if (op === 'auth_server') {
    return sendJson(req, res, 200, {
      issuer: ISSUER,
      authorization_endpoint: `${ISSUER}/oauth/authorize`,
      token_endpoint: `${ISSUER}/oauth/token`,
      registration_endpoint: `${ISSUER}/oauth/register`,
      revocation_endpoint: `${ISSUER}/oauth/revoke`,
      introspection_endpoint: `${ISSUER}/oauth/introspect`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none', 'client_secret_post'],
      scopes_supported: DEFAULT_OAUTH_SCOPES.concat(['project:save', 'render:start', 'computer:observe', 'computer:control'])
    });
  }

  const redis = getRedisClient(process.env);
  if (!redis.configured) {
    return sendJson(req, res, 503, { error: 'server_error', error_description: 'Durable storage unavailable.' });
  }

  const ipHash = sha256Hex(getClientIp(req)).slice(0, 16);
  const rl = await enforceRateLimit(redis, `oauth:${op}:${ipHash}`, { limit: 60, windowSec: 60 });
  if (!rl.ok) {
    res.setHeader('Retry-After', String(rl.retryAfterSec));
    return sendJson(req, res, 429, { error: 'rate_limited', error_description: 'Too many OAuth requests.' });
  }

  if (op === 'register') {
    if (req.method !== 'POST') return sendJson(req, res, 405, { error: 'invalid_request' });
    const body = await parseFlexibleBody(req);
    const out = await registerClient(redis, body);
    if (!out.ok) return sendJson(req, res, 400, { error: out.error, error_description: out.description });
    return sendJson(req, res, 201, out.client);
  }

  if (op === 'authorize') {
    const responseType = u.searchParams.get('response_type');
    const clientId = u.searchParams.get('client_id');
    const redirectUri = u.searchParams.get('redirect_uri');
    const codeChallenge = u.searchParams.get('code_challenge');
    const challengeMethod = u.searchParams.get('code_challenge_method');
    const scopeParam = u.searchParams.get('scope') || '';
    const state = u.searchParams.get('state') || '';
    const resource = u.searchParams.get('resource') || RESOURCE_URI;

    if (responseType !== 'code' || !clientId || !redirectUri || !codeChallenge || challengeMethod !== 'S256') {
      return sendJson(req, res, 400, {
        error: 'invalid_request',
        error_description: 'response_type=code, client_id, redirect_uri, code_challenge, and code_challenge_method=S256 are required.'
      });
    }

    const client = await getClient(redis, clientId);
    if (!client || !Array.isArray(client.redirect_uris) || !client.redirect_uris.includes(redirectUri) || !isValidRedirectUri(redirectUri)) {
      return sendJson(req, res, 400, { error: 'invalid_client', error_description: 'Unregistered client_id or mismatched redirect_uri.' });
    }

    const scopes = normalizeRequestedScopes(scopeParam);
    if (scopes.length === 0) {
      return sendJson(req, res, 400, { error: 'invalid_scope', error_description: 'No valid scopes requested.' });
    }

    const authReq = await createAuthRequest(redis, {
      client_id: clientId,
      client_name: client.client_name,
      redirect_uri: redirectUri,
      code_challenge: codeChallenge,
      scopes,
      state,
      resource,
      deviceId: 'default'
    });

    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'");
    res.end(renderConsentHtml({ authReq }));
    return;
  }

  if (op === 'approve') {
    if (req.method !== 'POST') return sendJson(req, res, 405, { error: 'invalid_request' });
    const body = await parseFlexibleBody(req);
    const reqId = String(body.request_id || '');
    const decision = String(body.decision || 'deny');
    const authReq = await getAuthRequest(redis, reqId);
    if (!authReq) {
      return sendJson(req, res, 400, { error: 'invalid_request', error_description: 'Authorization request not found or expired.' });
    }

    if (decision !== 'approve') {
      const denied = await approveAuthRequest(redis, { reqId, approved: false });
      res.statusCode = 302;
      res.setHeader('Location', denied.redirectTo);
      res.end();
      return;
    }

    const registry = buildIdentityRegistry({ env: process.env });
    const ownerCheck = registry.authenticate(String(body.owner_token || '').trim(), {});
    if (!ownerCheck.ok || !ownerCheck.identity.canApprove) {
      res.statusCode = 403;
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(renderConsentHtml({ authReq, errorMsg: 'توکن مدیریتی نامعتبر است. فقط صاحب دستگاه (Owner/Panel) می‌تواند اتصال را تأیید کند.' }));
      return;
    }

    const approved = await approveAuthRequest(redis, { reqId, approved: true, actorId: ownerCheck.identity.id });
    if (!approved.ok) {
      return sendJson(req, res, 400, { error: approved.error, error_description: approved.description });
    }
    res.statusCode = 302;
    res.setHeader('Location', approved.redirectTo);
    res.end();
    return;
  }

  if (op === 'token') {
    if (req.method !== 'POST') return sendJson(req, res, 405, { error: 'invalid_request' });
    const body = await parseFlexibleBody(req);
    const grantType = String(body.grant_type || '');

    if (grantType === 'authorization_code') {
      const out = await exchangeAuthorizationCode(redis, {
        code: body.code,
        client_id: body.client_id,
        redirect_uri: body.redirect_uri,
        code_verifier: body.code_verifier,
        resource: body.resource
      });
      if (!out.ok) return sendJson(req, res, 400, { error: out.error, error_description: out.description });
      return sendJson(req, res, 200, out.tokens);
    }

    if (grantType === 'refresh_token') {
      const out = await refreshOAuthToken(redis, {
        refresh_token: body.refresh_token,
        client_id: body.client_id
      });
      if (!out.ok) return sendJson(req, res, 400, { error: out.error, error_description: out.description });
      return sendJson(req, res, 200, out.tokens);
    }

    return sendJson(req, res, 400, { error: 'unsupported_grant_type', error_description: 'Use authorization_code or refresh_token.' });
  }

  if (op === 'revoke') {
    if (req.method !== 'POST') return sendJson(req, res, 405, { error: 'invalid_request' });
    const body = await parseFlexibleBody(req);
    await revokeOAuthToken(redis, body.token);
    return sendJson(req, res, 200, { ok: true });
  }

  if (op === 'introspect') {
    if (req.method !== 'POST') return sendJson(req, res, 405, { error: 'invalid_request' });
    const body = await parseFlexibleBody(req);
    const info = await introspectOAuthToken(redis, body.token);
    return sendJson(req, res, 200, info);
  }

  return sendJson(req, res, 404, { error: 'not_found' });
};
