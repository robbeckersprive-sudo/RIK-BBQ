// One private connection per studio. No provider credential leaves the server.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { origin, redis } from './config.mjs';

const resource = 'https://mcp.higgsfield.ai/mcp';
const service = new URL(resource).origin;
const prefix = 'rikbbq:oauth:';
const access = prefix + 'grant';
const attempt = prefix + 'attempt';
const lock = prefix + 'refresh';
const nonce = () => randomBytes(32).toString('base64url');
const sha = value => createHash('sha256').update(value).digest('base64url');
const error = () => new Error('De Higgsfield-koppeling is niet beschikbaar. Verbind opnieuw.');
const check = ok => { if (!ok) throw error(); };
const valid = x => typeof x === 'string' && x.length > 0 && x.length <= 32768 && !/\s/.test(x);

export function metadata() {
  const site = origin();
  check(site.startsWith('https://') && new URL(site).origin === site);
  return {
    client_id: site + '/api/higgsfield/client.json',
    client_name: 'RIK BBQ Filmstudio',
    client_uri: site,
    redirect_uris: [site + '/api/higgsfield/callback'],
    response_types: ['code'],
    grant_types: ['authorization_code', 'refresh_token'],
    token_endpoint_auth_method: 'none'
  };
}

function secret() {
  const value = process.env.RIK_OAUTH_KEY;
  const key = Buffer.from(value || '', 'base64');
  check(key.length === 32 && key.toString('base64') === value);
  return key;
}

// Bind each ciphertext to its storage key and deployment, including pending PKCE data.
const context = name => Buffer.from(JSON.stringify([metadata().client_id, name]));
function seal(name, record) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', secret(), iv);
  cipher.setAAD(context(name));
  const data = Buffer.concat([cipher.update(JSON.stringify(record)), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64url');
}
function open(name, value) {
  check(value);
  const data = Buffer.from(value, 'base64url');
  const cipher = createDecipheriv('aes-256-gcm', secret(), data.subarray(0, 12));
  cipher.setAAD(context(name));
  cipher.setAuthTag(data.subarray(12, 28));
  return JSON.parse(Buffer.concat([cipher.update(data.subarray(28)), cipher.final()]).toString());
}

function official(raw) {
  const url = new URL(raw);
  check(url.protocol === 'https:' && !url.port && !url.username && !url.password && !url.hash);
  check(url.hostname === 'higgsfield.ai' || url.hostname.endsWith('.higgsfield.ai'));
  return url;
}

async function request(url, options = {}) {
  return fetch(official(url).href, {
    headers: { Accept: 'application/json' }, ...options, redirect: 'error',
    cache: 'no-store', signal: AbortSignal.timeout(7000)
  });
}

async function discover(candidates) {
  for (const candidate of new Set(candidates)) {
    const r = await request(candidate);
    if (r.ok) return r.json();
    check(r.status === 404 || r.status === 405);
  }
  throw error();
}

// MCP authorization discovery (RFC 9728 and RFC 8414). Even URLs from a
// legitimate discovery response are untrusted until checked individually.
async function provider() {
  const probe = await request(resource, { headers: { Accept: 'text/event-stream' } });
  const challenge = probe.status === 401 ? probe.headers.get('www-authenticate') || '' : '';
  await probe.body?.cancel();
  const pointer = challenge.match(/\bresource_metadata="([^"]+)"/i)?.[1];
  if (pointer) check(official(pointer).origin === service);
  const wellKnown = service + '/.well-known/oauth-protected-resource';
  const info = await discover(pointer ? [pointer] : [wellKnown + '/mcp', wellKnown]);
  const target = official(info.resource);
  check(target.origin === service && !target.search && ['/', '/mcp', '/mcp/'].includes(target.pathname));
  const issuer = official(info.authorization_servers?.[0]);
  check(!issuer.search);
  const path = issuer.pathname.replace(/\/$/, '');
  const root = issuer.origin + '/.well-known/';
  const doc = await discover([
    root + 'oauth-authorization-server' + path,
    root + 'openid-configuration' + path,
    issuer.origin + path + '/.well-known/openid-configuration'
  ]);
  check(doc.issuer === info.authorization_servers[0]);
  check(doc.client_id_metadata_document_supported !== false);
  check(Array.isArray(doc.code_challenge_methods_supported) && doc.code_challenge_methods_supported.includes('S256'));
  const scope = challenge.match(/\bscope="([^"]+)"/i)?.[1] || info.scopes_supported?.join(' ');
  return {
    authorization: official(doc.authorization_endpoint),
    endpoint: official(doc.token_endpoint).href, scope,
    audience: info.resource
  };
}

