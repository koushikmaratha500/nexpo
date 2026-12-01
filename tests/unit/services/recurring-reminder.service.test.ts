import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/api/repositories/reminder.repository', () => ({
  ReminderRepository: {
    findBySourceTransactionId: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    softCancel: vi.fn(),
  },
}));
vi.mock('@/lib/api/services/plan.service', () => ({ PlanService: { assertCanCreateReminder: vi.fn() } }));

import { ReminderRepository } from '@/lib/api/repositories/reminder.repository';
import { PlanService } from '@/lib/api/services/plan.service';
import { RecurringReminderService } from '@/lib/api/services/recurring-reminder.service';
import { normalizeTransactionDateForStorage } from '@/lib/transactions/transaction-date';
import { recurringDueKey } from '@/lib/transactions/recurring-schedule';

const repo = vi.mocked(ReminderRepository);
const txn = {
  id: 't1',
  title: 'Rent',
  amount: '15000',
  transactionDate: normalizeTransactionDateForStorage(new Date()),
  recurringDay: 5,
  isRecurring: true,
};

describe('RecurringReminderService.sync', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    repo.findBySourceTransactionId.mockResolvedValue(null);
  });

  it('creates a monthly reminder due next month for a new recurring expense', async () => {
    await RecurringReminderService.sync('u1', txn);
    const data = repo.create.mock.calls[0][0];
    expect(data).toMatchObject({ userId: 'u1', sourceTransactionId: 't1', recurrence: 'MONTHLY', amount: 15000 });
    // Stored as UTC midnight of the due day, like reminders created from the Reminders page.
    expect((data.dueDate as Date).toISOString()).toMatch(/-05T00:00:00\.000Z$/);
    expect(recurringDueKey(data.dueDate as Date).endsWith('-05')).toBe(true);
    expect(new Date(data.dueDate as Date).getTime()).toBeGreaterThan(Date.now());
  });

  it('updates the linked reminder instead of creating another', async () => {
    repo.findBySourceTransactionId.mockResolvedValue({ id: 'r1', status: 'ACTIVE' } as never);
    await RecurringReminderService.sync('u1', { ...txn, title: 'Rent (new flat)' });
    expect(repo.create).not.toHaveBeenCalled();
    expect(repo.update).toHaveBeenCalledWith('r1', expect.objectContaining({ title: 'Rent (new flat)' }));
  });

  it('cancels the reminder when the expense stops recurring or is deleted', async () => {
    repo.findBySourceTransactionId.mockResolvedValue({ id: 'r1', status: 'ACTIVE' } as never);
    await RecurringReminderService.sync('u1', { ...txn, isRecurring: false });
    await RecurringReminderService.sync('u1', { ...txn, status: 'D' });
    expect(repo.softCancel).toHaveBeenCalledTimes(2);
  });

  it('never throws when the plan blocks reminders', async () => {
    vi.mocked(PlanService.assertCanCreateReminder).mockRejectedValueOnce(new Error('limit'));
    await expect(RecurringReminderService.sync('u1', txn)).resolves.toBeUndefined();
    expect(repo.create).not.toHaveBeenCalled();
  });
});
