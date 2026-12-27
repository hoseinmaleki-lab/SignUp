import { Button } from '@astryxdesign/core/Button';
import { Selector } from '@astryxdesign/core/Selector';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import type { AdminRequest } from '../../supabase/functions/_shared/admin-contract.ts';
import { formatDate } from '../dates.ts';
import { Empty, SectionHead } from './parts.tsx';
import { countsOf, openSlots } from './summary.ts';
import { useAdmin } from './useAdmin.ts';

export function Overview() {
  const { dashboard, act, busy } = useAdmin();
  const [search] = useSearchParams();
  const counts = countsOf(dashboard);
  const open = openSlots(dashboard);
  const reserved = dashboard.slots.filter(({ booking }) => booking?.status === 'reserved');
  const holdMatters = counts.onHold > 0 && counts.open > 0;
  const to = (section: string) => ({ pathname: `/admin/${section}`, search: search.toString() });

  const figures = [
    ['Dates in the series', counts.dates],
    ['Open dates', counts.open],
    ['Reserved, not confirmed', counts.reserved],
    ['Confirmed visits', counts.confirmed],
    ['Invited, no date yet', counts.outstanding],
    ['On hold', counts.onHold],
    ['Requests to answer', counts.requests],
  ] as const;

  return (
    <div className="grid gap-12 lg:grid-cols-[minmax(0,7fr)_minmax(0,4fr)] lg:gap-16">
      <section>
        <SectionHead title="Waiting for you" />
        {dashboard.requests.length + reserved.length === 0 && !holdMatters ? (
          <Empty>
            {dashboard.invitees.length === 0 ? (
              <>
                Nobody is on the list yet. Start by adding people under{' '}
                <Link to={to('invitees')}>Invitees</Link>.
              </>
            ) : (
              'Nothing right now. New reservations and requests will show up here.'
            )}
          </Empty>
        ) : (
          <ul className="border-t border-line">
            {dashboard.requests.map((request) => (
              <RequestRow key={request.id} request={request} />
            ))}
            {reserved.map(({ id, date, booking }) => (
              <li
                key={id}
                className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-b border-line py-4"
              >
                <p>
                  <strong>{booking!.name ?? 'Someone since removed'}</strong> reserved{' '}
                  {formatDate(date)}.
                </p>
                <Button
                  label="Confirm"
                  aria-label={`Confirm ${booking!.name ?? 'the visit'} for ${formatDate(date)}`}
                  isDisabled={busy}
                  onClick={() =>
                    void act(
                      'confirm',
                      { booking_id: booking!.id },
                      `The visit on ${formatDate(date)} is confirmed.`,
                    )
                  }
                />
              </li>
            ))}
            {holdMatters && (
              <li className="border-b border-line py-5">
                {counts.onHold === 1 ? 'One person is' : `${counts.onHold} people are`} on hold
                while {counts.open === 1 ? 'a date is' : `${counts.open} dates are`} open. See{' '}
                <Link to={to('invitees')}>Invitees</Link>.
              </li>
            )}
          </ul>
        )}
      </section>

      <div className="grid content-start gap-12">
        <section>
          <SectionHead title="So far" />
          <dl className="border-t border-line">
            {figures.map(([label, value]) => (
              <div key={label} className="flex justify-between gap-4 border-b border-line py-2.5">
                <dt>{label}</dt>
                <dd className="font-bold tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
        </section>
        <section>
          <h2 className="pb-3 text-title">Open dates</h2>
          {open.length === 0 ? (
            <p className="text-gray">None.</p>
          ) : (
            <ul className="grid gap-1.5">
              {open.map(({ id, date }) => (
                <li key={id}>{formatDate(date)}</li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

/** One request from a confirmed speaker. The date stays theirs until this is answered. */
function RequestRow({ request }: { request: AdminRequest }) {
  const { dashboard, act, busy } = useAdmin();
  const open = openSlots(dashboard);
  const preferred = open.some(({ id }) => id === request.preferred_slot_id)
    ? request.preferred_slot_id!
    : undefined;
  const [picked, setPicked] = useState<string>();
  const slotId = picked ?? preferred;
  const target = open.find(({ id }) => id === slotId);
  const isChange = request.type === 'change';
  const name = request.name ?? 'Someone since removed';

  const resolve = (approve: boolean, done: string) =>
    void act(
      'resolve_request',
      { request_id: request.id, approve, ...(approve && isChange ? { slot_id: slotId } : {}) },
      done,
    );

  return (
    <li className="grid gap-4 border-b border-line py-5">
      <div>
        <p>
          <strong>{name}</strong>{' '}
          {isChange ? 'asks to move from' : 'asks to cancel their confirmed visit on'}{' '}
          {formatDate(request.date)}
          {request.preferred_date && ` to ${formatDate(request.preferred_date)}`}.
        </p>
        {request.message && (
          <p className="mt-2 max-w-[64ch] whitespace-pre-line text-gray">“{request.message}”</p>
        )}
        {request.preferred_date && !preferred && (
          <p className="mt-2 text-gray">That date is no longer open. Choose another.</p>
        )}
      </div>
      <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
        {isChange && (
          <div className="w-64 max-w-full">
            <Selector
              label="New date"
              placeholder="Choose an open date"
              options={open.map(({ id, date }) => ({ value: id, label: formatDate(date) }))}
              value={slotId}
              onChange={setPicked}
              isDisabled={busy}
              width="100%"
            />
          </div>
        )}
        <Button
          label={
            isChange ? `Move to ${target ? formatDate(target.date) : 'this date'}` : 'Cancel visit'
          }
          isDisabled={busy || (isChange && !target)}
          onClick={() =>
            resolve(
              true,
              isChange
                ? `${name} now has ${formatDate(target!.date)}. Confirm it when you are ready.`
                : `The visit is cancelled and ${formatDate(request.date)} is open again.`,
            )
          }
        />
        <Button
          variant="ghost"
          label={`Keep ${formatDate(request.date)}`}
          isDisabled={busy}
          onClick={() => resolve(false, `${name} keeps ${formatDate(request.date)}.`)}
        />
      </div>
    </li>
  );
}
