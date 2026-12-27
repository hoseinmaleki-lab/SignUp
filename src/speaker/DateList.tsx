import { RadioList, RadioListItem } from '@astryxdesign/core/RadioList';
import type { SeriesDate } from '../../supabase/functions/_shared/contract.ts';
import { datesHeading, formatDate } from '../dates.ts';

const STATUS_LABEL = {
  available: 'Available',
  reserved: 'Reserved',
  unavailable: 'Unavailable',
};

interface DateListProps {
  dates: SeriesDate[];
  ownSlotId?: string;
}

function Status({ date, ownSlotId }: { date: SeriesDate; ownSlotId?: string }) {
  const open = date.status === 'available' || date.id === ownSlotId;
  return (
    <span className={open ? 'text-note font-medium text-ink' : 'text-note text-gray'}>
      {date.id === ownSlotId ? 'Your date' : STATUS_LABEL[date.status]}
    </span>
  );
}

interface DateChoiceProps extends DateListProps {
  value: string;
  onChange: (slotId: string) => void;
  isDisabled: boolean;
  error?: string;
}

/** The dates as one choice. Dates other speakers hold are shown but cannot be picked. */
export function DateChoice({
  dates,
  ownSlotId,
  value,
  onChange,
  isDisabled,
  error,
}: DateChoiceProps) {
  return (
    <RadioList
      label={datesHeading(dates)}
      value={value}
      onChange={onChange}
      isDisabled={isDisabled}
      status={error ? { type: 'error', message: error } : undefined}
      width="100%"
    >
      {dates.map((date) => (
        <RadioListItem
          key={date.id}
          value={date.id}
          label={formatDate(date.date)}
          endContent={<Status date={date} ownSlotId={ownSlotId} />}
          isDisabled={date.status !== 'available' && date.id !== ownSlotId}
        />
      ))}
    </RadioList>
  );
}

/** The same dates when there is nothing to choose. */
export function DateOverview({ dates, ownSlotId }: DateListProps) {
  return (
    <section>
      <h3 className="text-body font-normal tracking-normal text-gray">{datesHeading(dates)}</h3>
      <ul className="mt-2">
        {dates.map((date) => (
          <li
            key={date.id}
            className={`flex min-h-14 items-center justify-between gap-4 border-b border-line px-3 ${
              date.id === ownSlotId ? 'bg-mist' : ''
            }`}
          >
            <span>{formatDate(date.date)}</span>
            <Status date={date} ownSlotId={ownSlotId} />
          </li>
        ))}
      </ul>
    </section>
  );
}
