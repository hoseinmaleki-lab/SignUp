import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { useEffect, useRef, useState } from 'react';
import type { RequestType, Session } from '../../supabase/functions/_shared/contract.ts';
import * as api from '../api.ts';
import { formatDate } from '../dates.ts';
import { MessagePage } from '../MessagePage.tsx';
import { DateChoice, DateOverview } from './DateList.tsx';
import { type Notice, noticeFor } from './notices.ts';
import { ReplyForm } from './ReplyForm.tsx';
import { ScarletField } from './ScarletField.tsx';
import { useSpeaker } from './useSpeaker.ts';

const UNTITLED_HEADING = 'Choose your date';

export function SpeakerPage({ token }: { token: string }) {
  const { state, busy, act, reload } = useSpeaker(token);

  if (state.phase === 'loading') return <LoadingPage />;
  if (state.phase === 'failed') {
    return state.code === 'invalid_invitation' ? (
      <MessagePage title="This link does not work">
        It may have expired or been replaced, or part of it is missing. Check that you copied all of
        it, or ask the person who invited you for a new one.
      </MessagePage>
    ) : (
      <MessagePage
        title="The dates did not load"
        action={<Button size="lg" label="Try again" onClick={reload} />}
      >
        {state.code === 'rate_limited'
          ? 'This page was opened many times in a short while. Wait a minute, then try again.'
          : 'Check your connection, then try again. Nothing has changed with your reservation.'}
      </MessagePage>
    );
  }
  return <Booking token={token} session={state.session} busy={busy} act={act} />;
}

interface BookingProps {
  token: string;
  session: Session;
  busy: boolean;
  act: ReturnType<typeof useSpeaker>['act'];
}

function Booking({ token, session, busy, act }: BookingProps) {
  const { booking, dates, read_only: readOnly, pending_request: pending } = session;
  const [picked, setPicked] = useState<string | null>(null);
  const [form, setForm] = useState<RequestType | null>(null);
  const [failure, setFailure] = useState<{ code: api.FailureCode; date: string | null } | null>(
    null,
  );
  const [needsDate, setNeedsDate] = useState(false);
  const [announced, setAnnounced] = useState(0);
  const status = useRef<HTMLDivElement>(null);

  // After a reply from the server, take the speaker to what it said.
  useEffect(() => {
    if (announced > 0) status.current?.focus();
  }, [announced]);

  const heading = session.series.title ?? UNTITLED_HEADING;
  const confirmed = booking?.status === 'confirmed';
  const canChoose = !readOnly && !confirmed;
  const pickedDate = dates.find((date) => date.id === picked)?.date ?? null;
  const notice: Notice | null = failure && noticeFor(failure.code, failure.date, session);

  async function submit(write: () => Promise<Session>, date: string | null = null) {
    setFailure(null);
    const code = await act(write);
    setFailure(code && { code, date });
    // A connection problem says nothing about the choice, so keep it for the next try.
    if (code !== 'network_error' && code !== 'server_error' && code !== 'rate_limited') {
      setPicked(null);
      setForm(null);
    }
    setAnnounced((n) => n + 1);
  }

  function pick(slotId: string) {
    setPicked(slotId === booking?.slot_id ? null : slotId);
    setNeedsDate(false);
  }

  function reserve() {
    if (!picked) {
      setNeedsDate(true);
      return;
    }
    const write = booking ? api.changeBooking : api.book;
    void submit(() => write(token, picked), pickedDate);
  }

  function openForm(type: RequestType) {
    setFailure(null);
    setPicked(null);
    setNeedsDate(false);
    setForm(type);
  }

  function closeForm() {
    setPicked(null);
    setForm(null);
  }

  return (
    <div className="lg:grid lg:min-h-dvh lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <title>{heading}</title>
      <ScarletField
        session={session}
        heading={heading}
        date={pickedDate ?? booking?.date ?? null}
      />
      <main className="grid w-full max-w-3xl content-start gap-8 px-6 py-8 sm:px-12 lg:p-16">
        <div ref={status} tabIndex={-1} className="grid gap-6 empty:hidden">
          {notice && (
            <Banner
              status="error"
              role="alert"
              title={notice.title}
              description={notice.description}
            />
          )}
          <Standing session={session} />
        </div>

        {form && confirmed ? (
          <ReplyForm
            key={form}
            title={form === 'change' ? 'Ask for another date' : 'Ask to cancel your visit'}
            explanation="Your date stays yours until the organizer answers."
            actionLabel="Send the request"
            isBusy={busy}
            onSubmit={(message) =>
              void submit(() => api.requestChange(token, form, message, picked), pickedDate)
            }
            onCancel={closeForm}
          >
            {form === 'change' && (
              <DateChoice
                dates={dates}
                ownSlotId={booking.slot_id}
                value={picked ?? booking.slot_id}
                onChange={pick}
                isDisabled={busy}
              />
            )}
          </ReplyForm>
        ) : form ? (
          <ReplyForm
            title="Decline the invitation"
            explanation={
              booking
                ? `${formatDate(booking.date)} will open for other speakers. You can still use this link to choose a date again while booking is open.`
                : 'You can still use this link to choose a date while booking is open.'
            }
            actionLabel="Decline"
            isBusy={busy}
            onSubmit={(comment) => void submit(() => api.decline(token, comment))}
            onCancel={closeForm}
          />
        ) : canChoose ? (
          <form
            className="grid gap-6"
            onSubmit={(event) => {
              event.preventDefault();
              reserve();
            }}
          >
            <DateChoice
              dates={dates}
              ownSlotId={booking?.slot_id}
              value={picked ?? booking?.slot_id ?? ''}
              onChange={pick}
              isDisabled={busy}
              error={needsDate ? 'Choose one of the available dates first.' : undefined}
            />
            {(!booking || pickedDate) && (
              // On a phone the button follows the choice, so nobody has to look for it.
              <div
                className={
                  pickedDate
                    ? 'sticky bottom-0 -mx-6 bg-paper px-6 py-4 sm:static sm:mx-0 sm:p-0'
                    : ''
                }
              >
                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  isLoading={busy}
                  label={
                    pickedDate
                      ? `${booking ? 'Switch to' : 'Reserve'} ${formatDate(pickedDate)}`
                      : 'Reserve a date'
                  }
                />
              </div>
            )}
            {booking && pickedDate ? (
              <div>
                <Button
                  variant="ghost"
                  size="lg"
                  isDisabled={busy}
                  label={`Keep ${formatDate(booking.date)}`}
                  onClick={() => setPicked(null)}
                />
              </div>
            ) : (
              session.invitation_status !== 'declined' && (
                <div>
                  <Button
                    variant="ghost"
                    size="lg"
                    isDisabled={busy}
                    label={booking ? 'I can no longer come' : 'None of these dates work'}
                    onClick={() => openForm('decline')}
                  />
                </div>
              )
            )}
          </form>
        ) : (
          <>
            {!readOnly && !pending && (
              <div className="flex flex-wrap gap-x-6 gap-y-3">
                <Button size="lg" label="Ask for another date" onClick={() => openForm('change')} />
                <Button
                  variant="ghost"
                  size="lg"
                  label="Ask to cancel"
                  onClick={() => openForm('decline')}
                />
              </div>
            )}
            <DateOverview dates={dates} ownSlotId={booking?.slot_id} />
          </>
        )}
      </main>
    </div>
  );
}

