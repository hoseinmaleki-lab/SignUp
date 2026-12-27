import type { Session } from '../../supabase/functions/_shared/contract.ts';
import { formatDate, formatMoment } from '../dates.ts';

interface ScarletFieldProps {
  session: Session;
  heading: string;
  /** The booked date, or the one being considered. */
  date: string | null;
}

/** The scarlet side: who is invited to what, and the date itself as the picture. */
export function ScarletField({ session, heading, date }: ScarletFieldProps) {
  const { title, welcome, location, contact, booking_deadline, timezone } = session.series;
  const details = [
    { label: 'Location', value: location },
    { label: 'Contact', value: contact },
    {
      label: 'Reserve by',
      value: booking_deadline && formatMoment(booking_deadline, timezone),
    },
  ].filter((detail) => detail.value);

  return (
    <header className="bg-scarlet text-on-scarlet">
      <div className="flex flex-col gap-6 px-6 py-8 sm:px-12 lg:sticky lg:top-0 lg:min-h-dvh lg:p-16">
        <h1 className={`text-head ${title ? 'lg:text-[3.25rem]' : 'lg:text-[4.5rem]'}`}>
          {heading}
        </h1>
        <div className="grid max-w-[46ch] gap-3">
          {session.invitee.name && <p className="font-medium">Hello, {session.invitee.name}.</p>}
          {welcome && <p className="whitespace-pre-line">{welcome}</p>}
        </div>
        {details.length > 0 && (
          <dl className="grid gap-x-6 gap-y-1 text-note sm:grid-cols-[max-content_minmax(0,1fr)]">
            {details.map(({ label, value }) => (
              <div key={label} className="contents">
                <dt className="font-medium">{label}</dt>
                <dd className="mb-2 min-w-0 break-words whitespace-pre-line sm:mb-0">
                  <DetailValue value={value!} />
                </dd>
              </div>
            ))}
          </dl>
        )}
        {date && (
          // Repeats what the list and the status already say, so it is only a picture.
          // Phones show it once booked, because appearing on a tap would move the list.
          <p
            aria-hidden="true"
            className={`mt-auto pt-4 lg:block lg:pt-12 ${session.booking ? '' : 'hidden'}`}
          >
            <PosterDate date={date} />
          </p>
        )}
      </div>
    </header>
  );
}

function DetailValue({ value }: { value: string }) {
  return /^[^\s@]+@[^\s@]+$/.test(value) ? <a href={`mailto:${value}`}>{value}</a> : value;
}

function PosterDate({ date }: { date: string }) {
  const [weekday, monthAndDay] = formatDate(date).split(', ');
  const [month, day] = monthAndDay.split(' ');
  return (
    <>
      <span className="block text-[6.5rem] leading-[0.8] font-bold tracking-[-0.05em] tabular-nums lg:text-numeral">
        {day}
      </span>
      <span className="mt-4 block text-title font-bold tracking-head lg:mt-6">
        {weekday}, {month}
      </span>
    </>
  );
}
