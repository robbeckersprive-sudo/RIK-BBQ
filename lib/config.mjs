function endpoint(raw, redis = false) {
  const u = new URL(raw);
  if (u.protocol !== 'https:' || u.origin !== raw || u.port || !u.hostname.includes('.') ||
      (redis && !/^[a-z0-9.-]+\.upstash\.io$/.test(u.hostname))) throw new Error('Controleer de domeinnaam.');
  return u.origin;
}
export const origin = () => endpoint(process.env.RIK_ORIGIN);
export function configured() {
  try {
    origin();
    endpoint(process.env.UPSTASH_REDIS_REST_URL, true);
    const k = Buffer.from(process.env.RIK_OAUTH_KEY || '', 'base64');
    return k.length === 32 && k.toString('base64') === process.env.RIK_OAUTH_KEY &&
      (process.env.RIK_ADMIN_SECRET || '').length >= 32 && !!process.env.UPSTASH_REDIS_REST_TOKEN &&
      (!process.env.VERCEL_ENV || process.env.VERCEL_ENV === 'production');
  } catch { return false; }
}
export async function redis(...args) {
  const reply = await fetch(endpoint(process.env.UPSTASH_REDIS_REST_URL, true), {
    method:'POST', redirect:'error', signal: AbortSignal.timeout(6000),
    headers:{Authorization:'Bearer ' + process.env.UPSTASH_REDIS_REST_TOKEN,'Content-Type':'application/json'},
    body:JSON.stringify(args.map(String))
  });
  const result = reply.ok && await reply.json();
  if (!result || result.error || !('result' in result)) throw new Error('Opslag niet beschikbaar.');
  return result.result;
}

