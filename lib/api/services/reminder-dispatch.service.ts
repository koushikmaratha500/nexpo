import { ReminderRecurrence, ReminderStatus } from '@prisma/client';
import { ReminderRepository } from '../repositories/reminder.repository';
import { NotificationService } from './notification.service';

function startOfDay(date: Date) {
  const value = new Date(date);
  value.setHours(0, 0, 0, 0);
  return value;
}

function endOfDay(date: Date) {
  const value = new Date(date);
  value.setHours(23, 59, 59, 999);
  return value;
}

function advanceDueDate(dueDate: Date, recurrence: ReminderRecurrence) {
  const next = new Date(dueDate);
  if (recurrence === 'WEEKLY') {
    next.setDate(next.getDate() + 7);
  } else if (recurrence === 'MONTHLY') {
    next.setMonth(next.getMonth() + 1);
  }
  return next;
}

export class ReminderDispatchService {
  static async dispatchDueReminders(referenceDate = new Date()) {
    const dayStart = startOfDay(referenceDate);
    const dayEnd = endOfDay(referenceDate);
    const reminders = await ReminderRepository.findDueForDispatch(dayStart, dayEnd);

    const summary = {
      processed: 0,
      inApp: 0,
      email: 0,
      push: 0,
      skipped: 0,
      recurringAdvanced: 0,
      items: [] as Array<{ reminderId: string; inApp: number; email: number; push: number; skipped: number }>,
    };

    for (const reminder of reminders) {
      const result = await NotificationService.dispatchDueReminder(reminder);
      summary.processed += 1;
      summary.inApp += result.inApp;
      summary.email += result.email;
      summary.push += result.push;
      summary.skipped += result.skipped;
      summary.items.push({ reminderId: reminder.id, ...result });

      const update: { status?: ReminderStatus; snoozedUntil?: null; dueDate?: Date } = {};
      if (reminder.status === ReminderStatus.SNOOZED) {
        // Snooze is over once it has fired; without this a snoozed reminder never fires again.
        update.status = ReminderStatus.ACTIVE;
        update.snoozedUntil = null;
      }
      if (reminder.recurrence !== ReminderRecurrence.NONE && reminder.dueDate <= dayEnd) {
        let next = advanceDueDate(reminder.dueDate, reminder.recurrence);
        while (next <= dayEnd) next = advanceDueDate(next, reminder.recurrence);
        update.dueDate = next;
        summary.recurringAdvanced += 1;
      }
      if (Object.keys(update).length > 0) await ReminderRepository.update(reminder.id, update);
    }

    return summary;
  }
}