/** Where the speaker stands now. Nothing at all for a new invitation that is open. */
function Standing({ session }: { session: Session }) {
  const { booking, pending_request: pending, read_only: readOnly } = session;

  if (booking) {
    const confirmed = booking.status === 'confirmed';
    return (
      <section>
        <h2 className="text-title">{confirmed ? 'Visit confirmed' : 'Reservation received'}</h2>
        <p className="mt-2 font-medium">{formatDate(booking.date, true)}</p>
        {!confirmed && <p className="mt-1 text-gray">Pending organizer confirmation</p>}
        {pending && (
          <p className="mt-4 max-w-[56ch] text-gray">
            {pending.type === 'decline'
              ? 'You asked to cancel this visit.'
              : pending.preferred_date
                ? `You asked to move to ${formatDate(pending.preferred_date)}.`
                : 'You asked for another date.'}{' '}
            This date stays yours until the organizer answers.
          </p>
        )}
        {readOnly && (
          <p className="mt-4 max-w-[56ch] text-gray">
            Booking is closed, so this page can no longer change your date.
          </p>
        )}
      </section>
    );
  }
  if (readOnly) {
    return (
      <section>
        <h2 className="text-title">Booking is closed</h2>
        <p className="mt-2 max-w-[56ch] text-gray">
          You can still see the dates here, but they can no longer be reserved.
        </p>
      </section>
    );
  }
  if (session.invitation_status === 'declined') {
    return (
      <section>
        <h2 className="text-title">You declined the invitation</h2>
        <p className="mt-2 max-w-[56ch] text-gray">
          If your plans change, you can still choose a date below.
        </p>
      </section>
    );
  }
  return null;
}

function LoadingPage() {
  return (
    <div
      role="status"
      aria-label="Loading the dates"
      className="lg:grid lg:min-h-dvh lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]"
    >
      <title>Reserve a date</title>
      <div className="min-h-48 bg-scarlet" />
      <div className="grid w-full max-w-3xl content-start gap-4 px-6 py-8 sm:px-12 lg:p-16">
        {Array.from({ length: 7 }, (_, index) => (
          <Skeleton key={index} width="100%" height={40} index={index} />
        ))}
      </div>
    </div>
  );
}
