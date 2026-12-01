import { describe, expect, it } from 'vitest';
import { recurringDueKey, resolveRecurringSchedule } from '@/lib/transactions/recurring-schedule';
import { normalizeTransactionDateForStorage } from '@/lib/transactions/transaction-date';
import { isSameCalendarMonth, parseLocalDateInput, parseTransactionCalendarDate } from '@/lib/date';
import { isLedgerExpenseTransaction, isLedgerIncomeTransaction } from '@/lib/transactions/ledger';
import { sumPersonalLedgerTotals } from '@/lib/transactions/ledger-totals';

describe('transaction field and dashboard date helpers', () => {
  it('parses YYYY-MM-DD as local calendar date', () => {
    const d = parseLocalDateInput('2025-10-15');
    expect(d.getFullYear()).toBe(2025);
    expect(d.getMonth()).toBe(9);
    expect(d.getDate()).toBe(15);
  });

  it('parses DD-MM-YYYY display dates for dashboard filters', () => {
    const d = parseTransactionCalendarDate('15-10-2025');
    expect(d?.getFullYear()).toBe(2025);
    expect(d?.getMonth()).toBe(9);
    expect(isSameCalendarMonth('15-10-2025', new Date(2025, 9, 20))).toBe(true);
    expect(isSameCalendarMonth('15-09-2025', new Date(2025, 9, 20))).toBe(false);
  });

  it('schedules recurring from the month after the template transaction month', () => {
    const oct28 = normalizeTransactionDateForStorage('2025-10-28');
    const { nextDue } = resolveRecurringSchedule(oct28, null, oct28);
    expect(recurringDueKey(nextDue)).toBe('2025-11-28');
  });

  it('classifies income/expense by the stored type only, never by category', () => {
    // A Debit "Investments" row (or one edited from Credit to Debit) is an expense.
    expect(isLedgerIncomeTransaction({ type: 'DEBIT', category: 'Investments', categoryType: 'DEBIT' })).toBe(false);
    expect(isLedgerExpenseTransaction({ type: 'DEBIT', category: 'Investments' })).toBe(true);
    expect(isLedgerIncomeTransaction({ type: 'DEBIT', category: 'Salary', categoryType: 'CREDIT' })).toBe(false);
    // A Credit row in a Debit category (edited Debit -> Credit) is income.
    expect(isLedgerIncomeTransaction({ type: 'CREDIT', category: 'Food', categoryType: 'DEBIT' })).toBe(true);
    expect(isLedgerExpenseTransaction({ type: 'CREDIT', category: 'Food', categoryType: 'DEBIT' })).toBe(false);
  });

  it('sums ledger totals by stored type after Debit/Credit edits', () => {
    const totals = sumPersonalLedgerTotals([
      { type: 'DEBIT', amount: 100, category: 'Investments', categoryType: 'DEBIT' },
      { type: 'CREDIT', amount: '40.50', category: 'Food', categoryType: 'DEBIT' },
      { type: 'DEBIT', amount: 10, category: 'Salary', categoryType: 'CREDIT' },
    ]);
    expect(totals).toEqual({ totalExpenses: 110, totalDeposits: 40.5 });
  });
});
