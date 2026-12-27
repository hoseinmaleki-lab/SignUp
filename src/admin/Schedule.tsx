import { Button } from '@astryxdesign/core/Button';
import { DateInput, type DateInputProps } from '@astryxdesign/core/DateInput';
import { MoreMenu } from '@astryxdesign/core/MoreMenu';
import { RadioList, RadioListItem } from '@astryxdesign/core/RadioList';
import { Selector } from '@astryxdesign/core/Selector';
import { useState } from 'react';
import type { AdminSlot, ExportRow } from '../../supabase/functions/_shared/admin-contract.ts';
import { formatDate } from '../dates.ts';
import { Empty, InlineForm, SectionHead } from './parts.tsx';
import { downloadCsv, fileName, toExportCsv } from './spreadsheet.ts';
import { currentSeries, seriesLabel } from './summary.ts';
import { useAdmin } from './useAdmin.ts';

type IsoDate = DateInputProps['value'];

export function Schedule() {
  const { dashboard, query, busy } = useAdmin();
  const [isAdding, setIsAdding] = useState(false);
  const { slots, series } = dashboard;

  async function exportRecords() {
    const result = await query<{ rows: ExportRow[] }>(
      'export',
      { series_id: series.id },
      'The file is in your downloads. It holds private details, so store it with care.',
    );
    if (result) {
      const name = fileName(seriesLabel(currentSeries(dashboard)), 'schedule');
      downloadCsv(name, await toExportCsv(result.rows));
    }
  }

  return (
    <section>
      <SectionHead title="Schedule">
        {!isAdding && <Button label="Add a date" onClick={() => setIsAdding(true)} />}
        <Button label="Export" isDisabled={busy} onClick={() => void exportRecords()} />
      </SectionHead>
      {isAdding && <AddDate onClose={() => setIsAdding(false)} />}
      {slots.length === 0 ? (
        <Empty>No dates yet. Add the first one to open the series.</Empty>
      ) : (
        <ul className="border-t-2 border-ink">
          {slots.map((slot) => (
            <SlotRow key={slot.id} slot={slot} />
          ))}
        </ul>
      )}
    </section>
  );
}

function AddDate({ onClose }: { onClose: () => void }) {
  const { dashboard, act } = useAdmin();
  const [date, setDate] = useState<IsoDate>();
  return (
    <div className="pb-6">
      <InlineForm
        title="Add a date"
        note="Links that would end before it are extended to cover it."
        actionLabel={date ? `Add ${formatDate(date)}` : 'Add the date'}
        isReady={!!date}
        onCancel={onClose}
        onSubmit={() =>
          void act(
            'add_slot',
            { series_id: dashboard.series.id, date },
            `${formatDate(date!)} is on the schedule.`,
          ).then((done) => done && setDate(undefined))
        }
      >
        <div className="max-w-xs">
          <DateInput label="Date" value={date} onChange={setDate} width="100%" />
        </div>
      </InlineForm>
    </div>
  );
}

type Panel = 'reserve' | 'reassign' | 'move';

function SlotRow({ slot }: { slot: AdminSlot }) {
  const { act, ask, busy } = useAdmin();
  const [panel, setPanel] = useState<Panel | null>(null);
  const { booking } = slot;
  const day = formatDate(slot.date);
  const [weekday, monthAndDay] = day.split(', ');
  const [month, number] = monthAndDay.split(' ');
  const name = booking?.name ?? 'Someone since removed';
  const blocked = slot.status === 'blocked';

  const status = booking
    ? booking.status === 'confirmed'
      ? 'Confirmed'
      : 'Reserved'
    : blocked
      ? 'Blocked'
      : 'Open';

  async function cancel() {
    const yes = await ask({
      title: `Cancel ${name}'s visit?`,
      description: `${day} opens for other speakers. ${name} can choose a date again with the same link. The app does not tell them, so write to them yourself.`,
      actionLabel: 'Cancel the visit',
    });
    if (yes) await act('cancel', { booking_id: booking!.id }, `${day} is open again.`);
  }

  async function remove() {
    const yes = await ask({
      title: `Remove ${day}?`,
      description: 'It disappears from the schedule and from every speaker page.',
      actionLabel: 'Remove the date',
    });
    if (yes) await act('remove_slot', { slot_id: slot.id }, `${day} is removed.`);
  }

  const items = [
    ...(booking
      ? [
          { label: 'Give to someone else', onClick: () => setPanel('reassign') },
          { label: 'Cancel the visit', onClick: () => void cancel() },
        ]
      : []),
    { label: 'Change the date', onClick: () => setPanel('move') },
    {
      label: blocked ? 'Reopen' : 'Block',
      onClick: () =>
        void act(
          'block_slot',
          { slot_id: slot.id, blocked: !blocked },
          blocked ? `${day} is open again.` : `${day} is blocked. Speakers see it as unavailable.`,
        ),
    },
    ...(booking ? [] : [{ label: 'Remove', onClick: () => void remove() }]),
  ];

  return (
    <li className="border-b border-line">
      <div className="grid grid-cols-[4rem_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-3 py-4 md:grid-cols-[4rem_8rem_minmax(0,1fr)_auto] md:gap-x-6">
        <h3 className="contents">
          <span
            className={`text-head tabular-nums ${booking?.status === 'confirmed' ? 'text-scarlet' : ''}`}
            aria-hidden="true"
          >
            {number}
          </span>
          <span className="text-body tracking-normal">
            <span aria-hidden="true">
              {month}
              <span className="block font-normal text-gray">{weekday}</span>
            </span>
            <span className="sr-only">{day}</span>
          </span>
        </h3>
        <div className="col-span-2 col-start-2 row-start-2 min-w-0 md:col-span-1 md:col-start-3 md:row-start-1">
          <p className={booking ? '' : 'text-gray'}>
            {status}
            {booking && blocked && ', and blocked for others'}
          </p>
          {booking && (
            <p>
              <strong>{name}</strong>
              {booking.institution && <span className="text-gray">, {booking.institution}</span>}
            </p>
          )}
        </div>
        <div className="col-start-3 row-start-1 flex items-center gap-3 md:col-start-4">
          {booking?.status === 'reserved' && (
            <Button
              label="Confirm"
              aria-label={`Confirm ${name} for ${day}`}
              isDisabled={busy}
              onClick={() =>
                void act('confirm', { booking_id: booking.id }, `The visit on ${day} is confirmed.`)
              }
            />
          )}
          {!booking && !blocked && (
            <Button
              label="Reserve"
              aria-label={`Reserve ${day} for someone`}
              isDisabled={busy}
              onClick={() => setPanel('reserve')}
            />
          )}
          <MoreMenu label={`More for ${day}`} items={items} isDisabled={busy} />
        </div>
      </div>
      {panel && (
        <div className="pb-6">
          {panel === 'move' ? (
            <MoveDate slot={slot} onClose={() => setPanel(null)} />
          ) : (
            <GiveDate slot={slot} onClose={() => setPanel(null)} />
          )}
        </div>
      )}
    </li>
  );
}

