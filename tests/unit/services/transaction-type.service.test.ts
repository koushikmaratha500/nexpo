import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/api/repositories/transaction.repository', () => ({
  TransactionRepository: {
    create: vi.fn(async (data: Record<string, unknown>) => ({ id: 't1', ...data })),
    update: vi.fn(async (id: string, data: Record<string, unknown>) => ({ id, ...data })),
    findById: vi.fn(),
    createAudit: vi.fn(),
  },
}));
vi.mock('@/lib/api/services/meta-resolution.service', () => ({
  MetaResolutionService: {
    // "Investments" is the category that used to force CREDIT.
    resolveForTransaction: vi.fn(async () => ({ categoryId: 'cat-investments', currencyId: 'inr' })),
  },
}));
vi.mock('@/lib/api/services/plan.service', () => ({
  PlanService: { assertCanCreatePersonalTransactions: vi.fn(), assertWritesAllowed: vi.fn() },
}));
vi.mock('@/lib/api/services/dashboard-cache.service', () => ({ invalidateUserDashboardCache: vi.fn() }));
vi.mock('@/lib/api/services/admin-dashboard-cache.service', () => ({ invalidateAdminDashboardCache: vi.fn() }));

import { TransactionRepository } from '@/lib/api/repositories/transaction.repository';
import { TransactionService } from '@/lib/api/services/transaction.service';

const repo = vi.mocked(TransactionRepository);

describe('TransactionService keeps the user-selected type', () => {
  beforeEach(() => vi.clearAllMocks());

  it('saves Debit + Investments as DEBIT', async () => {
    await TransactionService.createTransaction('u1', {
      type: 'DEBIT',
      title: 'SIP',
      category: 'Investments',
      amount: 100,
    } as Parameters<typeof TransactionService.createTransaction>[1]);
    expect(repo.create.mock.calls[0][0]).toMatchObject({ type: 'DEBIT' });
  });

  it('does not change the type when only the category is edited', async () => {
    repo.findById.mockResolvedValue({ id: 't1', type: 'DEBIT', title: 'SIP' } as never);
    await TransactionService.updateTransaction('t1', 'u1', { category: 'Investments' });
    expect(repo.update.mock.calls[0][1]).not.toHaveProperty('type');
  });

  it('applies an explicit Debit -> Credit edit', async () => {
    repo.findById.mockResolvedValue({ id: 't1', type: 'DEBIT', title: 'SIP' } as never);
    await TransactionService.updateTransaction('t1', 'u1', { type: 'CREDIT' });
    expect(repo.update.mock.calls[0][1]).toMatchObject({ type: 'CREDIT' });
  });
});
