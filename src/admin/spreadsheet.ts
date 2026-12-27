import type { ExportRow } from '../../supabase/functions/_shared/admin-contract.ts';
import {
  type ImportRow,
  INVITEE_COLUMNS,
  type InviteeColumn,
  type InviteeFields,
  MAX_IMPORT_ROWS,
  REQUIRED_COLUMNS,
} from '../../supabase/functions/_shared/invitee-fields.ts';

const MAX_FILE_BYTES = 2_000_000;

const EXPORT_COLUMNS = [
  'date',
  'slot_status',
  'booking_status',
  ...INVITEE_COLUMNS,
  'invitation_status',
  'reserved_at',
  'confirmed_at',
] as const;

/** A problem with the file as a whole. The message is written for the organizer. */
export class SpreadsheetError extends Error {}

export interface ParsedFile {
  rows: ImportRow[];
  /** Headings that are not part of the import, so the organizer can spot a typo. */
  ignored: string[];
}

/** Reads a CSV file or the first sheet of an Excel workbook. Nothing is uploaded. */
export async function readInviteeFile(file: File): Promise<ParsedFile> {
  if (file.size > MAX_FILE_BYTES) throw new SpreadsheetError('This file is larger than 2 MB.');
  if (/\.xlsx$/i.test(file.name)) return toRows(await readWorkbook(file));
  if (/\.csv$/i.test(file.name)) return toRows(await readCsv(file));
  throw new SpreadsheetError('Choose a .csv or .xlsx file.');
}

async function readWorkbook(file: File): Promise<string[][]> {
  const { readSheet } = await import('read-excel-file/browser');
  try {
    const cells = await readSheet(file);
    return cells.map((row) => row.map((cell) => (cell === null ? '' : String(cell))));
  } catch {
    throw new SpreadsheetError(
      'This workbook could not be read. Save it again as .xlsx or .csv, without a password.',
    );
  }
}

async function readCsv(file: File): Promise<string[][]> {
  const { default: Papa } = await import('papaparse');
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
  } catch {
    throw new SpreadsheetError(
      'This file is not UTF-8, so accented letters would be lost. In Excel, save it as "CSV UTF-8" or as .xlsx.',
    );
  }
  const { data, errors } = Papa.parse<string[]>(text);
  const quotes = errors.find(({ type }) => type === 'Quotes');
  if (quotes) {
    throw new SpreadsheetError(`Row ${(quotes.row ?? 0) + 1} has a quotation mark out of place.`);
  }
  return data;
}

function toRows(cells: string[][]): ParsedFile {
  const isBlank = (row: string[]) => row.every((cell) => cell.trim() === '');
  const headerAt = cells.findIndex((row) => !isBlank(row));
  if (headerAt === -1) throw new SpreadsheetError('This file is empty.');

  const headings = cells[headerAt].map((heading) => heading.trim());
  const columns = headings.map((heading) => {
    const name = heading.toLowerCase().replace(/[\s_]+/g, '_');
    return INVITEE_COLUMNS.find((column) => column === name);
  });
  const missing = REQUIRED_COLUMNS.filter((column) => !columns.includes(column));
  if (missing.length > 0) {
    throw new SpreadsheetError(
      `The first row needs these headings, which are missing: ${missing.join(', ')}.`,
    );
  }
  const repeated = columns.find((column, index) => column && columns.indexOf(column) !== index);
  if (repeated) throw new SpreadsheetError(`The heading ${repeated} appears twice.`);

  const rows: ImportRow[] = [];
  cells.forEach((row, index) => {
    if (index <= headerAt || isBlank(row)) return;
    const line = index + 1;
    // An unquoted comma pushes every later cell into the wrong column.
    if (row.slice(headings.length).some((cell) => cell.trim() !== '')) {
      throw new SpreadsheetError(
        `Row ${line} has more cells than there are headings. A comma inside a cell needs quotation marks around the cell.`,
      );
    }
    const fields: InviteeFields = {};
    columns.forEach((column, at) => {
      if (column) fields[column] = (row[at] ?? '').trim();
    });
    rows.push({ line, fields });
  });
  if (rows.length === 0) throw new SpreadsheetError('This file has headings but no people.');
  if (rows.length > MAX_IMPORT_ROWS) {
    throw new SpreadsheetError(`This file has more than ${MAX_IMPORT_ROWS} people.`);
  }
  return { rows, ignored: headings.filter((heading, at) => heading && !columns[at]) };
}

export const TEMPLATE = `${INVITEE_COLUMNS.join(',')}\r\n`;

export const toExportCsv = (rows: ExportRow[]) => toCsv(rows, EXPORT_COLUMNS);

/** Cells that Excel would run as a formula are defused, since names come from outside. */
export async function toCsv(
  rows: Record<string, unknown>[],
  columns: readonly (InviteeColumn | string)[],
): Promise<string> {
  const { default: Papa } = await import('papaparse');
  return Papa.unparse(rows, { columns: [...columns], escapeFormulae: true });
}

/** The mark at the start makes Excel read accented letters correctly. */
export function downloadCsv(name: string, csv: string): void {
  const url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

/** Such as `finance-seminar-schedule-2027-01-04.csv`. */
export function fileName(label: string, kind: string): string {
  const slug = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);
  return `${slug || 'signup'}-${kind}-${new Date().toISOString().slice(0, 10)}.csv`;
}
