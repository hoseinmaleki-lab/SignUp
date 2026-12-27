import { Button } from '@astryxdesign/core/Button';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { useEffect, useState } from 'react';
import type { ActivityEntry } from '../../supabase/functions/_shared/admin-contract.ts';
import { formatMoment } from '../dates.ts';
import { describeActivity } from './activityText.ts';
import { callAdmin } from './adminApi.ts';
import { Empty, SectionHead } from './parts.tsx';
import { downloadCsv, fileName, toCsv } from './spreadsheet.ts';
import { currentSeries, seriesLabel } from './summary.ts';
import { useAdmin } from './useAdmin.ts';

const PAGE = 100;

type Page = { entries: ActivityEntry[] };

export function Activity() {
  const { dashboard, query, ask, busy } = useAdmin();
  const { id: series_id, timezone, archived_at } = dashboard.series;
  const [entries, setEntries] = useState<ActivityEntry[] | null>(null);
  const [hasFailed, setHasFailed] = useState(false);
  const [hasMore, setHasMore] = useState(false);

  useEffect(() => {
    let current = true;
    callAdmin<Page>('activity', { series_id }).then(
      (page) => {
        if (!current) return;
        setEntries(page.entries);
        setHasMore(page.entries.length === PAGE);
      },
      () => current && setHasFailed(true),
    );
    return () => {
      current = false;
    };
  }, [series_id]);

  async function older() {
    const page = await query<Page>('activity', { series_id, before: entries!.at(-1)!.id });
    if (!page) return;
    setEntries([...entries!, ...page.entries]);
    setHasMore(page.entries.length === PAGE);
  }

  async function download() {
    const all: ActivityEntry[] = [];
    for (;;) {
      const page = await query<Page>('activity', {
        series_id,
        ...(all.length > 0 ? { before: all.at(-1)!.id } : {}),
      });
      if (!page) return;
      all.push(...page.entries);
      if (page.entries.length < PAGE) break;
    }
    const rows = all.map((entry) => ({
      time: formatMoment(entry.created_at, timezone),
      activity: describeActivity(entry),
    }));
    downloadCsv(
      fileName(seriesLabel(currentSeries(dashboard)), 'activity'),
      await toCsv(rows, ['time', 'activity']),
    );
  }

  async function wipe() {
    const yes = await ask({
      title: 'Delete the activity of this series?',
      description: 'It cannot be brought back. Download it first if you may need it.',
      actionLabel: 'Delete the activity',
    });
    if (!yes) return;
    const page = await query<Page>('delete_activity', { series_id }, 'The activity is deleted.');
    if (page) {
      setEntries(page.entries);
      setHasMore(false);
    }
  }

  return (
    <section>
      <SectionHead
        title="Activity"
        note="Who did what in this series, newest first. It is kept until you archive the series and delete it here."
      >
        <Button
          label="Download"
          isDisabled={busy || !entries?.length}
          onClick={() => void download()}
        />
        {archived_at && <Button label="Delete" isDisabled={busy} onClick={() => void wipe()} />}
      </SectionHead>
      {hasFailed ? (
        <Empty>The activity did not load. Reload the page to try again.</Empty>
      ) : entries === null ? (
        <div role="status" aria-label="Loading the activity" className="grid gap-3">
          {Array.from({ length: 6 }, (_, index) => (
            <Skeleton key={index} width="100%" height={40} index={index} />
          ))}
        </div>
      ) : entries.length === 0 ? (
        <Empty>Nothing has happened in this series yet.</Empty>
      ) : (
        <ol className="border-t-2 border-ink">
          {entries.map((entry) => (
            <li
              key={entry.id}
              className="grid gap-x-6 border-b border-line py-3 md:grid-cols-[18rem_minmax(0,1fr)]"
            >
              <time dateTime={entry.created_at} className="text-gray">
                {formatMoment(entry.created_at, timezone)}
              </time>
              <span className="break-words">{describeActivity(entry)}</span>
            </li>
          ))}
        </ol>
      )}
      {hasMore && (
        <div className="pt-6">
          <Button label="Show older" isLoading={busy} onClick={() => void older()} />
        </div>
      )}
    </section>
  );
}