const pending = (session, state) => {
  check(valid(session) && typeof state === 'string' && /^[A-Za-z0-9_-]{43}$/.test(state));
  return prefix + 'pending:' + sha(JSON.stringify([session, state]));
};

export async function begin(sessionId) {
  try {
    const client = metadata();
    const state = nonce();
    const name = pending(sessionId, state);
    const verifier = nonce();
    const { authorization, endpoint, scope, audience } = await provider();
    const params = {
      response_type: 'code', client_id: client.client_id, redirect_uri: client.redirect_uris[0],
      resource: audience, state, code_challenge_method: 'S256', code_challenge: sha(verifier)
    };
    if (scope) params.scope = scope;
    for (const [k, v] of Object.entries(params)) authorization.searchParams.set(k, v);
    const id = nonce();
    const record = seal(name, { id, endpoint, audience, verifier });
    check(await redis('SET', name, record, 'EX', '600', 'NX'));
    check(await redis('SET', attempt, id, 'EX', '600'));
    return authorization.href;
  } catch { throw error(); }
}

async function exchange(grant, fields, current) {
  const body = new URLSearchParams({
    client_id: metadata().client_id, resource: grant.audience, ...fields
  });
  const r = await request(grant.endpoint, { method: 'POST', body });
  const reply = await r.json();
  if (!r.ok) {
    // Drop a definitively invalid refresh grant, but preserve it on a transient
    // outage. A new login may already have replaced it in the meantime.
    if (current && r.status === 400 && reply.error === 'invalid_grant') {
      await redis('EVAL', removeIfMatching, '1', access, current);
    }
    throw error();
  }
  check(valid(reply.access_token) && /^bearer$/i.test(reply.token_type));
  const refresh = reply.refresh_token ?? grant.refresh;
  const seconds = Number(reply.expires_in ?? 3600);
  check(Number.isSafeInteger(seconds) && seconds > 0 && seconds < 1e9);
  check(refresh === undefined || valid(refresh));
  return {
    endpoint: grant.endpoint, audience: grant.audience, refresh,
    bearer: reply.access_token, expires: Date.now() + seconds * 1000
  };
}

// A newer login or a disconnect takes precedence over an in-flight response.
const publish = `
  if redis.call('GET', KEYS[1]) ~= ARGV[1] then return 0 end
  redis.call('SET', KEYS[2], ARGV[2])
  if KEYS[1] ~= KEYS[2] then redis.call('DEL', KEYS[1]) end
  return 1`;

export async function complete(sessionId, code, state) {
  try {
    const name = pending(sessionId, state);
    const record = open(name, await redis('GETDEL', name));
    check(valid(code) && record.id === await redis('GET', attempt));
    const next = await exchange(record, {
      grant_type: 'authorization_code', code, code_verifier: record.verifier,
      redirect_uri: metadata().redirect_uris[0]
    });
    check(await redis('EVAL', publish, '2', attempt, access, record.id, seal(access, next)));
  } catch { throw error(); }
}

export async function connected() {
  try {
    const grant = open(access, await redis('GET', access));
    return valid(grant.bearer) && (Date.now() < grant.expires || valid(grant.refresh));
  } catch { return false; }
}

const removeIfMatching = `
  if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end
  return 0`;

export async function token() {
  try {
    const owner = nonce();
    for (let i = 0; i < 30; i++) {
      const saved = await redis('GET', access);
      const grant = open(access, saved);
      if (Date.now() + (grant.refresh ? 30000 : 0) < grant.expires) return grant.bearer;
      check(grant.refresh);
      if (!await redis('SET', lock, owner, 'EX', '20', 'NX')) {
        await sleep(250);
        continue;
      }
      try {
        if (await redis('GET', access) !== saved) continue;
        const next = await exchange(grant, { grant_type: 'refresh_token', refresh_token: grant.refresh }, saved);
        check(await redis('EVAL', publish, '2', access, access, saved, seal(access, next)));
        return next.bearer;
      } finally {
        await redis('EVAL', removeIfMatching, '1', lock, owner);
      }
    }
    throw error();
  } catch { throw error(); }
}

export async function disconnect() {
  try {
    // Forget this studio's grant locally without affecting any other client.
    await redis('DEL', access, attempt);
  } catch { throw error(); }
}
