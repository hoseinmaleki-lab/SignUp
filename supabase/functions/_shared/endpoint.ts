import { ERROR_STATUS, type ErrorCode, isErrorCode, isToken } from './contract.ts';

const MAX_BODY_BYTES = 10_000;

// Any origin may call: the credential is the token in the body, never a cookie, so
// another site gains nothing by calling on a visitor's behalf.
const HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
};

type Args = Record<string, unknown>;

interface Endpoint {
  /** The database function that does the work and returns a session or an error. */
  rpc: string;
  /** Body fields accepted besides `token`. Any other field makes the request invalid. */
  fields: readonly string[];
  /** Its arguments apart from the token hash, or null when the body is invalid. */
  args: (body: Record<string, unknown>, request: Request) => Args | null | Promise<Args>;
}

/** Serves one speaker endpoint. Nothing here logs the body, because it holds the token. */
export function serveSpeakerEndpoint({ rpc, fields, args }: Endpoint): void {
  Deno.serve(async (request) => {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: HEADERS });
    if (request.method !== 'POST') return failure('invalid_request');

    try {
      const body = await readBody(request);
      if (body === null) return failure('invalid_request');
      if (!isToken(body.token)) return failure('invalid_invitation');

      if (Object.keys(body).some((key) => key !== 'token' && !fields.includes(key))) {
        return failure('invalid_request');
      }

      const rest = await args(body, request);
      if (rest === null) return failure('invalid_request');

      const result = await callDatabase(rpc, {
        p_token_hash: `\\x${await sha256Hex(body.token)}`,
        ...rest,
      });
      if ('error' in result) {
        return failure(isErrorCode(result.error) ? result.error : 'server_error');
      }
      return json(200, result);
    } catch (error) {
      console.error(`${rpc} failed:`, error instanceof Error ? error.message : 'unknown error');
      return failure('server_error');
    }
  });
}

/**
 * Identifies a caller for rate limiting without storing their address. Cloudflare sets
 * `cf-connecting-ip` in front of hosted functions and overwrites whatever a client sends.
 */
export function clientHash(request: Request): Promise<string> {
  const address =
    request.headers.get('cf-connecting-ip') ??
    request.headers.get('x-real-ip') ??
    request.headers.get('x-forwarded-for')?.split(',')[0].trim() ??
    'unknown';
  return sha256Hex(address);
}

async function readBody(request: Request): Promise<Record<string, unknown> | null> {
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) return null;
  try {
    const body: unknown = JSON.parse(text);
    return typeof body === 'object' && body !== null && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

async function callDatabase(rpc: string, args: Args): Promise<Record<string, unknown>> {
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const response = await fetch(`${Deno.env.get('SUPABASE_URL')}/rest/v1/rpc/${rpc}`, {
    method: 'POST',
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(args),
  });
  if (!response.ok) {
    // PostgREST error text can quote argument values, so only the codes are reported.
    const { code } = await response.json().catch(() => ({ code: 'unreadable' }));
    throw new Error(`database call returned ${response.status} (${code})`);
  }
  return await response.json();
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function failure(code: ErrorCode): Response {
  return json(ERROR_STATUS[code], { error: code });
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...HEADERS, 'Content-Type': 'application/json' },
  });
}
