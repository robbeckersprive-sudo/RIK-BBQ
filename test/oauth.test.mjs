import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { begin, complete, connected, disconnect, metadata, token } from '../lib/oauth.mjs';

const mcp = 'https://mcp.higgsfield.ai/mcp';
const metadataURL = 'https://mcp.higgsfield.ai/.well-known/oauth-protected-resource/mcp';
const issuer = 'https://auth.higgsfield.ai';
const site = 'https://studio.example.com';
const store = 'https://test.upstash.io';

// No real credential or network access. Model Redis operations atomically.
function command(db, [op, key, ...args]) {
  switch (op) {
    case 'GET': return db.get(key) ?? null;
    case 'GETDEL': {
      const v = db.get(key);
      db.delete(key);
      return v ?? null;
    }
    case 'DEL': return [key, ...args].filter(k => db.delete(k)).length;
    case 'SET':
      if (args.includes('NX') && db.has(key)) return null;
      db.set(key, args[0]);
      return 'OK';
    case 'EVAL': {
      const [n, old, target, expected, replacement] = args;
      if (n === '1') return Number(db.get(old) === target && db.delete(old));
      if (db.get(old) !== expected) return 0;
      db.set(target, replacement);
      if (old !== target) db.delete(old);
      return 1;
    }
    default: throw new Error('Unexpected Redis operation');
  }
}

function fixture(t) {
  Object.assign(process.env, {
    RIK_ORIGIN: site, RIK_OAUTH_KEY: randomBytes(32).toString('base64'),
    UPSTASH_REDIS_REST_URL: store, UPSTASH_REDIS_REST_TOKEN: 'test-only'
  });
  const f = {
    db: new Map(), requests: [], grants: [],
    challenge: 'Bearer resource_metadata="' + metadataURL + '", scope="video"',
    info: { resource: mcp, authorization_servers: [issuer], scopes_supported: ['image', 'video'] },
    doc: {
      issuer, client_id_metadata_document_supported: true,
      authorization_endpoint: issuer + '/authorize', token_endpoint: issuer + '/token',
      code_challenge_methods_supported: ['S256']
    },
    reply: { access_token: 'private-test-access', refresh_token: 'private-test-refresh', token_type: 'Bearer', expires_in: 3600 }
  };
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const u = new URL(url);
    if (u.origin === store) return Response.json({ result: command(f.db, JSON.parse(init.body)) });
    f.requests.push(u.href);
    assert.equal(init.redirect, 'error');
    if (u.href === mcp) return new Response(null, {status: 401, headers: { 'WWW-Authenticate': f.challenge }});
    if (u.href === metadataURL) return f.rootOnly ? new Response(null, {status: 404}) : Response.json(f.info);
    if (u.href === metadataURL.slice(0, -4)) return Response.json(f.info);
    if (u.href === issuer + '/.well-known/oauth-authorization-server') {
      return f.oidcOnly ? new Response(null, {status: 404}) : Response.json(f.doc);
    }
    if (u.href === issuer + '/.well-known/openid-configuration') return Response.json(f.doc);
    if (u.href === issuer + '/token') {
      f.grants.push(Object.fromEntries(new URLSearchParams(init.body)));
      if (f.onGrant) await f.onGrant();
      return Response.json(f.reply, { status: f.status || 200 });
    }
    throw new Error('Unexpected fetch');
  });
  return f;
}

