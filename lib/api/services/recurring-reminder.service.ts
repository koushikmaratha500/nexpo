import { ReminderRecurrence, ReminderStatus } from '@prisma/client';
import { ReminderRepository } from '../repositories/reminder.repository';
import { PlanService } from './plan.service';
import { recurringDueKey, resolveRecurringSchedule } from '@/lib/transactions/recurring-schedule';

export interface RecurringReminderSource {
  id: string;
  title: string;
  amount: unknown;
  transactionDate: Date;
  recurringDay: number | null;
  isRecurring: boolean;
  status?: string | null;
  groupId?: string | null;
}

/**
 * Keeps one monthly reminder in step with a recurring personal transaction: created when the
 * transaction becomes recurring, moved when its day/title/amount changes, cancelled when it stops
 * recurring or is deleted. Never throws: the reminder must not block saving the transaction.
 */
export class RecurringReminderService {
  static async sync(userId: string, txn: RecurringReminderSource): Promise<void> {
    try {
      const existing = await ReminderRepository.findBySourceTransactionId(txn.id);
      const shouldRemind = txn.isRecurring && txn.status !== 'D' && !txn.groupId;

      if (!shouldRemind) {
        if (existing && existing.status !== ReminderStatus.CANCELLED) {
          await ReminderRepository.softCancel(existing.id);
        }
        return;
      }

      const { nextDue } = resolveRecurringSchedule(txn.transactionDate, txn.recurringDay);
      const fields = {
        title: txn.title,
        amount: txn.amount == null ? null : Number(txn.amount),
        // Reminders store the due day as UTC midnight (same as the Reminders form), which is
        // what the daily dispatch matches; IST midnight would fire a day early.
        dueDate: new Date(`${recurringDueKey(nextDue)}T00:00:00.000Z`),
        recurrence: ReminderRecurrence.MONTHLY,
        status: ReminderStatus.ACTIVE,
      };

      if (existing) {
        await ReminderRepository.update(existing.id, fields);
        return;
      }

      await PlanService.assertCanCreateReminder(userId);
      await ReminderRepository.create({
        ...fields,
        userId,
        groupId: null,
        createdByUserId: userId,
        notes: 'Recurring payment reminder',
        sourceTransactionId: txn.id,
      });
    } catch (error) {
      // e.g. the plan's reminder limit is reached: keep the transaction, skip the reminder.
      console.warn('[recurring-reminder] sync skipped', txn.id, error instanceof Error ? error.message : error);
    }
  }
}
