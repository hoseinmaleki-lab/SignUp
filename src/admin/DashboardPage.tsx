import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Selector } from '@astryxdesign/core/Selector';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { useCallback, useEffect, useRef, useState } from 'react';
import { NavLink, useParams, useSearchParams } from 'react-router';
import type { AdminAction, Dashboard } from '../../supabase/functions/_shared/admin-contract.ts';
import { MessagePage } from '../MessagePage.tsx';
import { Activity } from './Activity.tsx';
import { AdminApiError, type AdminFailure, callAdmin } from './adminApi.ts';
import { Invitees } from './Invitees.tsx';
import { PROBLEM } from './messages.ts';
import { Overview } from './Overview.tsx';
import { Schedule } from './Schedule.tsx';
import { Settings } from './Settings.tsx';
import { currentSeries, seriesLabel } from './summary.ts';
import { AdminContext, type Question } from './useAdmin.ts';

const SECTIONS = {
  overview: { label: 'Overview', Section: Overview },
  schedule: { label: 'Schedule', Section: Schedule },
  invitees: { label: 'Invitees', Section: Invitees },
  activity: { label: 'Activity', Section: Activity },
  settings: { label: 'Settings', Section: Settings },
};

type SectionName = keyof typeof SECTIONS;

/** After these, what is on screen may be out of date, so it is fetched again. */
const STALE = new Set<AdminFailure>([
  'not_found',
  'slot_has_booking',
  'slot_blocked',
  'slot_taken',
  'already_booked',
  'booking_changed',
  'link_exists',
  'no_link',
]);

const codeOf = (error: unknown): AdminFailure =>
  error instanceof AdminApiError ? error.code : 'server_error';

interface DashboardPageProps {
  onSignOut: () => void;
  /** The session ended, or this account is not an organizer. */
  onLocked: (code: 'not_signed_in' | 'not_organizer') => void;
}

