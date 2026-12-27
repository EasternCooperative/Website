import { describe, it, expect } from 'vitest';
import { eventState, eventWindow, registrationClosesAt } from './eventTiming';

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
const winter = {
  date: day('2026-12-27'),
  endDate: day('2027-01-01'),
  startTime: '4:00 PM',
  endTime: '10:30 AM',
  registrationDeadline: day('2026-12-06'),
};

describe('eventWindow', () => {
  it('reads times as Eastern standard time in winter', () => {
    const { start, end } = eventWindow(winter);
    expect(new Date(start).toISOString()).toBe('2026-12-27T21:00:00.000Z');
    expect(new Date(end).toISOString()).toBe('2027-01-01T15:30:00.000Z');
  });

  it('reads times as Eastern daylight time in summer', () => {
    const { start } = eventWindow({ date: day('2027-06-12'), startTime: '4:00 PM' });
    expect(new Date(start).toISOString()).toBe('2027-06-12T20:00:00.000Z');
  });

  it('covers the whole Eastern day when there are no times', () => {
    const { start, end } = eventWindow({ date: day('2027-06-12') });
    expect(new Date(start).toISOString()).toBe('2027-06-12T04:00:00.000Z');
    expect(new Date(end).toISOString()).toBe('2027-06-13T04:00:00.000Z');
  });

  it('runs past midnight when the end time is before the start time', () => {
    const { end } = eventWindow({ date: day('2027-06-12'), startTime: '7:00 PM', endTime: '1:00 AM' });
    expect(new Date(end).toISOString()).toBe('2027-06-13T05:00:00.000Z');
  });
});

describe('eventState', () => {
  const { start, end } = eventWindow(winter);

  it.each([
    [start - 1, 'upcoming'],
    [start, 'now'],
    [end - 1, 'now'],
    [end, 'past'],
  ])('at %s is %s', (now, expected) => {
    expect(eventState(now, start, end)).toBe(expected);
  });
});

describe('registrationClosesAt', () => {
  it('closes at the end of the deadline day in Eastern time', () => {
    expect(new Date(registrationClosesAt(winter)).toISOString()).toBe('2026-12-07T05:00:00.000Z');
  });

  it('closes when the event ends if there is no deadline', () => {
    const data = { ...winter, registrationDeadline: undefined };
    expect(registrationClosesAt(data)).toBe(eventWindow(data).end);
  });
});
