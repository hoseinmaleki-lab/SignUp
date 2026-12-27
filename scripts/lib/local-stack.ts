import { execFileSync } from 'node:child_process';

export interface LocalStack {
  apiUrl: string;
  anonKey: string;
  serviceRoleKey: string;
}

let stack: LocalStack | undefined;

/** The address and keys of the running local Supabase. */
export function localStack(): LocalStack {
  if (!stack) {
    const output = execFileSync('npx', ['supabase', 'status', '-o', 'json'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const status = JSON.parse(output.slice(output.indexOf('{'))) as Record<string, string>;
    stack = {
      apiUrl: status.API_URL,
      anonKey: status.ANON_KEY,
      serviceRoleKey: status.SERVICE_ROLE_KEY,
    };
  }
  return stack;
}

/** Creates a confirmed account, as a person would in the Supabase dashboard. */
export async function createLocalUser(email: string, password: string): Promise<string> {
  const { apiUrl, serviceRoleKey } = localStack();
  const response = await fetch(`${apiUrl}/auth/v1/admin/users`, {
    method: 'POST',
    headers: {
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ email, password, email_confirm: true }),
  });
  const user = (await response.json()) as { id?: string; msg?: string };
  if (!response.ok || !user.id) throw new Error(user.msg ?? 'The account was not created.');
  return user.id;
}