export function DashboardPage({ onSignOut, onLocked }: DashboardPageProps) {
  const { section = 'overview' } = useParams();
  const [search, setSearch] = useSearchParams();
  const seriesId = search.get('series');
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [failure, setFailure] = useState<AdminFailure | null>(null);
  const [notice, setNotice] = useState<{ text: string; isError: boolean } | null>(null);
  const [pending, setPending] = useState(0);
  const [question, setQuestion] = useState<(Question & { answer: (yes: boolean) => void }) | null>(
    null,
  );
  const locked = useRef(onLocked);
  useEffect(() => {
    locked.current = onLocked;
  });

  const fail = useCallback((error: unknown): AdminFailure => {
    const code = codeOf(error);
    if (code === 'not_signed_in' || code === 'not_organizer') locked.current(code);
    return code;
  }, []);

  const load = useCallback(
    () => callAdmin<Dashboard>('dashboard', seriesId ? { series_id: seriesId } : {}),
    [seriesId],
  );

  // Speakers book while this page is open, so it also refreshes when the organizer returns.
  useEffect(() => {
    let current = true;
    const refresh = (isFirst: boolean) =>
      load().then(
        (next) => {
          if (!current) return;
          setDashboard(next);
          setFailure(null);
        },
        (error) => {
          if (!current) return;
          const code = fail(error);
          if (isFirst) setFailure(code);
        },
      );
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refresh(false);
    };
    void refresh(true);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      current = false;
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [load, fail]);

  async function query<T>(action: AdminAction, args: object = {}, done?: string) {
    setPending((n) => n + 1);
    setNotice(null);
    try {
      const result = await callAdmin<T>(action, args);
      if (done) setNotice({ text: done, isError: false });
      return result;
    } catch (error) {
      const code = fail(error);
      setNotice({ text: PROBLEM[code], isError: true });
      // If this fails too, the message about the first problem is still the useful one.
      if (STALE.has(code)) await load().then(setDashboard, () => undefined);
      return null;
    } finally {
      setPending((n) => n - 1);
    }
  }

  async function act(action: AdminAction, args: object, done: string) {
    const next = await query<Dashboard>(action, args, done);
    if (next) setDashboard(next);
    return next;
  }

  function ask(next: Question): Promise<boolean> {
    return new Promise((resolve) => {
      setQuestion({
        ...next,
        answer: (yes) => {
          setQuestion(null);
          resolve(yes);
        },
      });
    });
  }

  if (failure) {
    return (
      <MessagePage
        title="The dashboard did not load"
        action={
          <Button
            size="lg"
            label={failure === 'not_found' ? 'Open the newest series' : 'Try again'}
            onClick={() => {
              if (failure === 'not_found') setSearch({});
              else {
                setFailure(null);
                load().then(setDashboard, (error) => setFailure(fail(error)));
              }
            }}
          />
        }
      >
        {failure === 'not_found'
          ? 'There is no series at this address.'
          : 'Check your connection, then try again.'}
      </MessagePage>
    );
  }
  if (!dashboard) return <LoadingDashboard />;

  const label = seriesLabel(currentSeries(dashboard));
  const name = Object.hasOwn(SECTIONS, section) ? (section as SectionName) : 'overview';
  const { label: sectionLabel, Section } = SECTIONS[name];
  const queryString = seriesId ? `?series=${seriesId}` : '';

  return (
    <AdminContext value={{ dashboard, busy: pending > 0, act, query, ask }}>
      <title>{`${sectionLabel}, ${label}`}</title>
      <header className="bg-scarlet text-on-scarlet">
        <div className="mx-auto grid max-w-6xl gap-5 px-6 pt-6 sm:px-12">
          <div className="flex items-start justify-between gap-x-6 gap-y-4 max-sm:has-[[data-series]]:flex-wrap">
            <div className="min-w-0">
              <h1 className="text-title">{label.replace(/([A-Z][a-z]{2}) (\d)/g, '$1\u00a0$2')}</h1>
              {dashboard.series.archived_at && (
                <p className="mt-1 text-note">Archived. Speakers can look but not change dates.</p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-3">
              {dashboard.all_series.length > 1 && (
                <div data-series className="w-64 max-w-full min-w-0 text-ink">
                  <Selector
                    label="Series"
                    isLabelHidden
                    options={dashboard.all_series.map((series) => ({
                      value: series.id,
                      label: `${seriesLabel(series)}${series.archived ? ' (archived)' : ''}`,
                    }))}
                    value={dashboard.series.id}
                    onChange={(id) => {
                      setNotice(null);
                      setSearch({ series: id });
                    }}
                    width="100%"
                  />
                </div>
              )}
              <Button label="Sign out" onClick={onSignOut} />
            </div>
          </div>
          <nav aria-label="Dashboard" className="-mx-6 overflow-x-auto px-6 sm:mx-0 sm:px-0">
            <ul className="flex justify-between gap-3 text-note sm:justify-start sm:gap-6 sm:text-body">
              {Object.entries(SECTIONS).map(([key, { label: text }]) => (
                <li key={key}>
                  <NavLink
                    to={`/admin/${key}${queryString}`}
                    aria-current={key === name ? 'page' : undefined}
                    onClick={() => setNotice(null)}
                    className={`flex min-h-12 items-center border-b-4 font-medium no-underline ${
                      key === name ? 'border-on-scarlet' : 'border-transparent hover:underline'
                    }`}
                  >
                    {text}
                  </NavLink>
                </li>
              ))}
            </ul>
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-6 pt-8 pb-24 sm:px-12">
        <div role="status" className="sticky top-0 z-10 bg-paper empty:hidden">
          {notice && (
            <Banner
              status={notice.isError ? 'error' : 'success'}
              title={notice.text}
              isDismissable
              onDismiss={() => setNotice(null)}
              className="mb-8"
            />
          )}
        </div>
        <Section key={dashboard.series.id} />
      </main>
      <AlertDialog
        isOpen={question !== null}
        onOpenChange={(isOpen) => {
          if (!isOpen) question?.answer(false);
        }}
        title={question?.title ?? ''}
        description={question?.description ?? ''}
        cancelLabel="Go back"
        actionLabel={question?.actionLabel ?? ''}
        actionVariant="primary"
        onAction={() => question?.answer(true)}
      />
    </AdminContext>
  );
}

function LoadingDashboard() {
  return (
    <div role="status" aria-label="Loading the dashboard">
      <title>Organizer dashboard</title>
      <div className="h-36 bg-scarlet" />
      <div className="mx-auto grid max-w-6xl gap-4 px-6 pt-8 sm:px-12">
        {Array.from({ length: 6 }, (_, index) => (
          <Skeleton key={index} width="100%" height={56} index={index} />
        ))}
      </div>
    </div>
  );
}
