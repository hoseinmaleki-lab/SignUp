import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SpeakerPage } from '../../src/speaker/SpeakerPage.tsx';
import type { ErrorCode, Session } from '../../supabase/functions/_shared/contract.ts';

const TOKEN = 'a'.repeat(43);
const OPEN: Session = {
  series: {
    title: null,
    welcome: null,
    location: null,
    contact: null,
    booking_deadline: null,
    timezone: 'America/New_York',
  },
  invitee: { name: 'Dev Speaker' },
  invitation_status: 'invited',
  read_only: false,
  dates: [
    { id: 'slot-1', date: '2027-02-19', status: 'available' },
    { id: 'slot-2', date: '2027-02-26', status: 'reserved' },
    { id: 'slot-3', date: '2027-03-05', status: 'unavailable' },
  ],
  booking: null,
  pending_request: null,
};
const BOOKED: Session = {
  ...OPEN,
  invitation_status: 'reserved',
  booking: { slot_id: 'slot-1', date: '2027-02-19', status: 'reserved' },
};

const fetchMock = vi.fn<typeof fetch>();
const reply = (session: Session) => () => Promise.resolve(Response.json(session));
const refuse = (error: ErrorCode, status: number) => () =>
  Promise.resolve(Response.json({ error }, { status }));
const offline = () => Promise.reject(new TypeError('Failed to fetch'));

const choose = (name: string) => userEvent.click(screen.getByRole('radio', { name }));
const press = (name: string) => userEvent.click(screen.getByRole('button', { name }));

beforeEach(() => vi.stubGlobal('fetch', fetchMock));
afterEach(() => {
  cleanup();
  fetchMock.mockReset();
  vi.unstubAllGlobals();
});

describe('SpeakerPage', () => {
  it('does not call the server with something that cannot be a token', () => {
    render(<SpeakerPage token="too-short" />);
    expect(screen.getByRole('heading', { name: 'This link does not work' })).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('leaves out the greeting when the name has been removed', async () => {
    fetchMock.mockImplementationOnce(reply({ ...OPEN, invitee: { name: null } }));
    render(<SpeakerPage token={TOKEN} />);
    await screen.findByRole('heading', { name: 'Choose your date' });
    expect(screen.queryByText(/Hello/)).toBeNull();
  });

  it('tells taken, blocked and open dates apart', async () => {
    fetchMock.mockImplementationOnce(reply(OPEN));
    render(<SpeakerPage token={TOKEN} />);
    const radios = await screen.findAllByRole('radio');
    expect(radios.map((radio) => radio.getAttribute('aria-disabled') === 'true')).toEqual([
      false,
      true,
      true,
    ]);
    expect(screen.getByText('Available')).toBeTruthy();
    expect(screen.getByText('Reserved')).toBeTruthy();
    expect(screen.getByText('Unavailable')).toBeTruthy();

    await choose('Friday, February 26');
    expect(screen.getByRole('button', { name: 'Reserve a date' })).toBeTruthy();
  });

  it('can load again after a failure', async () => {
    fetchMock.mockImplementationOnce(offline).mockImplementationOnce(reply(OPEN));
    render(<SpeakerPage token={TOKEN} />);
    await screen.findByRole('heading', { name: 'The dates did not load' });
    await press('Try again');
    expect(await screen.findByRole('heading', { name: 'Choose your date' })).toBeTruthy();
  });

  it('keeps the choice when the connection drops, so the retry is one click', async () => {
    fetchMock
      .mockImplementationOnce(reply(OPEN))
      .mockImplementationOnce(offline)
      .mockImplementationOnce(reply(BOOKED));
    render(<SpeakerPage token={TOKEN} />);
    await screen.findAllByRole('radio');
    await choose('Friday, February 19');
    await press('Reserve Friday, February 19');
    await screen.findByText('Check your connection and try again.');
    await press('Reserve Friday, February 19');
    expect(await screen.findByRole('heading', { name: 'Reservation received' })).toBeTruthy();
  });

  it('fetches the dates again after a conflict, and names the date that is kept', async () => {
    const swap: Session = {
      ...BOOKED,
      dates: [
        { ...BOOKED.dates[0], status: 'reserved' },
        { ...BOOKED.dates[1], status: 'available' },
      ],
    };
    fetchMock
      .mockImplementationOnce(reply(swap))
      .mockImplementationOnce(refuse('slot_taken', 409))
      .mockImplementationOnce(reply(BOOKED));
    render(<SpeakerPage token={TOKEN} />);
    await screen.findAllByRole('radio');
    await choose('Friday, February 26');
    await press('Switch to Friday, February 26');
    await screen.findByText('Friday, February 26 was just taken');
    expect(screen.getByText(/You still have Friday, February 19/)).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('stops when the link is revoked while the page is open', async () => {
    fetchMock
      .mockImplementationOnce(reply(OPEN))
      .mockImplementationOnce(refuse('invalid_invitation', 401));
    render(<SpeakerPage token={TOKEN} />);
    await screen.findAllByRole('radio');
    await choose('Friday, February 19');
    await press('Reserve Friday, February 19');
    expect(await screen.findByRole('heading', { name: 'This link does not work' })).toBeTruthy();
  });

  it('says how long to wait after too many tries', async () => {
    fetchMock
      .mockImplementationOnce(reply(OPEN))
      .mockImplementationOnce(refuse('rate_limited', 429));
    render(<SpeakerPage token={TOKEN} />);
    await screen.findAllByRole('radio');
    await choose('Friday, February 19');
    await press('Reserve Friday, February 19');
    expect(await screen.findByText('Wait ten minutes, then try again.')).toBeTruthy();
  });
});
