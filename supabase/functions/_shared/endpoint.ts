import { ERROR_STATUS, type ErrorCode, isErrorCode, isToken } from './contract.ts';
import { type Args, callDatabase, json, preflight, readBody, sha256Hex } from './http.ts';

const MAX_BODY_BYTES = 10_000;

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
    if (request.method === 'OPTIONS') return preflight();
    if (request.method !== 'POST') return failure('invalid_request');

    try {
      const body = await readBody(request, MAX_BODY_BYTES);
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

function failure(code: ErrorCode): Response {
  return json(ERROR_STATUS[code], { error: code });
}
