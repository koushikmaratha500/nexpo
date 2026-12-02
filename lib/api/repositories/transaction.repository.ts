import { prisma } from '@/lib/prisma';
import { normalizeTransactionDateForStorage } from '@/lib/transactions/transaction-date';
import { Transaction, Prisma } from '@prisma/client';
import { AuditAction } from '@prisma/client';
import {
  buildTransactionDateDayFilter,
  resolveTransactionListDayBounds,
} from '@/lib/transactions/list-period-filter';

export interface TransactionQueryParams {
  userId?: string;
  /** Admin dossier: ledger rows owned by, created by, or split-involving this user */
  adminUserId?: string;
  groupId?: string | null;
  type?: 'DEBIT' | 'CREDIT';
  types?: ('DEBIT' | 'CREDIT')[];
  categoryId?: string;
  category?: string;
  startDate?: Date;
  endDate?: Date;
  /** Half-open upper bound: transactionDate < endExclusive */
  endExclusive?: Date;
  /** Calendar half-open bounds in app timezone (preferred for list APIs). */
  startDay?: string;
  endDay?: string;
  endDayExclusive?: string;
  search?: string;
  page?: number;
  pageSize?: number;
}

export class TransactionRepository {
  static async findById(id: string, userId?: string, personalOnly = false): Promise<Transaction | null> {
    return prisma.transaction.findFirst({
      where: {
        id,
        status: { not: 'D' },
        ...(userId && { userId }),
        ...(personalOnly ? { groupId: null } : {}),
      },
      include: { category: true, currency: true, paymentType: true, budgetDepositType: true, budgetType: true },
    });
  }

  /** Personal + group rows an admin should see on the user dossier. */
  static adminUserLedgerScope(userId: string): Prisma.TransactionWhereInput {
    return {
      OR: [
        { userId },
        { createdByUserId: userId },
        { splits: { some: { userId } } },
      ],
    };
  }

  static buildListWhere(params: TransactionQueryParams): Prisma.TransactionWhereInput {
    const {
      userId,
      adminUserId,
      groupId,
      type,
      types,
      categoryId,
      category,
      startDate,
      endDate,
      endExclusive,
      startDay,
      endDay,
      endDayExclusive,
      search,
    } = params;

    const andParts: Prisma.TransactionWhereInput[] = [{ status: { not: 'D' } }];

    if (adminUserId) {
      andParts.push(this.adminUserLedgerScope(adminUserId));
    } else {
      if (userId) andParts.push({ userId });
      if (groupId !== undefined) andParts.push({ groupId });
    }

    if (types?.length) {
      andParts.push({ type: { in: types } });
    } else if (type) {
      andParts.push({ type });
    }

    if (categoryId) {
      andParts.push({ categoryId });
    }

    if (category) {
      andParts.push({
        budgetDepositType: {
          name: { equals: category, mode: 'insensitive' },
        },
      });
    }

    const { startDay: fromDay, endDay: thruDay } = resolveTransactionListDayBounds({
      startDay,
      endDay,
      endDayExclusive,
      startDate,
      endExclusive,
    });
    const dayFilter = buildTransactionDateDayFilter(fromDay, thruDay);
    if (dayFilter) {
      andParts.push(dayFilter);
    } else if (startDate || endDate || endExclusive) {
      const transactionDate: Prisma.DateTimeFilter = {};
      if (startDate) {
        transactionDate.gte = startDate;
      }
      if (endExclusive) {
        transactionDate.lt = endExclusive;
      } else if (endDate) {
        transactionDate.lte = endDate;
      }
      andParts.push({ transactionDate });
    }

    const q = search?.trim();
    if (q) {
      andParts.push({
        OR: [
          { title: { contains: q, mode: 'insensitive' } },
          { merchant: { contains: q, mode: 'insensitive' } },
          { description: { contains: q, mode: 'insensitive' } },
          { category: { name: { contains: q, mode: 'insensitive' } } },
          { budgetDepositType: { name: { contains: q, mode: 'insensitive' } } },
        ],
      });
    }

    if (andParts.length === 1) {
      return andParts[0];
    }
    return { AND: andParts };
  }

