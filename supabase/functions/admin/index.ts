import {
  ADMIN_ACTIONS,
  ADMIN_ERROR_STATUS,
  type AdminAction,
  type AdminErrorCode,
  type ImportPreview,
  isAdminAction,
  isAdminErrorCode,
} from '../_shared/admin-contract.ts';
import {
  apiKey,
  type Args,
  callDatabase,
  json,
  preflight,
  readBody,
  sha256Hex,
} from '../_shared/http.ts';
import {
  checkFields,
  checkRows,
  type ImportRow,
  parseFields,
  parseRows,
  toRecord,
} from '../_shared/invitee-fields.ts';
import { importLinkKey, newToken, openToken, sealToken } from '../_shared/link-cipher.ts';

const MAX_BODY_BYTES = 1_000_000;

const READS = new Set<AdminAction>(['dashboard', 'activity', 'organizers', 'preview_import']);

class Refusal extends Error {
  readonly code: AdminErrorCode;

  constructor(code: AdminErrorCode) {
    super(code);
    this.code = code;
  }
}

// Nothing here logs a body or a result: they hold personal details and links.
Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return preflight();
  try {
    if (request.method !== 'POST') throw new Refusal('invalid_request');
    const userId = await signedInUser(request);

    const body = await readBody(request, MAX_BODY_BYTES);
    if (body === null || !isAdminAction(body.action)) throw new Refusal('invalid_request');
    const { action, ...args } = body as { action: AdminAction } & Args;
    const accepted: readonly string[] = ADMIN_ACTIONS[action];
    if (Object.keys(args).some((key) => !accepted.includes(key))) {
      throw new Refusal('invalid_request');
    }

    return json(200, await run(userId, action, args));
  } catch (error) {
    if (error instanceof Refusal) {
      return json(ADMIN_ERROR_STATUS[error.code], { error: error.code });
    }
    console.error('admin failed:', error instanceof Error ? error.message : 'unknown error');
    return json(500, { error: 'server_error' });
  }
});

/** Asks Supabase Auth, so a forged, expired or signed-out session is refused. */
async function signedInUser(request: Request): Promise<string> {
  const authorization = request.headers.get('authorization') ?? '';
  if (!/^bearer \S+$/i.test(authorization)) throw new Refusal('not_signed_in');
  const response = await fetch(`${Deno.env.get('SUPABASE_URL')}/auth/v1/user`, {
    headers: { apikey: apiKey('PUBLISHABLE'), Authorization: authorization },
  });
  if (response.status >= 500) throw new Error(`auth returned ${response.status}`);
  const user = await response.json().catch(() => null);
  if (!response.ok || typeof user?.id !== 'string') throw new Refusal('not_signed_in');
  return user.id;
}

async function run(userId: string, action: AdminAction, args: Args): Promise<unknown> {
  switch (action) {
    case 'issue_link': {
      const key = await importLinkKey(Deno.env.get('INVITATION_TOKEN_KEY'));
      const token = newToken();
      const token_hash = await sha256Hex(token);
      const token_cipher = await sealToken(token, token_hash, key);
      return await database(userId, action, { ...args, token_hash, token_cipher });
    }
    case 'reveal_link': {
      const key = await importLinkKey(Deno.env.get('INVITATION_TOKEN_KEY'));
      const stored = await database(userId, action, args);
      const token = await openToken(String(stored.token_cipher), String(stored.token_hash), key);
      if (token === null) throw new Refusal('link_not_stored');
      return { token };
    }
    case 'save_invitee': {
      const fields = parseFields(args.fields);
      if (fields === null || Object.keys(checkFields(fields)).length > 0) {
        throw new Refusal('invalid_request');
      }
      return await database(userId, action, { ...args, fields: toRecord(fields) });
    }
    case 'preview_import': {
      const rows = parseRows(args.rows);
      if (rows === null) throw new Refusal('invalid_request');
      return await previewImport(userId, args, rows);
    }
    case 'import': {
      const rows = parseRows(args.rows);
      if (rows === null) throw new Refusal('invalid_request');
      if (checkRows(rows).some((problems) => problems.length > 0)) {
        throw new Refusal('import_has_errors');
      }
      return await database(userId, action, {
        ...args,
        rows: rows.map(({ fields }) => toRecord(fields)),
      });
    }
    default:
      return await database(userId, action, args);
  }
}

/** Only the rows without problems are looked up. The others are reported as they are. */
async function previewImport(userId: string, args: Args, rows: ImportRow[]) {
  const problems = checkRows(rows);
  const good = rows.filter((_, index) => problems[index].length === 0);
  const found = await database(userId, 'preview_import', {
    ...args,
    rows: good.map(({ fields }) => toRecord(fields)),
  });
  const results = (found as Pick<ImportPreview, 'rows'>).rows[Symbol.iterator]();
  const preview: ImportPreview = {
    rows: rows.map(({ line, fields }, index) => {
      const person = { line, name: fields.name?.trim() ?? '', email: fields.email?.trim() ?? '' };
      if (problems[index].length > 0) {
        return { ...person, result: 'error', changes: [], problems: problems[index] };
      }
      const { result, changes } = results.next().value!;
      return { ...person, result, changes, problems: [] };
    }),
  };
  return preview;
}

async function database(userId: string, action: AdminAction, args: Args) {
  const result = await callDatabase(READS.has(action) ? 'admin_read' : 'admin_write', {
    p_user_id: userId,
    p_action: action,
    p_args: args,
  });
  if ('error' in result) {
    throw isAdminErrorCode(result.error)
      ? new Refusal(result.error)
      : new Error('unexpected database answer');
  }
  return result;
}
