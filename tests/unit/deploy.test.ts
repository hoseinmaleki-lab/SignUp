// @vitest-environment node
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const REF = 'abcdefghijklmnopqrst';
const KEY = randomBytes(32).toString('base64');
const TOKEN = `sbp_${'a'.repeat(40)}`;
const project = { SUPABASE_PROJECT_ID: REF, SUPABASE_ACCESS_TOKEN: TOKEN };

type Reply = { status?: number; body?: unknown };

/** Stands in for the GitHub and Supabase APIs. */
let api: Server;
let apiUrl: string;
let replies: Record<string, Reply | ((sent: unknown) => Reply)>;
let requests: { call: string; sent: unknown }[];

beforeAll(async () => {
  api = createServer(async (request, response) => {
    let text = '';
    for await (const chunk of request) text += chunk;
    const sent: unknown = text ? JSON.parse(text) : undefined;
    const call = `${request.method} ${request.url!.replace(`/v1/projects/${REF}`, '')}`;
    requests.push({ call, sent });
    const reply = replies[call] ?? { status: 404 };
    const { status = 200, body } = typeof reply === 'function' ? reply(sent) : reply;
    response.writeHead(status).end(body === undefined ? '' : JSON.stringify(body));
  });
  await new Promise<void>((resolve) => api.listen(0, '127.0.0.1', resolve));
  apiUrl = `http://127.0.0.1:${(api.address() as AddressInfo).port}`;
});
beforeEach(() => {
  replies = {};
  requests = [];
});
afterAll(() => void api.close());

const changes = () => requests.filter(({ call }) => !call.startsWith('GET'));

/** Runs a deploy script the way the workflow does. */
async function run(script: string, settings: Record<string, string> = {}) {
  const folder = mkdtempSync(join(tmpdir(), 'deploy-'));
  const files = { GITHUB_OUTPUT: join(folder, 'output'), GITHUB_STEP_SUMMARY: join(folder, 'md') };
  for (const file of Object.values(files)) writeFileSync(file, '');
  const child = spawn(process.execPath, [`scripts/deploy/${script}.ts`], {
    env: {
      PATH: process.env.PATH,
      SUPABASE_MANAGEMENT_URL: apiUrl,
      GITHUB_API_URL: apiUrl,
      GITHUB_REPOSITORY: 'owner/SignUp',
      GITHUB_TOKEN: 'github-token',
      ...files,
      ...settings,
    },
  });
  let log = '';
  child.stdout.on('data', (chunk) => (log += chunk));
  child.stderr.on('data', (chunk) => (log += chunk));
  const code = await new Promise((resolve) => child.on('close', resolve));
  const [output, summary] = Object.values(files).map((file) => readFileSync(file, 'utf8'));
  for (const secret of [KEY, TOKEN]) expect(log + summary + output).not.toContain(secret);
  return { ok: code === 0, log, output, summary };
}

describe('the readiness check', () => {
  const PAGES = 'GET /repos/owner/SignUp/pages';
  const all = { ...project, INVITATION_TOKEN_KEY: KEY };

  it('skips the deployment and lists what is missing', async () => {
    const { ok, output, summary } = await run('check-readiness', { SUPABASE_PROJECT_ID: REF });
    expect(ok).toBe(true);
    expect(output).toBe('ready=false\n');
    expect(summary).toMatch(/SUPABASE_ACCESS_TOKEN is not set/);
    expect(summary).toMatch(/INVITATION_TOKEN_KEY is not set/);
    expect(summary).toMatch(/GitHub Pages is not on/);
    expect(summary).not.toMatch(/SUPABASE_PROJECT_ID/);
  });

  it('skips while Pages publishes from a branch, and runs once it uses Actions', async () => {
    replies[PAGES] = { body: { build_type: 'legacy' } };
    expect((await run('check-readiness', all)).output).toBe('ready=false\n');
    replies[PAGES] = { body: { build_type: 'workflow' } };
    expect((await run('check-readiness', all)).output).toBe('ready=true\n');
  });

  it.each([
    ['SUPABASE_PROJECT_ID', `https://supabase.com/dashboard/project/${REF}`],
    ['SUPABASE_ACCESS_TOKEN', `${TOKEN}\n`],
    ['INVITATION_TOKEN_KEY', `${KEY} `],
    ['INVITATION_TOKEN_KEY', randomBytes(16).toString('base64')],
  ])('fails when %s is present but malformed', async (name, value) => {
    replies[PAGES] = { body: { build_type: 'workflow' } };
    const { ok, output, log } = await run('check-readiness', { ...all, [name]: value });
    expect(ok).toBe(false);
    expect(output).toBe('');
    expect(log).toContain(`The repository secret ${name} must`);
  });
});

