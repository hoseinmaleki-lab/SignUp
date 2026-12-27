// The hosted Supabase project, reached through Supabase's Management API. Nothing here prints
// a response body: they can hold keys and personal details.
import { appendFileSync } from 'node:fs';

/** Where the website is published. Supabase Auth needs it as the site URL. */
export const SITE_URL = 'https://hoseinmaleki-lab.github.io/SignUp/';

export interface HostedProject {
  ref: string;
  accessToken: string;
  /** Supabase's Management API. Only the tests use another address. */
  managementUrl: string;
}

/** An expected problem, whose message says what to do about it. */
export class DeployError extends Error {}

export function env(name: string): string {
  const value = process.env[name];
  if (!value) throw new DeployError(`${name} is not set.`);
  return value;
}

export function hostedProject(): HostedProject {
  return {
    ref: env('SUPABASE_PROJECT_ID'),
    accessToken: env('SUPABASE_ACCESS_TOKEN'),
    managementUrl: process.env.SUPABASE_MANAGEMENT_URL ?? 'https://api.supabase.com',
  };
}

export async function manage<T>(
  project: HostedProject,
  method: 'GET' | 'POST' | 'PATCH',
  path: string,
  body?: unknown,
): Promise<T> {
  const response = await fetch(`${project.managementUrl}/v1/projects/${project.ref}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${project.accessToken}`,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) {
    const hint =
      response.status === 401
        ? ' The access token is wrong or has expired: put a new one in SUPABASE_ACCESS_TOKEN.'
        : response.status === 403
          ? ' The access token lacks a permission: compare it with the list in README.md.'
          : '';
    throw new DeployError(`Supabase answered ${response.status} to ${method} ${path}.${hint}`);
  }
  const text = await response.text();
  return (text === '' ? undefined : JSON.parse(text)) as T;
}

export type Sql = <Row>(query: string) => Promise<Row[]>;

export function hostedSql(project: HostedProject, access: 'read' | 'write'): Sql {
  return (query) =>
    manage(project, 'POST', '/database/query', { query, read_only: access === 'read' });
}

export function setOutput(name: string, value: string): void {
  appendFileSync(env('GITHUB_OUTPUT'), `${name}=${value}\n`);
}

/** Runs a deploy step. A failure stops the deployment, so the website is not published. */
export async function runStep(step: () => Promise<void>): Promise<void> {
  try {
    await step();
  } catch (error) {
    // The text of any other error could quote a response, so only its kind is printed.
    const known = error instanceof DeployError || error instanceof TypeError;
    console.log(`::error::${known ? describe(error) : `Unexpected ${(error as Error).name}.`}`);
    process.exitCode = 1;
  }
}

function describe(error: Error): string {
  const cause = error.cause instanceof Error ? ` (${error.cause.message})` : '';
  return `${error.message}${cause}`.replaceAll('\n', '%0A');
}
