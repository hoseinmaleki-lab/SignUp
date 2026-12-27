import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { FileInput } from '@astryxdesign/core/FileInput';
import { useEffect, useRef, useState } from 'react';
import type { ImportPreview } from '../../supabase/functions/_shared/admin-contract.ts';
import type { ImportRow } from '../../supabase/functions/_shared/invitee-fields.ts';
import { downloadCsv, readInviteeFile, SpreadsheetError, TEMPLATE } from './spreadsheet.ts';
import { useAdmin } from './useAdmin.ts';

const people = (n: number) => (n === 1 ? '1 person' : `${n} people`);

/** Choose a file, see what each row would do, then import all of it or none. */
export function ImportPeople({ onClose }: { onClose: () => void }) {
  const { dashboard, act, query, busy } = useAdmin();
  const [file, setFile] = useState<File | null>(null);
  const [rows, setRows] = useState<ImportRow[]>([]);
  const [ignored, setIgnored] = useState<string[]>([]);
  const [preview, setPreview] = useState<ImportPreview['rows'] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);

  const seriesId = dashboard.series.id;
  const bad = preview?.filter(({ result }) => result === 'error').length ?? 0;
  const added = preview?.filter(({ result }) => result === 'new').length ?? 0;
  const updated = (preview?.length ?? 0) - bad - added;

  async function choose(next: File | null) {
    setFile(next);
    setPreview(null);
    setProblem(null);
    if (!next) return;
    try {
      const parsed = await readInviteeFile(next);
      setRows(parsed.rows);
      setIgnored(parsed.ignored);
      const result = await query<ImportPreview>('preview_import', {
        series_id: seriesId,
        rows: parsed.rows,
      });
      setPreview(result?.rows ?? null);
    } catch (error) {
      setProblem(
        error instanceof SpreadsheetError ? error.message : 'This file could not be read.',
      );
    }
  }

  async function commit() {
    const done = `Imported ${people(rows.length)}. Nobody has been sent anything.`;
    if (await act('import', { series_id: seriesId, rows }, done)) onClose();
  }

  return (
    <div className="grid gap-5 bg-mist p-6">
      <div>
        <h3 ref={heading} tabIndex={-1} className="font-bold tracking-normal">
          Import a list
        </h3>
        <p className="mt-1 max-w-[64ch] text-gray">
          A CSV or Excel file with a heading row. It needs the columns Name, Institution and Email,
          and can have Recommending faculty, Nomination rank and Invitation priority. People already
          on the list are matched by email and updated.
        </p>
      </div>
      <div className="max-w-lg">
        <FileInput
          label="File"
          accept=".csv,.xlsx"
          value={file}
          onChange={(next) => void choose(Array.isArray(next) ? (next[0] ?? null) : next)}
          isDisabled={busy}
          width="100%"
        />
      </div>
      {problem && <Banner status="error" role="alert" title={problem} />}
      {preview && (
        <>
          {bad > 0 ? (
            <Banner
              status="error"
              role="alert"
              title={`${bad === 1 ? '1 row has' : `${bad} rows have`} a problem, so nothing can be imported yet`}
              description="Fix the rows below in your file, then choose it again."
            />
          ) : (
            <p role="status" className="font-medium">
              {people(added)} to add, {people(updated)} to update.
            </p>
          )}
          {ignored.length > 0 && (
            <p className="text-gray">These columns are not used: {ignored.join(', ')}.</p>
          )}
          <div className="max-h-96 overflow-auto bg-paper" tabIndex={0} aria-label="Preview">
            <table className="w-full text-left text-note">
              <thead>
                <tr className="border-b border-ink">
                  {['Row', 'Name', 'Email', 'Result'].map((head) => (
                    <th
                      key={head}
                      scope="col"
                      className={`px-2 py-2 sm:px-3 font-medium ${head === 'Email' ? 'max-sm:hidden' : head === 'Name' ? 'max-sm:w-1/2' : ''}`}
                    >
                      {head}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {preview.map(({ line, name, email, result, changes, problems }) => (
                  <tr key={line} className="border-b border-line align-top">
                    <td className="px-2 py-2 sm:px-3 tabular-nums">{line}</td>
                    <td className="px-2 py-2 sm:px-3 [overflow-wrap:anywhere]">
                      {name}
                      <span className="block text-gray sm:hidden">{email}</span>
                    </td>
                    <td className="px-2 py-2 sm:px-3 [overflow-wrap:anywhere] max-sm:hidden">
                      {email}
                    </td>
                    <td
                      className={`px-2 py-2 sm:px-3 ${result === 'error' ? 'font-medium text-scarlet-deep' : ''}`}
                    >
                      {result === 'error'
                        ? `${problems.join('. ')}.`
                        : result === 'new'
                          ? 'New'
                          : changes.length > 0
                            ? `Update ${changes.join(', ').replaceAll('_', ' ')}`
                            : 'No change'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <div className="flex flex-wrap gap-x-6 gap-y-3">
        {preview && bad === 0 && (
          <Button
            variant="primary"
            label={`Import ${people(rows.length)}`}
            isLoading={busy}
            onClick={() => void commit()}
          />
        )}
        <Button
          variant="ghost"
          label="Download an empty template"
          onClick={() => downloadCsv('invitees-template.csv', TEMPLATE)}
        />
        <Button variant="ghost" label="Go back" isDisabled={busy} onClick={onClose} />
      </div>
    </div>
  );
}