describe('the sign-in settings', () => {
  it('closes sign-up, turns every other provider off, and then has nothing left to do', async () => {
    let config: Record<string, unknown> = {
      site_url: 'http://localhost:3000',
      disable_signup: false,
      external_email_enabled: true,
      external_phone_enabled: true,
      external_google_enabled: null,
      external_some_future_provider_enabled: true,
      smtp_pass: 'private',
    };
    replies['GET /config/auth'] = () => ({ body: config });
    replies['PATCH /config/auth'] = (sent) => {
      config = { ...config, ...(sent as object) };
      return { body: config };
    };
    const first = await run('configure-auth', project);
    expect(first.ok).toBe(true);
    expect(first.log).not.toContain('private');
    expect(changes()[0].sent).toEqual({
      site_url: 'https://hoseinmaleki-lab.github.io/SignUp/',
      disable_signup: true,
      external_phone_enabled: false,
      external_some_future_provider_enabled: false,
    });
    await run('configure-auth', project);
    expect(changes()).toHaveLength(1);
  });

  it('fails when Supabase does not apply a setting', async () => {
    replies['GET /config/auth'] = { body: { disable_signup: false } };
    replies['PATCH /config/auth'] = { body: {} };
    const { ok, log } = await run('configure-auth', project);
    expect(ok).toBe(false);
    expect(log).toContain('disable_signup');
  });
});

describe('the link key', () => {
  const settings = { ...project, INVITATION_TOKEN_KEY: KEY };
  const stored = (key: string) => ({
    body: [{ name: 'INVITATION_TOKEN_KEY', value: createHash('sha256').update(key).digest('hex') }],
  });

  it('is stored when Supabase has none', async () => {
    replies['GET /secrets'] = { body: [] };
    replies['POST /secrets'] = { status: 201 };
    expect((await run('set-link-key', settings)).ok).toBe(true);
    expect(changes()[0].sent).toEqual([{ name: 'INVITATION_TOKEN_KEY', value: KEY }]);
  });

  it('is never replaced', async () => {
    replies['GET /secrets'] = stored(KEY);
    expect((await run('set-link-key', settings)).ok).toBe(true);
    replies['GET /secrets'] = stored('another key');
    expect((await run('set-link-key', settings)).ok).toBe(false);
    expect(changes()).toEqual([]);
  });
});

describe('the publishable key', () => {
  it('is the only key passed on', async () => {
    replies['GET /api-keys'] = {
      body: [
        { name: 'service_role', type: 'legacy', api_key: 'legacy-key' },
        { name: 'default', type: 'secret', api_key: 'sb_secret_x' },
        { name: 'default', type: 'publishable', api_key: 'sb_publishable_x' },
      ],
    };
    const { output } = await run('read-publishable-key', project);
    expect(output).toBe('publishable_key=sb_publishable_x\n');
  });
});

it('explains a refused access token without quoting the answer', async () => {
  replies['GET /api-keys'] = { status: 403, body: { message: 'private detail' } };
  const { ok, log } = await run('read-publishable-key', project);
  expect(ok).toBe(false);
  expect(log).toContain('lacks a permission');
  expect(log).not.toContain('private detail');
});
