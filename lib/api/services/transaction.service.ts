import { TransactionRepository } from '../repositories/transaction.repository';
import { invalidateUserDashboardCache } from './dashboard-cache.service';
import { invalidateAdminDashboardCache } from './admin-dashboard-cache.service';
import { recurringDueKey, resolveRecurringSchedule } from '@/lib/transactions/recurring-schedule';
import { RecurringReminderService } from './recurring-reminder.service';
import { MetaResolutionService } from './meta-resolution.service';
import { PlanService } from './plan.service';
import { AuditAction, Prisma } from '@prisma/client';
import { createTransactionSchema } from '../dtos/transaction.dto';
import type { z } from 'zod';

type CreateTransactionData = z.infer<typeof createTransactionSchema>;

type TransactionData = CreateTransactionData & {
  expenseDate?: string | Date;
  date?: string | Date;
  receiptUrl?: string | null;
  receiptFileName?: string | null;
  receiptMimeType?: string | null;
  receiptSize?: number | null;
  categoryName?: string | null;
  depositType?: string | null;
};

interface TransactionMeta {
  ip?: string;
  ua?: string;
}

function normalizeText(value: string | null | undefined): string | null {
  if (value == null) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export class TransactionService {
  static async createTransaction(userId: string, data: TransactionData, meta: TransactionMeta = {}) {
    // A retry of a create that already landed (slow network, double tap) returns that row instead of a copy.
    const clientRequestId = data.clientRequestId || null;
    if (clientRequestId) {
      const existing = await TransactionRepository.findByClientRequestId(userId, clientRequestId);
      if (existing) return existing;
    }

    await PlanService.assertCanCreatePersonalTransactions(userId, 1);
    const resolved = await MetaResolutionService.resolveForTransaction(data);

    const title = normalizeText(data.title) || normalizeText(data.merchant) || 'Transaction';
    const merchant = normalizeText(data.merchant);

    let transaction;
    try {
      transaction = await TransactionRepository.create({
        userId,
        clientRequestId,
        // The user's Debit/Credit choice wins; the category never overrides it.
        type: data.type,
        categoryId: resolved.categoryId,
        currencyId: resolved.currencyId,
        paymentTypeId: resolved.paymentTypeId,
        budgetDepositTypeId: resolved.budgetDepositTypeId,
        budgetTypeId: resolved.budgetTypeId,
        title,
        description: data.description ?? merchant,
        amount: data.amount,
        transactionDate: data.transactionDate || data.expenseDate || data.date,
        notes: data.notes || null,
        documentUrl: data.documentUrl || data.receiptUrl || null,
        documentFileName: data.documentFileName || data.receiptFileName || null,
        documentMimeType: data.documentMimeType || data.receiptMimeType || null,
        documentSize: data.documentSize || data.receiptSize || null,
        merchant,
        isRecurring: data.isRecurring ?? false,
        recurringDay: data.isRecurring ? data.recurringDay ?? null : null,
      });
    } catch (error) {
      // Two copies of the same request raced: the other one won, so return its row.
      if (clientRequestId && TransactionRepository.isUniqueViolation(error)) {
        const existing = await TransactionRepository.findByClientRequestId(userId, clientRequestId);
        if (existing) return existing;
      }
      throw error;
    }

    await TransactionRepository.createAudit({
      transactionId: transaction.id,
      action: AuditAction.CREATE,
      newValue: JSON.parse(JSON.stringify(transaction)),
      ipAddress: meta.ip || null,
      userAgent: meta.ua || null,
    });

    if (transaction.isRecurring) await RecurringReminderService.sync(userId, transaction);

    await invalidateUserDashboardCache(userId);
    await invalidateAdminDashboardCache();
    return transaction;
  }

  static async getTransactions(params: {
    userId?: string;
    adminUserId?: string;
    groupId?: string | null;
    type?: 'DEBIT' | 'CREDIT';
    categoryId?: string;
    category?: string;
    startDate?: Date;
    endDate?: Date;
    endExclusive?: Date;
    startDay?: string;
    endDay?: string;
    endDayExclusive?: string;
    search?: string;
    page?: number;
    pageSize?: number;
    includeTotals?: boolean;
  }) {
    if (!params.includeTotals) {
      return TransactionRepository.findAll(params);
    }

    const [result, totals] = await Promise.all([
      TransactionRepository.findAll(params),
      TransactionRepository.sumByTypeForWhere(TransactionRepository.buildListWhere(params)),
    ]);
    return { ...result, ...totals };
  }

  static async getTransactionById(id: string, userId?: string) {
    const transaction = await TransactionRepository.findById(id, userId, true);
    if (!transaction) {
      throw new Error('Transaction not found');
    }
    return transaction;
  }

  static async updateTransaction(id: string, userId: string, data: Partial<TransactionData>, meta: TransactionMeta = {}) {
    await PlanService.assertWritesAllowed(userId);
    const original = await TransactionRepository.findById(id, userId, true);
    if (!original) {
      throw new Error('Transaction not found or unauthorized');
    }

    const resolved = await MetaResolutionService.resolveForTransaction({
      ...data,
      type: data.type ?? original.type,
    });
    const updatePayload: Prisma.TransactionUncheckedUpdateInput = {};

    if (data.type !== undefined) updatePayload.type = data.type;
    if (data.amount !== undefined) updatePayload.amount = data.amount;
    if (data.transactionDate !== undefined) updatePayload.transactionDate = data.transactionDate;
    if (data.notes !== undefined) updatePayload.notes = data.notes;
    if (data.description !== undefined) updatePayload.description = data.description;
    if (data.documentUrl !== undefined) updatePayload.documentUrl = data.documentUrl;
    if (data.documentFileName !== undefined) updatePayload.documentFileName = data.documentFileName;
    if (data.documentMimeType !== undefined) updatePayload.documentMimeType = data.documentMimeType;
    if (data.documentSize !== undefined) updatePayload.documentSize = data.documentSize;

    if (data.title !== undefined) {
      updatePayload.title = normalizeText(data.title) || normalizeText(data.merchant) || original.title;
    }
    if (data.merchant !== undefined) {
      updatePayload.merchant = normalizeText(data.merchant);
    }

    if (resolved.categoryId) updatePayload.categoryId = resolved.categoryId;
    if (resolved.currencyId) updatePayload.currencyId = resolved.currencyId;
    if (resolved.paymentTypeId) updatePayload.paymentTypeId = resolved.paymentTypeId;
    if (resolved.budgetDepositTypeId) updatePayload.budgetDepositTypeId = resolved.budgetDepositTypeId;
    if (resolved.budgetTypeId) updatePayload.budgetTypeId = resolved.budgetTypeId;

    if (data.isRecurring !== undefined) {
      updatePayload.isRecurring = data.isRecurring;
      updatePayload.recurringDay = data.isRecurring ? data.recurringDay ?? null : null;
    } else if (data.recurringDay !== undefined) {
      updatePayload.recurringDay = data.recurringDay;
    }

    const updated = await TransactionRepository.update(id, updatePayload);

    await TransactionRepository.createAudit({
      transactionId: id,
      action: AuditAction.UPDATE,
      oldValue: JSON.parse(JSON.stringify(original)),
      newValue: JSON.parse(JSON.stringify(updated)),
      ipAddress: meta.ip || null,
      userAgent: meta.ua || null,
    });

    if (original.isRecurring || updated.isRecurring) await RecurringReminderService.sync(userId, updated);

    await invalidateUserDashboardCache(userId);
    await invalidateAdminDashboardCache();
    return updated;
  }

  static async deleteTransaction(id: string, userId: string, meta: TransactionMeta = {}) {
    await PlanService.assertWritesAllowed(userId);
    const original = await TransactionRepository.findById(id, userId, true);
    if (!original) {
      throw new Error('Transaction not found or unauthorized');
    }

    await TransactionRepository.softDelete(id);
    if (original.isRecurring) await RecurringReminderService.sync(userId, { ...original, status: 'D' });

    await TransactionRepository.createAudit({
      transactionId: id,
      action: AuditAction.DELETE,
      oldValue: JSON.parse(JSON.stringify(original)),
      ipAddress: meta.ip || null,
      userAgent: meta.ua || null,
    });

    await invalidateUserDashboardCache(userId);
    await invalidateAdminDashboardCache();
    return { success: true };
  }

  /* --------------------------- Recurring support --------------------------- */

  /**
   * Returns the recurring occurrences that are currently pending approval for
   * the user. A recurring transaction surfaces on the single-month window that
   * starts 2 days before that month's due date and runs until 2 days before the
   * next month's due date. Occurrences already approved are excluded.
   */
  static async getPendingRecurring(userId: string) {
    const recurring = await TransactionRepository.findRecurring(userId);
    if (recurring.length === 0) return [];

    const approvedActions = await TransactionRepository.findRecurringActions(userId);
    const approvedKeys = new Set(approvedActions.map((a) => `${a.transactionId}:${recurringDueKey(a.dueDate)}`));

    const pending: Array<Record<string, unknown>> = [];

    for (const txn of recurring) {
      // Computed in the app timezone so a UTC server doesn't shift the month (it used to show
      // a new recurring expense in the same month it was added).
      const { activeDue, recurringDay } = resolveRecurringSchedule(txn.transactionDate, txn.recurringDay);
      if (!activeDue) continue;
      if (approvedKeys.has(`${txn.id}:${recurringDueKey(activeDue)}`)) continue;

      pending.push({
        transactionId: txn.id,
        dueDate: activeDue,
        type: txn.type,
        title: txn.title,
        merchant: txn.merchant || null,
        category: txn.category?.name || txn.category?.code || null,
        amount: TransactionRepository.serializeAmount(txn as unknown as Record<string, unknown>),
        currency: txn.currency?.code || 'INR',
        paymentType: txn.paymentType?.name || null,
        notes: txn.notes || null,
        recurringDay,
      });
    }

    return pending;
  }

  /**
   * Approves the given recurring occurrences, converting each into a real
   * one-time ledger transaction dated on its occurrence due date. Already
   * approved occurrences are skipped.
   */
  static async approveRecurring(
    userId: string,
    items: { transactionId: string; dueDate: Date }[],
    _meta: TransactionMeta = {}
  ) {
    await PlanService.assertCanCreatePersonalTransactions(userId, items.length);
    const normalized = items.map((item) => ({
      transactionId: item.transactionId,
      dueDate: new Date(item.dueDate),
    }));

    const result = await TransactionRepository.approveRecurringBatch(userId, normalized, _meta);
    if (result.created.length > 0) {
      await invalidateUserDashboardCache(userId);
      await invalidateAdminDashboardCache();
    }
    return result;
  }
}
