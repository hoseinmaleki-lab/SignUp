import { TextInput } from '@astryxdesign/core/TextInput';
import { useState } from 'react';
import type { AdminInvitee } from '../../supabase/functions/_shared/admin-contract.ts';
import {
  checkFields,
  INVITEE_COLUMNS,
  type InviteeColumn,
  type InviteeFields,
  REQUIRED_COLUMNS,
} from '../../supabase/functions/_shared/invitee-fields.ts';
import { InlineForm } from './parts.tsx';
import { useAdmin } from './useAdmin.ts';

const LABEL: Record<InviteeColumn, string> = {
  name: 'Name',
  institution: 'Institution',
  email: 'Email',
  recommending_faculty: 'Recommending faculty',
  nomination_rank: 'Nomination rank',
  invitation_priority: 'Invitation priority',
};

const isRequired = (column: InviteeColumn) =>
  (REQUIRED_COLUMNS as readonly string[]).includes(column);

/** Adds someone, or corrects their details. */
export function InviteeForm({ invitee, onClose }: { invitee?: AdminInvitee; onClose: () => void }) {
  const { dashboard, act } = useAdmin();
  const [fields, setFields] = useState<InviteeFields>(() =>
    Object.fromEntries(INVITEE_COLUMNS.map((column) => [column, String(invitee?.[column] ?? '')])),
  );
  const [isChecked, setIsChecked] = useState(false);
  const problems = isChecked ? checkFields(fields) : {};

  async function save() {
    setIsChecked(true);
    if (Object.keys(checkFields(fields)).length > 0) return;
    const saved = await act(
      'save_invitee',
      invitee ? { invitee_id: invitee.id, fields } : { series_id: dashboard.series.id, fields },
      invitee ? `${fields.name}'s details are saved.` : `${fields.name} is on the list.`,
    );
    if (saved) onClose();
  }

  return (
    <InlineForm
      title={invitee ? `Edit ${invitee.name}` : 'Add someone'}
      note={
        invitee?.link
          ? 'Their link stays the same. A new name shows the next time they open it.'
          : undefined
      }
      actionLabel="Save"
      onSubmit={() => void save()}
      onCancel={onClose}
    >
      <div className="grid gap-5 sm:grid-cols-2">
        {INVITEE_COLUMNS.map((column) => (
          <TextInput
            key={column}
            label={LABEL[column]}
            isRequired={isRequired(column)}
            isOptional={!isRequired(column)}
            autoComplete="off"
            value={fields[column] ?? ''}
            onChange={(value) => setFields((before) => ({ ...before, [column]: value }))}
            status={
              problems[column] ? { type: 'error', message: `${problems[column]}.` } : undefined
            }
            width="100%"
          />
        ))}
      </div>
    </InlineForm>
  );
}
