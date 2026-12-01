import { describe, expect, it } from 'vitest';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';
import {
  firstRecurringDueDate,
  resolveRecurringSchedule,
  recurringDueKey,
} from '@/lib/transactions/recurring-schedule';
import { normalizeTransactionDateForStorage } from '@/lib/transactions/transaction-date';

dayjs.extend(utc);
dayjs.extend(timezone);

const ist = (ymd: string, hm = '10:00') => dayjs.tz(`${ymd} ${hm}`, 'Asia/Kolkata').toDate();
const key = (d: Date | null) => (d ? recurringDueKey(d) : null);

// Run under TZ=UTC in CI: stored dates are IST midnight (previous day in UTC).
describe('firstRecurringDueDate (form hint)', () => {
  const ymd = (d: Date | null) => (d ? `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}` : null);
  it('is next month on the chosen day, clamped to month length', () => {
    expect(ymd(firstRecurringDueDate('2026-12-01', 5))).toBe('2027-1-5');
    expect(ymd(firstRecurringDueDate('2027-01-15', 31))).toBe('2027-2-28');
    expect(firstRecurringDueDate('', 5)).toBeNull();
  });
});

describe('resolveRecurringSchedule', () => {
  const dec1 = normalizeTransactionDateForStorage('2026-12-01');

  it('does not surface in the month the expense was added', () => {
    const s = resolveRecurringSchedule(dec1, 1, ist('2026-12-01'));
    expect(s.activeDue).toBeNull();
    expect(key(s.nextDue)).toBe('2027-01-01');
    expect(s.recurringDay).toBe(1);
  });

  it('defaults the recurring day to the IST calendar day, not the UTC one', () => {
    expect(resolveRecurringSchedule(dec1, null, ist('2026-12-01')).recurringDay).toBe(1);
  });

  it('stays hidden late in the same month and opens 2 days before next due', () => {
    expect(resolveRecurringSchedule(dec1, 1, ist('2026-12-29')).activeDue).toBeNull();
    expect(key(resolveRecurringSchedule(dec1, 1, ist('2026-12-30')).activeDue)).toBe('2027-01-01');
  });

  it('clamps day 31 to short months and rolls forward', () => {
    const jan31 = normalizeTransactionDateForStorage('2027-01-31');
    const s = resolveRecurringSchedule(jan31, 31, ist('2027-02-27'));
    expect(key(s.activeDue)).toBe('2027-02-28');
    expect(key(resolveRecurringSchedule(jan31, 31, ist('2027-03-01')).nextDue)).toBe('2027-03-31');
  });
});
