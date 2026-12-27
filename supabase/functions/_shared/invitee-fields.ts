// The invitee columns and their rules, shared by the import, the edit form and the server.

export const INVITEE_COLUMNS = [
  'name',
  'institution',
  'email',
  'recommending_faculty',
  'nomination_rank',
  'invitation_priority',
] as const;

export type InviteeColumn = (typeof INVITEE_COLUMNS)[number];

export const REQUIRED_COLUMNS = ['name', 'institution', 'email'] as const;

/** Text as typed or read from a file. A column the file does not have is left out. */
export type InviteeFields = Partial<Record<InviteeColumn, string>>;

export interface ImportRow {
  /** Its line in the file, so a message can point to it. */
  line: number;
  fields: InviteeFields;
}

export const MAX_IMPORT_ROWS = 500;

const MAX_LENGTH = {
  name: 200,
  institution: 200,
  email: 254,
  recommending_faculty: 200,
  nomination_rank: 9,
  invitation_priority: 9,
};

const LABEL = {
  name: 'Name',
  institution: 'Institution',
  email: 'Email',
  recommending_faculty: 'Recommending faculty',
  nomination_rank: 'Nomination rank',
  invitation_priority: 'Invitation priority',
};

const EMAIL = /^[^\s@,;<>]+@[^\s@,;<>]+$/;
const WHOLE_NUMBER = /^-?\d+$/;

/** What is wrong with one person's details, by column. Empty when they are fine. */
export function checkFields(fields: InviteeFields): Partial<Record<InviteeColumn, string>> {
  const problems: Partial<Record<InviteeColumn, string>> = {};
  for (const column of INVITEE_COLUMNS) {
    const value = fields[column]?.trim() ?? '';
    const isRequired = (REQUIRED_COLUMNS as readonly string[]).includes(column);
    if (value === '') {
      if (isRequired) problems[column] = `${LABEL[column]} is missing`;
    } else if (value.length > MAX_LENGTH[column]) {
      problems[column] = `${LABEL[column]} is too long`;
    } else if (column === 'email' && !EMAIL.test(value)) {
      problems[column] = 'Email is not a valid address';
    } else if (column.startsWith('nomination') || column.startsWith('invitation')) {
      if (!WHOLE_NUMBER.test(value)) problems[column] = `${LABEL[column]} is not a whole number`;
    }
  }
  return problems;
}

/** The problems of each row in order, including an email that another row also uses. */
export function checkRows(rows: ImportRow[]): string[][] {
  const linesByEmail = new Map<string, number[]>();
  for (const { line, fields } of rows) {
    const email = fields.email?.trim().toLowerCase();
    if (email) linesByEmail.set(email, [...(linesByEmail.get(email) ?? []), line]);
  }
  return rows.map(({ line, fields }) => {
    const problems = Object.values(checkFields(fields));
    const others = linesByEmail
      .get(fields.email?.trim().toLowerCase() ?? '')
      ?.filter((other) => other !== line);
    if (others?.length) problems.push(`Same email as row ${others.join(', ')}`);
    return problems;
  });
}

/** Reads the fields out of a request body, or returns null when it holds anything else. */
export function parseFields(value: unknown): InviteeFields | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const known = Object.entries(value).every(
    ([key, text]) =>
      (INVITEE_COLUMNS as readonly string[]).includes(key) && typeof text === 'string',
  );
  return known ? (value as InviteeFields) : null;
}

export function parseRows(value: unknown): ImportRow[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_IMPORT_ROWS) return null;
  const rows: ImportRow[] = [];
  for (const item of value as { line?: unknown; fields?: unknown }[]) {
    const fields = parseFields(item?.fields);
    if (fields === null || !Number.isInteger(item.line)) return null;
    rows.push({ line: item.line as number, fields });
  }
  return new Set(rows.map(({ line }) => line)).size === rows.length ? rows : null;
}

/** The form the database takes: trimmed, with blank as null. */
export function toRecord(fields: InviteeFields): Record<string, string | null> {
  return Object.fromEntries(
    Object.entries(fields).map(([column, text]) => [column, text.trim() || null]),
  );
}
