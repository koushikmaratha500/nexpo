import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/api/repositories/notification.repository', () => ({
  NotificationRepository: { hasDelivery: vi.fn(async () => false), createInApp: vi.fn(), logDelivery: vi.fn() },
}));

import { NotificationRepository } from '@/lib/api/repositories/notification.repository';
import { NotificationService, buildReminderDueMessage } from '@/lib/api/services/notification.service';

// Reminders store the due day as UTC midnight; "today" is the IST calendar day.
const now = new Date('2026-12-01T05:30:00Z'); // 11:00 IST on 1 Dec

describe('buildReminderDueMessage', () => {
  it('says due today on the due day', () => {
    expect(buildReminderDueMessage('Rent', 300, new Date('2026-12-01T00:00:00Z'), now)).toEqual({
      title: 'Reminder due today',
      body: 'Rent is due today · ₹300.00',
    });
  });

  it('gives the real date when a snooze ends before the due day', () => {
    expect(buildReminderDueMessage('Water bill', 300, new Date('2026-12-10T00:00:00Z'), now)).toEqual({
      title: 'Upcoming reminder',
      body: 'Water bill is due on 2026-12-10 · ₹300.00',
    });
  });

  it('says overdue when a snooze ends after the due day', () => {
    expect(buildReminderDueMessage('Gas', null, new Date('2026-11-28T00:00:00Z'), now)).toEqual({
      title: 'Reminder overdue',
      body: 'Gas was due on 2026-11-28',
    });
  });
});

describe('dispatchDueReminder dedupe', () => {
  beforeEach(() => vi.clearAllMocks());

  it('only treats deliveries from the current run window as already sent', async () => {
    vi.spyOn(NotificationService, 'getEffectivePreferences').mockResolvedValue({
      inApp: true, email: false, push: false, groupActivity: true, monthlyDigest: false,
    });
    await NotificationService.dispatchDueReminder({
      id: 'r1', userId: 'u1', groupId: null, title: 'Netflix', amount: null,
      dueDate: new Date(), channels: ['IN_APP'], notes: null,
    } as never);
    const since = vi.mocked(NotificationRepository.hasDelivery).mock.calls[0][0].since!;
    const hours = (Date.now() - since.getTime()) / 3_600_000;
    expect(hours).toBeGreaterThan(12);
    expect(hours).toBeLessThan(24); // a month-old delivery no longer blocks the next one
  });
});
