// Forge Invocation Token check. Nothing from Atlassian is trusted until this passes.
import { jwtVerify, type JWTVerifyGetKey } from 'jose';

export const FORGE_JWKS = 'https://forge.cdn.prod.atlassian-dev.net/.well-known/jwks.json';

export interface Caller {
  installationId: string; cloudId: string | null; siteUrl: string | null;
  accountId: string | null; jiraApiBase: string | null; environment: string; moduleKey: string;
}

export async function readFit(authorization: string | null, appId: string, keys: JWTVerifyGetKey): Promise<Caller | null> {
  const token = /^Bearer (\S+)$/.exec(authorization ?? '')?.[1];
  if (!token) return null;
  if (!/^ari:cloud:ecosystem::app\/[0-9a-f-]{36}$/.test(appId)) throw new Error('APP_ID is not set correctly.');
  let claims: any;
  try {
    claims = (await jwtVerify(token, keys, {
      audience: appId, issuer: 'forge/invocation-token', algorithms: ['RS256'], requiredClaims: ['exp', 'iat'],
    })).payload;
  } catch (error) {
    console.warn('Forge token refused', (error as { code?: string }).code ?? 'unknown');
    return null;
  }
  const installationId = claims.app?.installationId ?? claims.app?.installation?.id;
  if (claims.app?.id !== appId || typeof installationId !== 'string' || !installationId) return null;
  const jira = (claims.app.installation?.contexts ?? []).find((c: any) => c?.name === 'jira');
  const base = jira?.tenantApiBaseUrl ?? claims.app.tenantApiBaseUrl ?? jira?.apiBaseUrl ?? claims.app.apiBaseUrl;
  return {
    installationId,
    cloudId: claims.context?.cloudId ?? jira?.cloudId ?? null,
    siteUrl: claims.context?.siteUrl ?? null,
    accountId: typeof claims.principal === 'string' ? claims.principal : null,
    jiraApiBase: typeof base === 'string' ? base : null,
    environment: claims.app.environment?.type ?? 'unknown',
    moduleKey: claims.app.module?.key ?? 'unknown',
  };
}