function MoveDate({ slot, onClose }: { slot: AdminSlot; onClose: () => void }) {
  const { act } = useAdmin();
  const [date, setDate] = useState<IsoDate>(slot.date as IsoDate);
  const day = formatDate(slot.date);
  return (
    <InlineForm
      title={`Change ${day}`}
      note={
        slot.booking
          ? `${slot.booking.name ?? 'The speaker'} moves with it. The app does not tell them, so write to them yourself.`
          : undefined
      }
      actionLabel="Save the date"
      isReady={!!date && date !== slot.date}
      onCancel={onClose}
      onSubmit={() =>
        void act(
          'move_slot',
          { slot_id: slot.id, date },
          `${day} is now ${formatDate(date!)}.`,
        ).then((done) => done && onClose())
      }
    >
      <div className="max-w-xs">
        <DateInput label="New date" value={date} onChange={setDate} width="100%" />
      </div>
    </InlineForm>
  );
}

/** Reserves an open date for someone, or hands a booked one to somebody else. */
function GiveDate({ slot, onClose }: { slot: AdminSlot; onClose: () => void }) {
  const { dashboard, act } = useAdmin();
  const [inviteeId, setInviteeId] = useState<string>();
  const [previous, setPrevious] = useState('invited');
  const { booking } = slot;
  const day = formatDate(slot.date);
  const free = dashboard.invitees.filter(({ date }) => date === null);
  const chosen = free.find(({ id }) => id === inviteeId);
  const current = booking?.name ?? 'The current speaker';

  if (free.length === 0) {
    return (
      <InlineForm
        title={booking ? `Give ${day} to someone else` : `Reserve ${day}`}
        actionLabel="Close"
        onSubmit={onClose}
        onCancel={onClose}
      >
        <p>Everyone on the list already has a date.</p>
      </InlineForm>
    );
  }
  return (
    <InlineForm
      title={booking ? `Give ${day} to someone else` : `Reserve ${day}`}
      note="They do not need a link for this. The date counts as theirs until you cancel it."
      actionLabel={chosen ? `Reserve for ${chosen.name}` : 'Reserve'}
      isReady={!!chosen}
      onCancel={onClose}
      onSubmit={() =>
        void act(
          booking ? 'reassign' : 'reserve',
          booking
            ? { booking_id: booking.id, invitee_id: inviteeId, previous_becomes: previous }
            : { slot_id: slot.id, invitee_id: inviteeId },
          `${day} is reserved for ${chosen!.name}.`,
        ).then((done) => done && onClose())
      }
    >
      <div className="max-w-sm">
        <Selector
          label="Speaker"
          placeholder="Choose someone without a date"
          options={free.map(({ id, name, institution }) => ({
            value: id,
            label: `${name}, ${institution}`,
          }))}
          value={inviteeId}
          onChange={setInviteeId}
          width="100%"
        />
      </div>
      {booking && (
        <RadioList
          label={`What happens to ${current}`}
          value={previous}
          onChange={setPrevious}
          width="100%"
        >
          <RadioListItem value="invited" label="Still invited, and can choose another date" />
          <RadioListItem value="declined" label="Marked as declined" />
        </RadioList>
      )}
    </InlineForm>
  );
}
