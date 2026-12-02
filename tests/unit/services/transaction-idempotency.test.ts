import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/api/repositories/transaction.repository', () => ({
  TransactionRepository: {
    create: vi.fn(async (data: Record<string, unknown>) => ({ id: 'new', ...data })),
    findByClientRequestId: vi.fn(),
    isUniqueViolation: vi.fn((error: unknown) => (error as { code?: string })?.code === 'P2002'),
    createAudit: vi.fn(),
  },
}));
vi.mock('@/lib/api/services/meta-resolution.service', () => ({
  MetaResolutionService: { resolveForTransaction: vi.fn(async () => ({})) },
}));
vi.mock('@/lib/api/services/plan.service', () => ({
  PlanService: { assertCanCreatePersonalTransactions: vi.fn(), assertWritesAllowed: vi.fn() },
}));
vi.mock('@/lib/api/services/dashboard-cache.service', () => ({ invalidateUserDashboardCache: vi.fn() }));
vi.mock('@/lib/api/services/admin-dashboard-cache.service', () => ({ invalidateAdminDashboardCache: vi.fn() }));

import { TransactionRepository } from '@/lib/api/repositories/transaction.repository';
import { TransactionService } from '@/lib/api/services/transaction.service';

const repo = vi.mocked(TransactionRepository);
const input = (clientRequestId?: string) =>
  ({ type: 'DEBIT', title: 'Tea', amount: 20, clientRequestId }) as Parameters<
    typeof TransactionService.createTransaction
  >[1];

describe('TransactionService.createTransaction idempotency', () => {
  beforeEach(() => vi.clearAllMocks());

  it('returns the first row when the same request is sent again', async () => {
    repo.findByClientRequestId.mockResolvedValue({ id: 'first' } as never);
    const result = await TransactionService.createTransaction('u1', input('key-12345678'));
    expect(result).toEqual({ id: 'first' });
    expect(repo.create).not.toHaveBeenCalled();
  });

  it('returns the winner when two copies race into the unique index', async () => {
    repo.findByClientRequestId.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'winner' } as never);
    repo.create.mockRejectedValueOnce(Object.assign(new Error('dup'), { code: 'P2002' }));
    const result = await TransactionService.createTransaction('u1', input('key-12345678'));
    expect(result).toEqual({ id: 'winner' });
    expect(repo.createAudit).not.toHaveBeenCalled();
  });

  it('creates normally without a key', async () => {
    const result = await TransactionService.createTransaction('u1', input());
    expect(repo.findByClientRequestId).not.toHaveBeenCalled();
    expect(result).toMatchObject({ id: 'new', clientRequestId: null });
  });
});