test('public client, resource, PKCE, session binding, one-shot state and encrypted grant', async t => {
  const f = fixture(t);
  assert.equal(await connected(), false);
  const meta = metadata();
  assert.equal(meta.client_id, site + '/api/higgsfield/client.json');
  assert.deepEqual(meta.redirect_uris, [site + '/api/higgsfield/callback']);
  const login = new URL(await begin('first-session'));
  const p = login.searchParams;
  assert.equal(login.origin, issuer);
  assert.equal(p.get('client_id'), meta.client_id);
  assert.equal(p.get('redirect_uri'), meta.redirect_uris[0]);
  assert.equal(p.get('scope'), 'video');
  assert.equal(p.get('resource'), mcp);
  assert.equal(p.get('code_challenge_method'), 'S256');
  const state = p.get('state');
  assert.equal([...f.db].flat().join('').includes(state), false);
  await assert.rejects(complete('second-session', 'abc', state));
  assert.equal(f.grants.length, 0);
  await complete('first-session', 'abc', state);
  await assert.rejects(complete('first-session', 'abc', state));
  assert.equal(f.grants.length, 1);
  assert.equal(f.grants[0].resource, mcp);
  assert.equal(f.grants[0].grant_type, 'authorization_code');
  assert.equal(createHash('sha256').update(f.grants[0].code_verifier).digest('base64url'), p.get('code_challenge'));
  assert.equal(await connected(), true);
  assert.equal(await token(), f.reply.access_token);
  assert.doesNotMatch([...f.db.values()].join(''), /private-test/);
  assert.ok([...f.db.keys()].every(k => k.startsWith('rikbbq:oauth:')));
  await disconnect();
  assert.equal(await connected(), false);
  await assert.rejects(token());
});

test('rejects unsafe runtime endpoints, incorrect issuer and missing PKCE', async t => {
  const f = fixture(t);
  for (const unsafe of ['https://higgsfield.ai.example.com/token', 'https://user@auth.higgsfield.ai/token',
    'https://mcp.higgsfield.ai:8443/token', 'http://auth.higgsfield.ai/token']) {
    f.doc.token_endpoint = unsafe;
    await assert.rejects(begin('one'));
    assert.ok(!f.requests.includes(unsafe));
  }
  f.doc.token_endpoint = issuer + '/token';
  f.doc.issuer = 'https://mcp.higgsfield.ai';
  await assert.rejects(begin('one'));
  f.doc.issuer = issuer;
  f.doc.code_challenge_methods_supported = ['plain'];
  await assert.rejects(begin('one'));
  f.challenge = 'Bearer resource_metadata="https://example.com/other"';
  await assert.rejects(begin('one'));
  assert.ok(!f.requests.includes('https://example.com/other'));
  assert.equal(f.db.size, 0);
});

test('without challenge metadata, try root resource and OIDC discovery', async t => {
  const f = fixture(t);
  f.challenge = 'Bearer';
  f.rootOnly = f.oidcOnly = true;
  const p = new URL(await begin('session')).searchParams;
  assert.equal(p.get('scope'), 'image video');
  assert.deepEqual(f.requests, [
    mcp, metadataURL, metadataURL.slice(0, -4),
    issuer + '/.well-known/oauth-authorization-server', issuer + '/.well-known/openid-configuration'
  ]);
});

test('parallel readers rotate one refresh token only once', async t => {
  const f = fixture(t);
  f.reply.expires_in = 5;
  await complete('session', 'code', new URL(await begin('session')).searchParams.get('state'));
  f.reply = { ...f.reply, expires_in: 3600, access_token: 'renewed', refresh_token: 'rotated' };
  assert.deepEqual(await Promise.all([token(), token()]), ['renewed', 'renewed']);
  assert.equal(f.grants.length, 2);
  assert.equal(f.grants[1].grant_type, 'refresh_token');
  assert.equal(f.grants[1].refresh_token, 'private-test-refresh');
  assert.equal(f.grants[1].resource, mcp);
});

test('disconnect overrides pending and in-flight authorizations', async t => {
  const f = fixture(t);
  const state = new URL(await begin('a')).searchParams.get('state');
  await disconnect();
  await assert.rejects(complete('a', 'code', state));
  assert.equal(f.grants.length, 0);
  f.onGrant = disconnect;
  await assert.rejects(complete('a', 'code', new URL(await begin('a')).searchParams.get('state')));
  assert.equal(await connected(), false);
});

test('a temporary outage preserves the connection, a revoked grant is forgotten', async t => {
  const f = fixture(t);
  f.reply.expires_in = 5;
  await complete('session', 'code', new URL(await begin('session')).searchParams.get('state'));
  f.status = 503;
  f.reply = { error: 'temporarily_unavailable' };
  await assert.rejects(token());
  assert.equal(await connected(), true);
  f.status = 400;
  f.reply = { error: 'invalid_grant' };
  await assert.rejects(token());
  assert.equal(await connected(), false);
});
