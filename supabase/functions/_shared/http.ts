// What the speaker and organizer endpoints have in common.

// Any origin may call: credentials travel in the request itself, never in a cookie, so
// another site gains nothing by calling on a visitor's behalf.
const HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
};

export type Args = Record<string, unknown>;

export function preflight(): Response {
  return new Response(null, { status: 204, headers: HEADERS });
}

/** Returns null when the body is too large or not a JSON object. */
export async function readBody(
  request: Request,
  maxBytes: number,
): Promise<Record<string, unknown> | null> {
  const text = await request.text();
  if (text.length > maxBytes) return null;
  try {
    const body: unknown = JSON.parse(text);
    return typeof body === 'object' && body !== null && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/**
 * The project's own API key. Supabase gives functions its keys as JSON objects, by name. These
 * keys are not JWTs, so they go in the `apikey` header and never in `Authorization`.
 */
export function apiKey(kind: 'SECRET' | 'PUBLISHABLE'): string {
  const keys = JSON.parse(Deno.env.get(`SUPABASE_${kind}_KEYS`) ?? '{}') as Record<string, string>;
  if (!keys.default) throw new Error(`SUPABASE_${kind}_KEYS has no default key`);
  return keys.default;
}

/** Calls a database function with the secret key, whose role may call only the API functions. */
export async function callDatabase(rpc: string, args: Args): Promise<Record<string, unknown>> {
  const response = await fetch(`${Deno.env.get('SUPABASE_URL')}/rest/v1/rpc/${rpc}`, {
    method: 'POST',
    headers: { apikey: apiKey('SECRET'), 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  });
  if (!response.ok) {
    // PostgREST error text can quote argument values, so only the codes are reported.
    const { code } = await response.json().catch(() => ({ code: 'unreadable' }));
    throw new Error(`database call returned ${response.status} (${code})`);
  }
  return await response.json();
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...HEADERS, 'Content-Type': 'application/json' },
  });
}
