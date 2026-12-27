// The organizer API contract, shared by the admin Edge Function and the dashboard.
import type { InviteeColumn } from './invitee-fields.ts';

/** Every action and the fields it accepts. Any other field makes the request invalid. */
export const ADMIN_ACTIONS = {
  dashboard: ['series_id'],
  activity: ['series_id', 'before'],
  organizers: [],
  preview_import: ['series_id', 'rows'],

  save_series: [
    'series_id',
    'title',
    'welcome',
    'location',
    'contact',
    'deadline_local',
    'timezone',
  ],
  archive_series: ['series_id', 'archived'],
  add_slot: ['series_id', 'date'],
  move_slot: ['slot_id', 'date'],
  block_slot: ['slot_id', 'blocked'],
  remove_slot: ['slot_id'],
  save_invitee: ['series_id', 'invitee_id', 'fields'],
  import: ['series_id', 'rows'],
  remove_invitee: ['invitee_id'],
  set_hold: ['invitee_id', 'on_hold'],
  issue_link: ['invitee_id', 'replace'],
  reveal_link: ['invitee_id'],
  revoke_link: ['invitee_id'],
  set_expiry: ['invitee_id', 'expires_on'],
  reserve: ['invitee_id', 'slot_id'],
  confirm: ['booking_id'],
  cancel: ['booking_id'],
  reassign: ['booking_id', 'invitee_id', 'previous_becomes'],
  resolve_request: ['request_id', 'approve', 'slot_id'],
  export: ['series_id'],
  delete_activity: ['series_id'],
  add_organizer: ['email'],
  remove_organizer: ['organizer_id'],
} as const satisfies Record<string, readonly string[]>;

export type AdminAction = keyof typeof ADMIN_ACTIONS;

export const ADMIN_ERROR_STATUS = {
  not_signed_in: 401,
  not_organizer: 403,
  invalid_request: 400,
  not_found: 404,
  rate_limited: 429,
  server_error: 500,
  date_exists: 409,
  slot_has_booking: 409,
  slot_blocked: 409,
  slot_taken: 409,
  already_booked: 409,
  booking_changed: 409,
  duplicate_email: 409,
  import_has_errors: 400,
  link_exists: 409,
  no_link: 409,
  link_not_stored: 409,
  expiry_too_early: 400,
  not_archived: 409,
  no_such_account: 404,
  already_organizer: 409,
} as const;

export type AdminErrorCode = keyof typeof ADMIN_ERROR_STATUS;

export type InviteeStatus =
  'not_invited' | 'invited' | 'reserved' | 'confirmed' | 'declined' | 'on_hold';

export interface SeriesSummary {
  id: string;
  title: string | null;
  archived: boolean;
  first_date: string | null;
  last_date: string | null;
}

export interface AdminSeries {
  id: string;
  title: string | null;
  welcome: string | null;
  location: string | null;
  contact: string | null;
  booking_deadline: string | null;
  /** `YYYY-MM-DDTHH:MM` on the wall clock of the series' time zone. */
  deadline_local: string | null;
  timezone: string;
  archived_at: string | null;
}

export interface AdminBooking {
  id: string;
  status: 'reserved' | 'confirmed';
  invitee_id: string;
  /** Null once this person's details have been deleted. */
  name: string | null;
  institution: string | null;
  reserved_at: string;
}

export interface AdminSlot {
  id: string;
  date: string;
  status: 'open' | 'blocked';
  booking: AdminBooking | null;
}

export interface AdminInvitee {
  id: string;
  name: string;
  institution: string;
  email: string;
  recommending_faculty: string | null;
  nomination_rank: number | null;
  invitation_priority: number | null;
  status: InviteeStatus;
  declined_comment: string | null;
  /** The date they hold, if any. */
  date: string | null;
  link: {
    expires_at: string;
    /** The last day it works, in the series' time zone. */
    expires_on: string;
    expired: boolean;
    /** False for a link made without an encrypted copy. It works, but cannot be shown. */
    can_copy: boolean;
  } | null;
}

export interface AdminRequest {
  id: string;
  type: 'change' | 'decline';
  message: string | null;
  created_at: string;
  name: string | null;
  date: string;
  preferred_slot_id: string | null;
  preferred_date: string | null;
}

export interface Dashboard {
  organizer: { id: string; email: string };
  all_series: SeriesSummary[];
  series: AdminSeries;
  slots: AdminSlot[];
  invitees: AdminInvitee[];
  requests: AdminRequest[];
}

export interface ImportPreview {
  rows: {
    line: number;
    name: string;
    email: string;
    result: 'new' | 'update' | 'error';
    /** For an update, the columns that would change. */
    changes: InviteeColumn[];
    problems: string[];
  }[];
}

export interface ActivityEntry {
  id: number;
  created_at: string;
  action: string;
  organizer: string | null;
  speaker: string | null;
  person: string | null;
  date: string | null;
  metadata: Record<string, unknown>;
}

export interface Organizer {
  id: string;
  email: string;
  is_you: boolean;
}

export type ExportRow = Record<
  | 'date'
  | 'slot_status'
  | 'booking_status'
  | InviteeColumn
  | 'invitation_status'
  | 'reserved_at'
  | 'confirmed_at',
  string | number | null
>;

export function isAdminAction(value: unknown): value is AdminAction {
  return typeof value === 'string' && Object.hasOwn(ADMIN_ACTIONS, value);
}

export function isAdminErrorCode(value: unknown): value is AdminErrorCode {
  return typeof value === 'string' && Object.hasOwn(ADMIN_ERROR_STATUS, value);
}
