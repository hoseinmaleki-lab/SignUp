import { Button } from '@astryxdesign/core/Button';
import { DateInput, type DateInputProps } from '@astryxdesign/core/DateInput';
import { MoreMenu } from '@astryxdesign/core/MoreMenu';
import { useState } from 'react';
import type { AdminInvitee } from '../../supabase/functions/_shared/admin-contract.ts';
import { formatDate } from '../dates.ts';
import { ImportPeople } from './ImportPeople.tsx';
import { InvitationDialog } from './InvitationDialog.tsx';
import { InviteeForm } from './InviteeForm.tsx';
import { Empty, InlineForm, SectionHead } from './parts.tsx';
import { STATUS_LABEL } from './summary.ts';
import { useAdmin } from './useAdmin.ts';

/** The link is kept only while its dialog is open. */
interface Shown {
  name: string;
  token: string;
}

export function Invitees() {
  const { dashboard } = useAdmin();
  const { invitees } = dashboard;
  const [adding, setAdding] = useState<'one' | 'file' | null>(null);
  const [shown, setShown] = useState<Shown | null>(null);

  return (
    <section>
      <SectionHead
        title="Invitees"
        note="Sorted by invitation priority. Speakers never see this list or anyone else on it."
      >
        {adding === null && (
          <>
            <Button label="Import a list" onClick={() => setAdding('file')} />
            <Button label="Add someone" onClick={() => setAdding('one')} />
          </>
        )}
      </SectionHead>
      {adding && (
        <div className="pb-6">
          {adding === 'one' ? (
            <InviteeForm onClose={() => setAdding(null)} />
          ) : (
            <ImportPeople onClose={() => setAdding(null)} />
          )}
        </div>
      )}
      {invitees.length === 0 ? (
        <Empty>Nobody yet. Import a CSV or Excel list, or add people one at a time.</Empty>
      ) : (
        <ul className="border-t-2 border-ink">
          {invitees.map((invitee) => (
            <InviteeRow key={invitee.id} invitee={invitee} onShow={setShown} />
          ))}
        </ul>
      )}
      {shown && <InvitationDialog {...shown} onClose={() => setShown(null)} />}
    </section>
  );
}

interface InviteeRowProps {
  invitee: AdminInvitee;
  onShow: (shown: Shown) => void;
}

