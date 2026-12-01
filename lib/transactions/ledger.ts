export type LedgerTransactionType = 'DEBIT' | 'CREDIT';

export type LedgerTransactionLike = {
  type: LedgerTransactionType | string;
  category?: string;
  categoryType?: LedgerTransactionType | string | null;
};

// The stored transaction type is the source of truth. Category name/type must never
// reclassify a row, or totals drift after a user edits Debit <-> Credit.
export function isLedgerIncomeTransaction(t: LedgerTransactionLike): boolean {
  return String(t.type).toUpperCase() === 'CREDIT';
}

export function isLedgerExpenseTransaction(t: LedgerTransactionLike): boolean {
  return String(t.type).toUpperCase() === 'DEBIT';
}

export function parseTransactionAmount(amount: unknown): number {
  if (amount == null) return 0;
  if (typeof amount === 'number') return Number.isFinite(amount) ? amount : 0;
  if (typeof amount === 'string') {
    const parsed = parseFloat(amount.replace(/,/g, ''));
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (typeof amount === 'object') {
    const maybeDecimal = amount as { toString?: () => string; valueOf?: () => number };
    if (typeof maybeDecimal.valueOf === 'function') {
      const coerced = Number(maybeDecimal.valueOf());
      if (Number.isFinite(coerced)) return coerced;
    }
    if (typeof maybeDecimal.toString === 'function') {
      const parsed = parseFloat(maybeDecimal.toString().replace(/,/g, ''));
      return Number.isFinite(parsed) ? parsed : 0;
    }
  }
  const fallback = Number(amount);
  return Number.isFinite(fallback) ? fallback : 0;
}
