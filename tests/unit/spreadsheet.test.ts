import { describe, expect, it } from 'vitest';
import {
  fileName,
  readInviteeFile,
  SpreadsheetError,
  TEMPLATE,
  toCsv,
} from '../../src/admin/spreadsheet.ts';
import { checkRows, parseRows, toRecord } from '../../supabase/functions/_shared/invitee-fields.ts';
import { workbook } from '../workbook.ts';

const HEAD = 'name,institution,email';
const csv = (text: string | Uint8Array<ArrayBuffer>, name = 'people.csv') => new File([text], name);
const read = (text: string) => readInviteeFile(csv(text));

describe('reading an invitee file', () => {
  it('reads headings in any order and case, and keeps the line numbers of the file', async () => {
    const { rows, ignored } = await read(
      '\uFEFFEmail, NAME ,Institution,Nomination Rank,Notes\r\n\r\navery@example.edu,"Example, Avery",Northfield University,2,x\r\n',
    );
    expect(rows).toEqual([
      {
        line: 3,
        fields: {
          email: 'avery@example.edu',
          name: 'Example, Avery',
          institution: 'Northfield University',
          nomination_rank: '2',
        },
      },
    ]);
    expect(ignored).toEqual(['Notes']);
  });

  it('reads an Excel workbook, including number cells and accents', async () => {
    const file = csv(
      workbook([
        ['Name', 'Institution', 'Email', 'Invitation priority'],
        ['Zoë Example', 'Université Test', 'zoe@example.edu', 3],
      ]),
      'People.XLSX',
    );
    expect((await readInviteeFile(file)).rows).toEqual([
      {
        line: 2,
        fields: {
          name: 'Zoë Example',
          institution: 'Université Test',
          email: 'zoe@example.edu',
          invitation_priority: '3',
        },
      },
    ]);
  });

  it.each([
    ['an empty file', '', 'This file is empty.'],
    ['headings only', TEMPLATE, 'This file has headings but no people.'],
    ['a missing heading', 'name,email\nA,a@example.edu', 'which are missing: institution.'],
    ['a repeated heading', `${HEAD},Email\nA,B,a@example.edu,b`, 'email appears twice'],
    ['a comma without quotes', `${HEAD}\nExample, Avery,B,a@example.edu`, 'Row 2 has more cells'],
    ['an open quotation mark', `${HEAD}\n"A,B,a@example.edu`, 'quotation mark out of place'],
    ['too many people', `${HEAD}\n${'A,B,a@example.edu\n'.repeat(501)}`, 'more than 500 people'],
  ])('explains %s', async (_, text, message) => {
    await expect(read(text)).rejects.toThrow(message);
    await expect(read(text)).rejects.toBeInstanceOf(SpreadsheetError);
  });

  it('explains files it cannot read', async () => {
    const latin1 = new Uint8Array([...new TextEncoder().encode(`${HEAD}\nZo`), 0xeb]);
    await expect(readInviteeFile(csv(latin1))).rejects.toThrow('not UTF-8');
    await expect(readInviteeFile(csv('not a zip', 'a.xlsx'))).rejects.toThrow('could not be read');
    await expect(readInviteeFile(csv(HEAD, 'a.xls'))).rejects.toThrow('.csv or .xlsx');
    await expect(readInviteeFile(csv('x'.repeat(2_000_001)))).rejects.toThrow('larger than 2 MB');
  });
});

describe('checking invitee rows', () => {
  const good = { name: 'A', institution: 'B', email: 'a@example.edu' };

  it('names every problem and both rows that share an email', () => {
    const rows = [
      { line: 2, fields: good },
      { line: 3, fields: { ...good, email: 'A@EXAMPLE.EDU', nomination_rank: '1.5' } },
      { line: 4, fields: { name: ' ', institution: 'x'.repeat(201), email: 'nobody' } },
      { line: 5, fields: { ...good, email: 'b@example.edu', invitation_priority: '-2' } },
    ];
    expect(checkRows(rows)).toEqual([
      ['Same email as row 3'],
      ['Nomination rank is not a whole number', 'Same email as row 2'],
      ['Name is missing', 'Institution is too long', 'Email is not a valid address'],
      [],
    ]);
  });

  it('refuses request bodies with anything unexpected in them', () => {
    expect(parseRows([{ line: 2, fields: good }])).toHaveLength(1);
    for (const bad of [
      null,
      [],
      [null],
      [{ line: 2 }],
      [{ line: '2', fields: good }],
      [{ line: 2, fields: { ...good, status: 'confirmed' } }],
      [{ line: 2, fields: { ...good, name: 1 } }],
      [
        { line: 2, fields: good },
        { line: 2, fields: good },
      ],
    ]) {
      expect(parseRows(bad)).toBeNull();
    }
  });

  it('sends a blank cell as null and leaves out a column the file lacks', () => {
    expect(toRecord({ ...good, recommending_faculty: ' ' })).toEqual({
      ...good,
      recommending_faculty: null,
    });
  });
});

describe('writing files', () => {
  it('defuses cells that Excel would run', async () => {
    const text = await toCsv([{ name: '=HYPERLINK("x")', email: '+1' }], ['name', 'email']);
    expect(text).toBe('name,email\r\n"\'=HYPERLINK(""x"")","\'+1"');
  });

  it('names files after the series', () => {
    expect(fileName('Feb 19 – Apr 16, 2027', 'schedule')).toMatch(
      /^feb-19-apr-16-2027-schedule-\d{4}-\d{2}-\d{2}\.csv$/,
    );
    expect(fileName('研讨会', 'activity')).toMatch(/^signup-activity-/);
  });
});
