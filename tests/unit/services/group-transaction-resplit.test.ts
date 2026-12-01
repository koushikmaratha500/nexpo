import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/api/repositories/group.repository', () => ({ GroupRepository: {} }));
vi.mock('@/lib/api/repositories/group-transaction.repository', () => ({
  GroupTransactionRepository: {
    findByIdInGroup: vi.fn(),
    updateWithSplits: vi.fn(async () => ({})),
    serializeTransaction: vi.fn((t: unknown) => t),
  },
}));
vi.mock('@/lib/api/services/meta-resolution.service', () => ({
  MetaResolutionService: { resolveForTransaction: vi.fn(async () => ({})) },
}));
vi.mock('@/lib/api/services/group.service', () => ({
  GroupService: { assertMember: vi.fn(async () => ({ role: 'ADMIN' })) },
}));
vi.mock('@/lib/api/services/settlement.service', () => ({ SettlementService: {} }));
vi.mock('@/lib/api/services/plan.service', () => ({ PlanService: { assertWritesAllowed: vi.fn() } }));

import { GroupTransactionRepository } from '@/lib/api/repositories/group-transaction.repository';
import { GroupTransactionService } from '@/lib/api/services/group-transaction.service';

const repo = vi.mocked(GroupTransactionRepository);

function existing(splitMode: string) {
  return {
    id: 't1',
    userId: 'payer',
    createdByUserId: 'payer',
    amount: '200',
    splitMode,
    splits: [
      { userId: 'payer', included: true, shareAmount: '50', sharePercent: '25' },
      { userId: 'other', included: true, shareAmount: '150', sharePercent: '75' },
    ],
  } as never;
}

describe('group expense amount edit without a new split', () => {
  beforeEach(() => vi.clearAllMocks());

  it('re-splits a percent split to the new total', async () => {
    repo.findByIdInGroup.mockResolvedValue(existing('CUSTOM_PERCENT'));
    await GroupTransactionService.updateTransaction('g1', 't1', 'payer', { amount: 300 });
    const splits = repo.updateWithSplits.mock.calls[0][0].splits!;
    expect(splits.map((s) => s.computedAmount)).toEqual([75, 225]);
  });

  it('re-splits an equal split to the new total', async () => {
    repo.findByIdInGroup.mockResolvedValue(existing('EQUAL_INCLUDED'));
    await GroupTransactionService.updateTransaction('g1', 't1', 'payer', { amount: 300 });
    const splits = repo.updateWithSplits.mock.calls[0][0].splits!;
    expect(splits.map((s) => s.computedAmount)).toEqual([150, 150]);
  });

  it('rejects a custom-amount split whose shares no longer match', async () => {
    repo.findByIdInGroup.mockResolvedValue(existing('CUSTOM_AMOUNT'));
    await expect(
      GroupTransactionService.updateTransaction('g1', 't1', 'payer', { amount: 300 }),
    ).rejects.toThrow(/add up to the new total/);
    expect(repo.updateWithSplits).not.toHaveBeenCalled();
  });
});
