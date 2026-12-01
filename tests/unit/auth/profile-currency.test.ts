import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/api/repositories/meta.repository', () => ({
  MetaRepository: {
    findCountryById: vi.fn(async (id: string) => (id === 'us' ? { id: 'us', currencyId: 'usd' } : null)),
    findCurrencyByCode: vi.fn(async () => ({ id: 'inr', code: 'INR' })),
  },
}));

import { resolveProfileCurrencyId } from '@/lib/api/controllers/auth.controller';
import { updateProfileSchema } from '@/lib/api/dtos/auth.dto';

describe('profile currency resolution', () => {
  beforeEach(() => vi.clearAllMocks());

  it('keeps an explicitly chosen currency', async () => {
    expect(await resolveProfileCurrencyId('us', 'eur')).toBe('eur');
  });

  it("uses the selected country's currency when none is chosen", async () => {
    expect(await resolveProfileCurrencyId('us', null)).toBe('usd');
  });

  it('defaults to INR when neither country nor currency is set', async () => {
    expect(await resolveProfileCurrencyId(null, null)).toBe('inr');
  });

  it('leaves currency unchanged when the save does not touch it', async () => {
    expect(await resolveProfileCurrencyId(undefined, undefined)).toBeUndefined();
  });

  it('accepts null for empty profile fields', () => {
    expect(() =>
      updateProfileSchema.parse({ firstName: 'A', lastName: null, countryId: null, currencyId: null }),
    ).not.toThrow();
  });
});