function InviteeRow({ invitee, onShow }: InviteeRowProps) {
  const { act, query, ask, busy } = useAdmin();
  const [panel, setPanel] = useState<'edit' | 'expiry' | null>(null);
  const { id, name, link, status, date } = invitee;
  const onHold = status === 'on_hold';

  async function show() {
    const result = await query<{ token: string }>('reveal_link', { invitee_id: id });
    if (result) onShow({ name, token: result.token });
  }

  async function create() {
    if (await act('issue_link', { invitee_id: id }, `${name} has a personal link.`)) await show();
  }

  async function replace() {
    const yes = await ask({
      title: `Replace ${name}'s link?`,
      description:
        'The old link stops working at once, for them and for anyone it was forwarded to. Any date they have stays. You then have to send them the new link.',
      actionLabel: 'Replace the link',
    });
    if (
      yes &&
      (await act(
        'issue_link',
        { invitee_id: id, replace: true },
        'The old link no longer works. Send them this one.',
      ))
    ) {
      await show();
    }
  }

  async function revoke() {
    const yes = await ask({
      title: `Revoke ${name}'s link?`,
      description: `The link stops working at once and cannot be brought back.${
        date ? ` Their booking on ${formatDate(date)} stays until you cancel it.` : ''
      } You can create a new link later.`,
      actionLabel: 'Revoke the link',
    });
    if (yes) await act('revoke_link', { invitee_id: id }, `${name}'s link no longer works.`);
  }

  async function remove() {
    const yes = await ask({
      title: `Remove ${name}?`,
      description: `Their name, email and other details are deleted for good, and their link stops working.${
        date
          ? ` ${formatDate(date)} stays taken by an unnamed speaker. To open it, go back and cancel their visit first.`
          : ''
      }`,
      actionLabel: 'Delete their details',
    });
    if (yes) await act('remove_invitee', { invitee_id: id }, `${name} is removed.`);
  }

  const items = [
    { label: 'Edit details', onClick: () => setPanel('edit') },
    {
      label: onHold ? 'Take off hold' : 'Put on hold',
      onClick: () =>
        void act(
          'set_hold',
          { invitee_id: id, on_hold: !onHold },
          onHold
            ? `${name} is no longer on hold.`
            : `${name} is on hold.${link ? ' Their link opens, but they cannot book.' : ''}`,
        ),
    },
    ...(link
      ? [
          { label: 'Change when the link ends', onClick: () => setPanel('expiry') },
          { label: 'Replace the link', onClick: () => void replace() },
          { label: 'Revoke the link', onClick: () => void revoke() },
        ]
      : []),
    { label: 'Remove', onClick: () => void remove() },
  ];

  const details = [
    invitee.recommending_faculty && `Recommended by ${invitee.recommending_faculty}`,
    invitee.nomination_rank !== null && `Nomination rank ${invitee.nomination_rank}`,
    invitee.invitation_priority !== null && `Priority ${invitee.invitation_priority}`,
  ].filter(Boolean);

  return (
    <li className="border-b border-line">
      <div className="grid gap-x-6 gap-y-3 py-5 md:grid-cols-[minmax(0,1fr)_18rem_15rem] md:items-start">
        <div className="min-w-0">
          <h3 className="font-bold tracking-normal">{name}</h3>
          <p>{invitee.institution}</p>
          <p className="break-words text-gray">{invitee.email}</p>
          {details.length > 0 && <p className="mt-1 text-note text-gray">{details.join(', ')}</p>}
        </div>
        <div className="min-w-0">
          <p className="font-medium">
            {STATUS_LABEL[status]}
            {date && `, ${formatDate(date)}`}
          </p>
          {link && (
            <p className={link.expired ? 'text-scarlet-deep' : 'text-gray'}>
              {link.expired ? 'Link ended' : 'Link works through'}{' '}
              {formatDate(link.expires_on, true).split(', ').slice(1).join(', ')}
            </p>
          )}
          {invitee.declined_comment && (
            <p className="mt-1 whitespace-pre-line text-gray">“{invitee.declined_comment}”</p>
          )}
        </div>
        <div className="flex items-center gap-3 md:justify-end">
          {link ? (
            <Button
              label="Link and email"
              aria-label={`Link and email for ${name}`}
              isDisabled={busy}
              onClick={() => void show()}
            />
          ) : (
            <Button
              label="Create link"
              aria-label={`Create link for ${name}`}
              isDisabled={busy}
              onClick={() => void create()}
            />
          )}
          <MoreMenu label={`More for ${name}`} items={items} isDisabled={busy} />
        </div>
      </div>
      {panel && (
        <div className="pb-6">
          {panel === 'edit' ? (
            <InviteeForm invitee={invitee} onClose={() => setPanel(null)} />
          ) : (
            <ExpiryForm invitee={invitee} onClose={() => setPanel(null)} />
          )}
        </div>
      )}
    </li>
  );
}

function ExpiryForm({ invitee, onClose }: { invitee: AdminInvitee; onClose: () => void }) {
  const { act, dashboard } = useAdmin();
  const [day, setDay] = useState(invitee.link?.expires_on as DateInputProps['value']);
  const last = dashboard.slots.at(-1)?.date;
  return (
    <InlineForm
      title={`When ${invitee.name}'s link ends`}
      note={last && `It has to last until ${formatDate(last)}, the last date of the series.`}
      actionLabel="Save"
      isReady={!!day}
      onCancel={onClose}
      onSubmit={() =>
        void act(
          'set_expiry',
          { invitee_id: invitee.id, expires_on: day },
          `The link works through ${formatDate(day!, true)}.`,
        ).then((done) => done && onClose())
      }
    >
      <div className="max-w-xs">
        <DateInput
          label="Last day it works"
          value={day}
          onChange={setDay}
          min={last as DateInputProps['min']}
          width="100%"
        />
      </div>
    </InlineForm>
  );
}
