import { createPublicKey, verify } from 'node:crypto';
import { RequestError } from './jobs.js';

const issuer = 'forge/invocation-token';
const jwksUrl = 'https://forge.cdn.prod.atlassian-dev.net/.well-known/jwks.json';

export function createForgeAuthenticator(appId, { fetchKeys = async () => {
  const response = await fetch(jwksUrl, { signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new Error('Forge signing keys unavailable');
  return (await response.json()).keys;
}, now = () => Date.now() } = {}) {
  if (!appId?.startsWith('ari:cloud:ecosystem::app/')) throw new Error('EVO_FORGE_APP_ID is required');
  let keys = [];
  let fetchedAt = -Infinity;
  let refreshing;
  async function findKey(kid) {
    const known = keys.find(entry => entry.kid === kid);
    const age = now() - fetchedAt;
    if (age >= 60 * 60 * 1000 || (!known && age >= 60 * 1000)) {
      refreshing ??= fetchKeys().then(values => {
        if (!Array.isArray(values)) throw new Error('Invalid Forge signing keys');
        keys = values;
        fetchedAt = now();
      }).finally(() => { refreshing = undefined; });
      await refreshing;
    }
    return keys.find(entry => entry.kid === kid && entry.kty === 'RSA');
  }

  return async function authenticate(header) {
    const denied = new RequestError(401, 'unauthenticated');
    if (!header?.startsWith('Bearer ') || header.length > 12_000) throw denied;
    const pieces = header.slice(7).split('.');
    if (pieces.length !== 3 || pieces.some(part => !/^[A-Za-z0-9_-]+$/.test(part))) throw denied;
    let metadata;
    let claims;
    try {
      metadata = JSON.parse(Buffer.from(pieces[0], 'base64url'));
      claims = JSON.parse(Buffer.from(pieces[1], 'base64url'));
    } catch {
      throw denied;
    }
    if (metadata?.alg !== 'RS256' || typeof metadata?.kid !== 'string') throw denied;
    const audience = Array.isArray(claims?.aud) ? claims.aud : [claims?.aud];
    const seconds = Math.floor(now() / 1000);
    if (claims?.iss !== issuer || !audience.includes(appId) || claims.app?.id !== appId ||
        !Number.isInteger(claims.exp) || claims.exp <= seconds ||
        (claims.nbf !== undefined && (!Number.isInteger(claims.nbf) || claims.nbf > seconds + 5)) ||
        typeof claims.app?.installationId !== 'string' ||
        !claims.app.installationId.startsWith('ari:cloud:ecosystem::installation/')) throw denied;
    let key;
    try {
      key = await findKey(metadata.kid);
    } catch {
      throw new RequestError(503, 'signing_keys_unavailable');
    }
    if (!key || !verify('RSA-SHA256', Buffer.from(pieces.slice(0, 2).join('.')),
      createPublicKey({ key, format: 'jwk' }), Buffer.from(pieces[2], 'base64url'))) throw denied;
    return claims.app.installationId;
  };
}