  static async findAll(params: TransactionQueryParams) {
    const { page = 1, pageSize = 20 } = params;
    const skip = (page - 1) * pageSize;
    const where = this.buildListWhere(params);

    const [items, total] = await Promise.all([
      prisma.transaction.findMany({
        where,
        skip,
        take: pageSize,
        orderBy: { transactionDate: 'desc' },
        include: { category: true, currency: true, paymentType: true, budgetDepositType: true, budgetType: true },
      }),
      prisma.transaction.count({ where }),
    ]);

    return { items, total };
  }

  static personalWhere(userId: string): Prisma.TransactionWhereInput {
    return { userId, groupId: null, status: { not: 'D' } };
  }

  static async aggregateByType(type: 'DEBIT' | 'CREDIT', where: Prisma.TransactionWhereInput = {}) {
    return prisma.transaction.aggregate({
      where: { status: { not: 'D' }, type, ...where },
      _sum: { amount: true },
    });
  }

  /** Global debit rows (amount + date + user country) for admin dashboard charts. */
  static async findGlobalDebitChartRowsSince(start: Date) {
    return prisma.transaction.findMany({
      where: {
        status: { not: 'D' },
        type: 'DEBIT',
        transactionDate: { gte: start },
      },
      select: {
        amount: true,
        transactionDate: true,
        user: { select: { country: { select: { name: true } } } },
      },
    });
  }

  /** Minimal personal rows for ledger total computation (all-time or ranged). */
  static async findPersonalLedgerRows(
    userId: string,
    range?: { start?: Date; endExclusive?: Date },
  ) {
    const dateFilter =
      range?.start || range?.endExclusive
        ? {
            ...(range.start ? { gte: range.start } : {}),
            ...(range.endExclusive ? { lt: range.endExclusive } : {}),
          }
        : undefined;

    return prisma.transaction.findMany({
      where: {
        ...this.personalWhere(userId),
        ...(dateFilter ? { transactionDate: dateFilter } : {}),
      },
      select: {
        amount: true,
        type: true,
        category: { select: { name: true, type: true } },
      },
    });
  }

  /** Debit/Credit sums for a list filter, computed in the DB (the ledger classifies by type only). */
  static async sumByTypeForWhere(where: Prisma.TransactionWhereInput) {
    const rows = await prisma.transaction.groupBy({ by: ['type'], where, _sum: { amount: true } });
    const sum = (type: 'DEBIT' | 'CREDIT') =>
      Number(rows.find((row) => row.type === type)?._sum.amount ?? 0);
    return { totalDebit: sum('DEBIT'), totalCredit: sum('CREDIT') };
  }

  /** Personal ledger rows in a calendar date range (single query for dashboard/report slices). */
  static async findPersonalInDateRange(userId: string, start: Date, end: Date) {
    return prisma.transaction.findMany({
      where: {
        ...this.personalWhere(userId),
        transactionDate: { gte: start, lte: end },
      },
      orderBy: { transactionDate: 'desc' },
      include: {
        category: true,
        currency: true,
        paymentType: true,
        budgetDepositType: true,
        budgetType: true,
      },
    });
  }

  static async countByType(type: 'DEBIT' | 'CREDIT', where: Prisma.TransactionWhereInput = {}) {
    return prisma.transaction.count({
      where: { status: { not: 'D' }, type, ...where },
    });
  }

  static async countPersonalByUser(userId: string): Promise<number> {
    return prisma.transaction.count({
      where: { userId, groupId: null, status: { not: 'D' } },
    });
  }

  static async findRecentForUser(userId: string, take = 5) {
    return prisma.transaction.findMany({
      where: this.personalWhere(userId),
      orderBy: { transactionDate: 'desc' },
      take,
      include: {
        category: true,
        currency: true,
        paymentType: true,
        budgetDepositType: true,
      },
    });
  }

