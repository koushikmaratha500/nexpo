import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';
import { APP_TIMEZONE } from '@/lib/api/utils/app-timezone';

dayjs.extend(utc);
dayjs.extend(timezone);

/** Days before the due date that a recurring occurrence becomes available to approve. */
export const RECURRING_APPROVAL_LEAD_DAYS = 2;

function dueInMonth(monthStart: dayjs.Dayjs, recurringDay: number, tz: string): dayjs.Dayjs {
  const day = Math.min(recurringDay, monthStart.daysInMonth());
  return dayjs.tz(`${monthStart.format('YYYY-MM')}-${String(day).padStart(2, '0')}`, tz).startOf('day');
}

/**
 * Recurring schedule in the app timezone (never the server's): the first occurrence is in the
 * month AFTER the transaction month. Returns the occurrence currently open for approval (window
 * opens RECURRING_APPROVAL_LEAD_DAYS before its due date) and the next upcoming due date.
 */
export function resolveRecurringSchedule(
  transactionDate: Date,
  recurringDay: number | null | undefined,
  now: Date = new Date(),
  tz = APP_TIMEZONE,
): { recurringDay: number; activeDue: Date | null; nextDue: Date } {
  const txnDay = dayjs(transactionDate).tz(tz);
  const day = recurringDay ?? txnDay.date();
  const today = dayjs(now).tz(tz).startOf('day');

  let month = txnDay.startOf('month').add(1, 'month');
  let activeDue: dayjs.Dayjs | null = null;
  // Include next month: a due date early next month opens late this month.
  const lastMonth = today.add(1, 'month');
  for (; !month.isAfter(lastMonth, 'month'); month = month.add(1, 'month')) {
    const due = dueInMonth(month, day, tz);
    if (!due.subtract(RECURRING_APPROVAL_LEAD_DAYS, 'day').isAfter(today)) activeDue = due;
  }

  // Next due on or after today, never before the first scheduled month.
  let next = dueInMonth(txnDay.startOf('month').add(1, 'month'), day, tz);
  while (next.isBefore(today)) next = dueInMonth(next.startOf('month').add(1, 'month'), day, tz);

  return { recurringDay: day, activeDue: activeDue?.toDate() ?? null, nextDue: next.toDate() };
}

/** First due date (next month) for a form's YYYY-MM-DD date and recurring day; null if incomplete. */
export function firstRecurringDueDate(ymd: string | undefined, recurringDay: number): Date | null {
  const [year, month] = (ymd ?? '').split('-').map(Number);
  if (!year || !month || !recurringDay) return null;
  const lastDay = new Date(year, month + 1, 0).getDate(); // `month` is 1-based, so this is next month
  return new Date(year, month, Math.min(recurringDay, lastDay));
}

/** Calendar key (YYYY-MM-DD in the app timezone) for matching approved occurrences. */
export function recurringDueKey(due: Date, tz = APP_TIMEZONE): string {
  return dayjs(due).tz(tz).format('YYYY-MM-DD');
}
