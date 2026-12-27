import { Button } from '@astryxdesign/core/Button';
import { DateTimeInput, type DateTimeInputProps } from '@astryxdesign/core/DateTimeInput';
import { Selector } from '@astryxdesign/core/Selector';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import type { Organizer } from '../../supabase/functions/_shared/admin-contract.ts';
import { callAdmin } from './adminApi.ts';
import { Empty, SectionHead } from './parts.tsx';
import { useAdmin } from './useAdmin.ts';

export function Settings() {
  return (
    <div className="grid max-w-3xl gap-16">
      <SeriesForm />
      <Organizers />
      <SeriesActions />
    </div>
  );
}

const ZONES = [...new Set(['America/New_York', ...Intl.supportedValuesOf('timeZone')])];

function SeriesForm() {
  const { dashboard, act, busy } = useAdmin();
  const { series } = dashboard;
  const [text, setText] = useState({
    title: series.title ?? '',
    welcome: series.welcome ?? '',
    location: series.location ?? '',
    contact: series.contact ?? '',
  });
  const [deadline, setDeadline] = useState(
    (series.deadline_local ?? undefined) as DateTimeInputProps['value'],
  );
  const [timezone, setTimezone] = useState(series.timezone);
  const field = (key: keyof typeof text) => ({
    value: text[key],
    onChange: (value: string) => setText((before) => ({ ...before, [key]: value })),
    isOptional: true,
    width: '100%',
  });

  return (
    <section>
      <SectionHead
        title="Series"
        note="Everything here is optional. Speakers see what you fill in, and nothing in place of what you leave empty."
      />
      <form
        className="grid gap-6"
        onSubmit={(event) => {
          event.preventDefault();
          void act(
            'save_series',
            {
              series_id: series.id,
              ...text,
              deadline_local: deadline?.slice(0, 16) ?? '',
              timezone,
            },
            'The settings are saved.',
          );
        }}
      >
        <TextInput
          label="Title"
          description="Without one, speakers see “Choose your date”."
          {...field('title')}
        />
        <TextArea label="Welcome text" htmlMaxLength={2000} {...field('welcome')} />
        <TextArea label="Location" rows={2} htmlMaxLength={500} {...field('location')} />
        <TextInput
          label="Contact"
          description="An email or a name. It also signs the email draft."
          {...field('contact')}
        />
        <DateTimeInput
          label="Booking deadline"
          description="After it, speakers can look but not change anything. Without one, booking stays open."
          isOptional
          hasClear
          value={deadline}
          onChange={setDeadline}
          width="100%"
        />
        <div className="max-w-sm">
          <Selector
            label="Time zone"
            hasSearch
            options={ZONES}
            value={timezone}
            onChange={setTimezone}
            width="100%"
          />
        </div>
        <div>
          <Button type="submit" variant="primary" label="Save" isLoading={busy} />
        </div>
      </form>
    </section>
  );
}

function Organizers() {
  const { query, ask, busy } = useAdmin();
  const [organizers, setOrganizers] = useState<Organizer[]>([]);
  const [hasFailed, setHasFailed] = useState(false);
  const [email, setEmail] = useState('');

  useEffect(() => {
    let current = true;
    callAdmin<{ organizers: Organizer[] }>('organizers').then(
      (result) => current && setOrganizers(result.organizers),
      () => current && setHasFailed(true),
    );
    return () => {
      current = false;
    };
  }, []);

  async function change(action: 'add_organizer' | 'remove_organizer', args: object, done: string) {
    const result = await query<{ organizers: Organizer[] }>(action, args, done);
    if (result) {
      setOrganizers(result.organizers);
      setHasFailed(false);
      setEmail('');
    }
  }

  async function remove({ id, email: address }: Organizer) {
    const yes = await ask({
      title: `Remove ${address}?`,
      description: 'They lose access to every series at once. Their account itself is kept.',
      actionLabel: 'Remove the organizer',
    });
    if (yes) {
      await change(
        'remove_organizer',
        { organizer_id: id },
        `${address} is no longer an organizer.`,
      );
    }
  }

  return (
    <section>
      <SectionHead
        title="Organizers"
        note="Everyone here can see and change every series. A new organizer needs an account in Supabase first."
      />
      {hasFailed && <Empty>The list did not load. Reload the page to try again.</Empty>}
      <ul className={organizers.length > 0 ? 'border-t border-line' : undefined}>
        {organizers.map((organizer) => (
          <li
            key={organizer.id}
            className="flex min-h-14 flex-wrap items-center justify-between gap-x-6 border-b border-line py-1"
          >
            <span className="min-w-0 break-words">
              {organizer.email}
              {organizer.is_you && <span className="text-gray"> (you)</span>}
            </span>
            {!organizer.is_you && (
              <Button
                variant="ghost"
                label="Remove"
                aria-label={`Remove ${organizer.email}`}
                isDisabled={busy}
                onClick={() => void remove(organizer)}
              />
            )}
          </li>
        ))}
      </ul>
      <form
        className="mt-6 grid max-w-sm gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (email.trim()) {
            void change('add_organizer', { email }, `${email.trim()} is now an organizer.`);
          }
        }}
      >
        <TextInput
          type="email"
          label="Email of their account"
          autoComplete="off"
          value={email}
          onChange={setEmail}
          width="100%"
        />
        <div>
          <Button type="submit" label="Add organizer" isDisabled={busy || !email.trim()} />
        </div>
      </form>
    </section>
  );
}

function SeriesActions() {
  const { dashboard, act, ask, busy } = useAdmin();
  const [, setSearch] = useSearchParams();
  const { id, archived_at } = dashboard.series;

  async function archive() {
    const yes = await ask({
      title: 'Archive this series?',
      description:
        'Speakers can still open their links until those end, but can no longer change anything. You can reopen the series later.',
      actionLabel: 'Archive the series',
    });
    if (yes) {
      await act('archive_series', { series_id: id, archived: true }, 'The series is archived.');
    }
  }

  async function create() {
    const yes = await ask({
      title: 'Create another series?',
      description:
        'It starts empty, with its own dates and its own list of people. This series stays as it is.',
      actionLabel: 'Create the series',
    });
    if (!yes) return;
    const created = await act(
      'save_series',
      {},
      'This is the new series. Add its dates under Schedule.',
    );
    if (created) setSearch({ series: created.series.id });
  }

  return (
    <section>
      <SectionHead title="Other actions" />
      <div className="flex flex-wrap gap-3">
        <Button label="Create another series" isDisabled={busy} onClick={() => void create()} />
        {archived_at ? (
          <Button
            label="Reopen this series"
            isDisabled={busy}
            onClick={() =>
              void act('archive_series', { series_id: id, archived: false }, 'The series is open.')
            }
          />
        ) : (
          <Button label="Archive this series" isDisabled={busy} onClick={() => void archive()} />
        )}
      </div>
    </section>
  );
}