  static async findForUserReport(params: {
    userId: string;
    types: ('DEBIT' | 'CREDIT')[];
    categoryId?: string;
    startDate?: Date;
    endDate?: Date;
  }) {
    const where: Prisma.TransactionWhereInput = {
      userId: params.userId,
      groupId: null,
      status: { not: 'D' },
      type: { in: params.types },
      ...(params.categoryId && { categoryId: params.categoryId }),
    };

    if (params.startDate || params.endDate) {
      where.transactionDate = {};
      if (params.startDate) where.transactionDate.gte = params.startDate;
      if (params.endDate) where.transactionDate.lte = params.endDate;
    }

    return prisma.transaction.findMany({
      where,
      orderBy: { transactionDate: 'desc' },
      include: { category: true, currency: true, budgetDepositType: true },
    });
  }

  static async findRecentByType(type: 'DEBIT' | 'CREDIT', take = 5, where: Prisma.TransactionWhereInput = {}) {
    return prisma.transaction.findMany({
      where: { status: { not: 'D' }, type, ...where },
      orderBy: { transactionDate: 'desc' },
      take,
      include: { user: true, category: true, currency: true },
    });
  }

  /** Latest personal/global ledger rows across debit and credit (by transaction date). */
  static async findRecentGlobalLedger(limit = 5) {
    const poolSize = Math.max(limit, 5);
    const [debits, credits] = await Promise.all([
      this.findRecentByType('DEBIT', poolSize),
      this.findRecentByType('CREDIT', poolSize),
    ]);
    return [...debits, ...credits]
      .sort((a, b) => b.transactionDate.getTime() - a.transactionDate.getTime())
      .slice(0, limit);
  }

  static async findByClientRequestId(userId: string, clientRequestId: string) {
    return prisma.transaction.findUnique({
      where: { userId_clientRequestId: { userId, clientRequestId } },
      include: { category: true, currency: true, paymentType: true, budgetDepositType: true, budgetType: true },
    });
  }

  static isUniqueViolation(error: unknown) {
    return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
  }

  static async create(data: Prisma.TransactionUncheckedCreateInput): Promise<Transaction> {
    return prisma.transaction.create({
      data: {
        ...data,
        status: 'A',
      },
      include: { category: true, currency: true, paymentType: true, budgetDepositType: true, budgetType: true },
    });
  }

  static async update(id: string, data: Prisma.TransactionUncheckedUpdateInput): Promise<Transaction> {
    return prisma.transaction.update({
      where: { id },
      data,
      include: { category: true, currency: true, paymentType: true, budgetDepositType: true, budgetType: true },
    });
  }

  static async softDelete(id: string): Promise<Transaction> {
    return prisma.transaction.update({
      where: { id },
      data: { status: 'D' },
    });
  }

  static async createAudit(data: Prisma.TransactionAuditUncheckedCreateInput) {
    return prisma.transactionAudit.create({ data });
  }

  /* ------------------------- Recurring transactions ------------------------- */

  static async findRecurring(userId: string) {
    return prisma.transaction.findMany({
      where: { userId, groupId: null, isRecurring: true, status: { not: 'D' } },
      orderBy: { transactionDate: 'asc' },
      include: { category: true, currency: true, paymentType: true, budgetDepositType: true, budgetType: true },
    });
  }

  static async findRecurringAction(transactionId: string, dueDate: Date) {
    return prisma.recurringTransactionAction.findFirst({
      where: { transactionId, dueDate },
    });
  }

  static async findRecurringActions(userId: string) {
    return prisma.recurringTransactionAction.findMany({
      where: { userId, action: 'APPROVED' },
      select: { transactionId: true, dueDate: true },
    });
  }

  static async createRecurringAction(data: Prisma.RecurringTransactionActionUncheckedCreateInput) {
    return prisma.recurringTransactionAction.create({ data });
  }

  /**
   * Converts a batch of recurring occurrences into real (one-time) transactions.
   * Runs atomically: creates each new transaction + records its approval action.
   * Already-approved occurrences are skipped idempotently.
   */
  static async approveRecurringBatch(
    userId: string,
    items: { transactionId: string; dueDate: Date }[],
    meta: { ip?: string; ua?: string } = {}
  ) {
    return prisma.$transaction(async (tx) => {
      const created: Transaction[] = [];
      const skipped: string[] = [];

      for (const item of items) {
        const source = await tx.transaction.findFirst({
          where: {
            id: item.transactionId,
            userId,
            isRecurring: true,
            status: { not: 'D' },
          },
          include: {
            category: true,
            currency: true,
            paymentType: true,
            budgetDepositType: true,
            budgetType: true,
          },
        });

        if (!source) continue;

        // Start of the due day in the app timezone (setHours would use the server's UTC day).
        const dueDate = normalizeTransactionDateForStorage(new Date(item.dueDate));

        // Match the whole day: older rows were stored at UTC midnight instead of IST midnight.
        const existing = await tx.recurringTransactionAction.findFirst({
          where: {
            transactionId: source.id,
            dueDate: { gte: dueDate, lt: new Date(dueDate.getTime() + 24 * 60 * 60 * 1000) },
          },
        });
        if (existing) {
          skipped.push(source.id);
          continue;
        }

        const txn = await tx.transaction.create({
          data: {
            userId,
            type: source.type,
            categoryId: source.categoryId,
            currencyId: source.currencyId,
            paymentTypeId: source.paymentTypeId,
            budgetDepositTypeId: source.budgetDepositTypeId,
            budgetTypeId: source.budgetTypeId,
            title: source.title,
            description: source.description,
            amount: source.amount,
            transactionDate: dueDate,
            notes: source.notes,
            merchant: source.merchant,
            status: 'A',
            isRecurring: false,
          },
        });

        await tx.recurringTransactionAction.create({
          data: {
            userId,
            transactionId: source.id,
            dueDate,
            action: 'APPROVED',
          },
        });

        const auditNewValue = JSON.parse(JSON.stringify(txn));
        await tx.transactionAudit.create({
          data: {
            transactionId: txn.id,
            action: AuditAction.CREATE,
            newValue: { ...auditNewValue, sourceRecurringId: source.id },
            ipAddress: meta.ip || null,
            userAgent: meta.ua || null,
          },
        });

        created.push(txn);
      }

      return { created, skipped };
    });
  }

  /* ----------------------------- Bulk import ----------------------------- */

  /**
   * Bulk-creates transactions from validated import rows inside a single
   * transaction, writing an audit trail for each created record.
   */
  static async bulkCreateTransactions(
    userId: string,
    rows: { data: Prisma.TransactionUncheckedCreateInput; meta?: { ip?: string; ua?: string } }[]
  ) {
    return prisma.$transaction(async (tx) => {
      const created: Transaction[] = [];
      for (const row of rows) {
        const txn = await tx.transaction.create({
          data: {
            ...row.data,
            userId,
            status: 'A',
          },
        });
        await tx.transactionAudit.create({
          data: {
            transactionId: txn.id,
            action: AuditAction.CREATE,
            newValue: JSON.parse(JSON.stringify(txn)),
            ipAddress: row.meta?.ip || null,
            userAgent: row.meta?.ua || null,
          },
        });
        created.push(txn);
      }
      return created;
    });
  }

  static async findDistinctMonths(userId: string): Promise<string[]> {
    const rows = await prisma.transaction.findMany({
      where: { userId, groupId: null, status: { not: 'D' } },
      select: { transactionDate: true },
    });
    const months = new Set<string>();
    for (const row of rows) {
      const d = row.transactionDate;
      months.add(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
    }
    return [...months].sort();
  }

  static serializeAmount(t: Record<string, unknown>) {
    const amount = t.amount;
    return typeof amount === 'object' && amount !== null ? Number(amount) : amount;
  }

  static serializeItems(items: Record<string, unknown>[]) {
    return items.map((t) => ({
      ...t,
      amount: this.serializeAmount(t),
    }));
  }
}
