'use client';

import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import Link from 'next/link';
import { useTransactionStore, type TransactionType, type Transaction } from '@/store/transactionStore';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Modal } from '@/components/ui/Modal';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/Table';
import { TablePagination } from '@/components/ui/TablePagination';
import {
  useForm,
  useWatch,
  type UseFormRegister,
  type UseFormWatch,
  type FieldError,
  type UseFormRegisterReturn,
  type FieldErrors,
} from 'react-hook-form';
import { useToast } from '@/hooks/useToast';
import { dateToInputFormat, formatDate } from '@/lib/date';
import { firstRecurringDueDate } from '@/lib/transactions/recurring-schedule';
import axios from 'axios';
import {
  DocumentUploader,
  RecurringApprovalPanel,
  ImportExpensesModal,
  TransactionBrowseToolbar,
  TransactionCalendarGrid,
} from '@/components/features/transactions';
import { useTransactionBrowse } from '@/hooks/useTransactionBrowse';
import { PersonalTransactionActionsMenu } from '@/components/features/transactions/PersonalTransactionActionsMenu';
import { TransactionDetailModal } from '@/components/features/transactions/TransactionDetailModal';
import type { ReceiptExtraction } from '@/lib/ai/types';
import { fileForOcrUpload, isOcrSupportedImageFile } from '@/lib/files/receiptImage';
import { useAuth } from '@/components/auth/AuthContext';
import { DEFAULT_CURRENCY_CODE, resolvePreferredCurrencyCode } from '@/lib/currency/preferredCurrency';
import { getClientApiErrorMessage } from '@/lib/api/utils/clientApiError';

interface CategoryOption {
  id: string;
  name: string;
  type?: 'DEBIT' | 'CREDIT';
}

interface TransactionFormInput {
  type: 'DEBIT' | 'CREDIT';
  title: string;
  merchant: string;
  category: string;
  amount: string;
  date: string;
  currency: string;
  paymentType: string;
  notes: string;
  depositType: string;
  isRecurring: boolean;
  recurringDay: string;
}

interface PaymentTypeOption {
  id: string;
  name: string;
}

interface CurrencyOption {
  id: string;
  code: string;
  symbol: string;
}

interface SelectOption {
  id: string;
  name?: string;
  code?: string;
}

const inputClassName =
  'w-full px-4 py-2.5 bg-surface-container-low border border-outline-variant rounded-lg text-body-md focus:outline-none focus:border-primary transition-all text-on-surface';

/* ---------- Reusable Segmented Type Selector (no default selection) ---------- */
function TypeSelector({
  register,
  watch,
  error,
}: {
  register: UseFormRegister<TransactionFormInput>;
  watch: UseFormWatch<TransactionFormInput>;
  error?: FieldError;
}) {
  const selectedType = watch('type');

  return (
    <div>
      <span className="font-label-md text-label-md text-on-surface font-bold uppercase tracking-wide block mb-2">
        Transaction Type <span className="text-error">*</span>
      </span>
      <div className="grid grid-cols-2 gap-3">
        <label
          className={`relative flex flex-col items-center gap-1 py-4 rounded-xl border-2 transition-all duration-200 cursor-pointer select-none ${
            selectedType === 'DEBIT'
              ? 'border-error bg-error-container/15 shadow-sm'
              : 'border-outline-variant bg-surface-container-low hover:border-outline hover:bg-surface-container'
          }`}
        >
          <input
            type="radio"
            value="DEBIT"
            {...register('type', { required: 'Please select a transaction type' })}
            className="sr-only"
          />
          <span
            className={`material-symbols-outlined text-[28px] transition-colors duration-200 ${
              selectedType === 'DEBIT' ? 'text-error' : 'text-on-surface-variant'
            }`}
          >
            south_west
          </span>
          <span
            className={`font-title-md text-title-md font-bold transition-colors duration-200 ${
              selectedType === 'DEBIT' ? 'text-error' : 'text-on-surface'
            }`}
          >
            Debit
          </span>
          <span className="font-label-md text-label-md text-on-surface-variant">Money Out</span>
          {selectedType === 'DEBIT' && (
            <span className="absolute top-2 right-2 w-5 h-5 rounded-full bg-error text-on-error flex items-center justify-center animate-in zoom-in-75 duration-150">
              <span className="material-symbols-outlined text-[12px]">check</span>
            </span>
          )}
        </label>

        <label
          className={`relative flex flex-col items-center gap-1 py-4 rounded-xl border-2 transition-all duration-200 cursor-pointer select-none ${
            selectedType === 'CREDIT'
              ? 'border-secondary bg-secondary-container/15 shadow-sm'
              : 'border-outline-variant bg-surface-container-low hover:border-outline hover:bg-surface-container'
          }`}
        >
          <input
            type="radio"
            value="CREDIT"
            {...register('type', { required: 'Please select a transaction type' })}
            className="sr-only"
          />
          <span
            className={`material-symbols-outlined text-[28px] transition-colors duration-200 ${
              selectedType === 'CREDIT' ? 'text-secondary' : 'text-on-surface-variant'
            }`}
          >
            north_east
          </span>
          <span
            className={`font-title-md text-title-md font-bold transition-colors duration-200 ${
              selectedType === 'CREDIT' ? 'text-secondary' : 'text-on-surface'
            }`}
          >
            Credit
          </span>
          <span className="font-label-md text-label-md text-on-surface-variant">Money In</span>
          {selectedType === 'CREDIT' && (
            <span className="absolute top-2 right-2 w-5 h-5 rounded-full bg-secondary text-on-secondary flex items-center justify-center animate-in zoom-in-75 duration-150">
              <span className="material-symbols-outlined text-[12px]">check</span>
            </span>
          )}
        </label>
      </div>
      {error && (
        <p className="text-xs text-red-500 mt-2 flex items-center gap-1 animate-in fade-in slide-in-from-top-1">
          <span className="material-symbols-outlined text-xs">error</span>
          {error.message}
        </p>
      )}
    </div>
  );
}

/* ---------- Reusable Form Field wrapper ---------- */
function FormField({
  label,
  required,
  error,
  children,
  className = '',
}: {
  label: string;
  required?: boolean;
  error?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      <label className="font-label-md text-label-md text-on-surface font-bold uppercase tracking-wide">
        {label} {required && <span className="text-error">*</span>}
      </label>
      {children}
      {error && (
        <span className="text-error text-xs font-semibold mt-1 flex items-center gap-1 animate-in slide-in-from-top-1">
          <span className="material-symbols-outlined text-xs">error</span>
          {error}
        </span>
      )}
    </div>
  );
}

/* ---------- Reusable Deposit Method Selector (Credit only, DB-driven) ---------- */
function DepositTypeSelector({
  register,
  watch,
  options,
}: {
  register: UseFormRegister<TransactionFormInput>;
  watch: UseFormWatch<TransactionFormInput>;
  options: PaymentTypeOption[];
}) {
  const selected = watch('depositType');

  return (
    <div>
      <span className="font-label-md text-label-md text-on-surface font-bold uppercase tracking-wide block mb-2">
        Deposit Method
      </span>
      {options.length > 0 ? (
        <div className="grid grid-cols-2 gap-3">
          {options.map((opt) => (
            <label
              key={opt.id}
              className={`flex items-center justify-center gap-2 py-3 rounded-lg border-2 cursor-pointer select-none transition-all duration-200 ${
                selected === opt.name
                  ? 'border-secondary bg-secondary-container/15 text-secondary shadow-sm'
                  : 'border-outline-variant bg-surface-container-low hover:border-outline hover:bg-surface-container text-on-surface-variant'
              }`}
            >
              <input
                type="radio"
                value={opt.name}
                {...register('depositType', { required: 'Deposit method is required' })}
                className="sr-only"
              />
              <span className="material-symbols-outlined text-[18px]">
                {opt.name.toLowerCase() === 'cash' ? 'payments' : 'account_balance'}
              </span>
              <span className="font-body-md text-body-md font-semibold">{opt.name}</span>
            </label>
          ))}
        </div>
      ) : (
        <p className="text-sm text-on-surface-variant italic">No active deposit methods available.</p>
      )}
    </div>
  );
}

/* ---------- Reusable Select Field ---------- */
function SelectField({
  register,
  error,
  label,
  required,
  options,
  placeholder,
  valueKey = 'name',
  labelKey = 'name',
  className = '',
}: {
  register: UseFormRegisterReturn;
  error?: string;
  label: string;
  required?: boolean;
  options: SelectOption[];
  placeholder: string;
  valueKey?: keyof SelectOption;
  labelKey?: keyof SelectOption;
  className?: string;
}) {
  return (
    <FormField label={label} required={required} error={error} className={className}>
      <div className="relative">
        <select
          {...register}
          className={`${inputClassName} appearance-none pr-10`}
        >
          <option value="">{placeholder}</option>
          {options.map((opt) => (
            <option key={opt.id} value={opt[valueKey]}>{opt[labelKey]}</option>
          ))}
        </select>
        <span className="material-symbols-outlined absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none text-on-surface-variant text-sm">expand_more</span>
      </div>
    </FormField>
  );
}

/* ---------- Reusable Recurring toggle ---------- */
function RecurringToggle({
  register,
  watch,
  error,
}: {
  register: UseFormRegister<TransactionFormInput>;
  watch: UseFormWatch<TransactionFormInput>;
  error?: FieldError;
}) {
  const isRecurring = watch('isRecurring');
  const recurringDay = watch('recurringDay');
  const firstDue = firstRecurringDueDate(watch('date'), Number(recurringDay));

  return (
    <div className="flex flex-col gap-1.5">
      <span className="font-label-md text-label-md text-on-surface font-bold uppercase tracking-wide block mb-1">
        Recurring
      </span>
      <label
        className={`flex items-center gap-3 px-4 py-3 rounded-xl border-2 cursor-pointer select-none transition-all duration-200 ${
          isRecurring
            ? 'border-tertiary bg-tertiary-container/15'
            : 'border-outline-variant bg-surface-container-low hover:border-outline hover:bg-surface-container'
        }`}
      >
        <input type="checkbox" {...register('isRecurring')} className="sr-only" />
        <span
          className={`w-10 h-6 shrink-0 rounded-full transition-colors duration-200 ${
            isRecurring ? 'bg-tertiary' : 'bg-outline-variant'
          }`}
          title={isRecurring ? 'Recurring enabled' : 'Recurring disabled'}
        >
          <span
            className={`block w-5 h-5 rounded-full bg-white shadow transition-transform duration-200 ${
              isRecurring ? 'translate-x-5' : 'translate-x-0.5'
            }`}
          />
        </span>
        <span className="flex flex-col">
          <span className="font-body-md text-body-md text-on-surface font-semibold">
            {isRecurring ? 'Recurring expense' : 'One-time expense'}
          </span>
          <span className="font-label-md text-label-md text-on-surface-variant">
            {isRecurring
              ? 'This expense will be surfaced every month for approval.'
              : 'Mark as recurring to have the system remind you every month.'}
          </span>
        </span>
      </label>

      {isRecurring && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 animate-in fade-in slide-in-from-top-1 duration-200">
          <div className="flex flex-col gap-1.5">
            <label className="font-label-md text-label-md text-on-surface font-bold uppercase tracking-wide">
              Recurring day of month <span className="text-error">*</span>
            </label>
            <input
              type="number"
              min={1}
              max={31}
              onWheel={(e) => e.currentTarget.blur()}
              {...register('recurringDay', {
                required: isRecurring ? 'Recurring day of month is required' : false,
                validate: (v) =>
                  !isRecurring ||
                  (v != null && v !== '' && Number(v) >= 1 && Number(v) <= 31) ||
                  'Day must be between 1 and 31',
                onChange: (e) => {
                  let raw = String(e.target.value).replace(/\D/g, '').slice(0, 2);
                  if (raw === '0') raw = '';
                  if (Number(raw) > 31) raw = '31';
                  if (String(e.target.value) !== raw) e.target.value = raw;
                  return raw;
                },
              })}
              placeholder="Enter a day of the month 1-31"
              className="w-full px-4 py-2.5 bg-surface-container-low border border-outline-variant rounded-lg text-body-md focus:outline-none focus:border-tertiary transition-all text-on-surface"
            />
          </div>
          <div className="flex items-end pb-2">
            <span className="font-label-md text-label-md text-on-surface-variant">
              The system will surface this expense{' '}
              <span className="font-semibold text-tertiary">2 days before</span> the {Number(recurringDay) || '—'}{' '}
              of every month.
            </span>
          </div>
          <p className="sm:col-span-2 flex items-start gap-2 rounded-lg bg-tertiary-container/20 px-3 py-2 font-label-md text-label-md text-on-surface">
            <span className="material-symbols-outlined text-base text-tertiary">info</span>
            <span>
              Starts from next month: this entry is your payment for this month, so the first one to approve
              {firstDue ? (
                <>
                  {' '}is due on <span className="font-semibold">{formatDate(firstDue)}</span>
                </>
              ) : null}
              . A monthly reminder is set for it too.
            </span>
          </p>
        </div>
      )}
      {error && (
        <span className="text-error text-xs font-semibold mt-1 flex items-center gap-1">
          <span className="material-symbols-outlined text-xs">error</span>
          {error.message}
        </span>
      )}
    </div>
  );
}

export default function TransactionsPage() {
  const { addTransaction, updateTransaction, deleteTransaction, recurringItems, recurringLoading, fetchRecurring, approveRecurring } = useTransactionStore();
  const browse = useTransactionBrowse();
  const { user } = useAuth();
  const { addToast } = useToast();
  const [activeFilter, setActiveFilter] = useState<"ALL" | TransactionType>("ALL");
  const [search, setSearch] = useState('');
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [editingTransaction, setEditingTransaction] = useState<Transaction | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // Synchronous guard: state updates land a render later, so a fast double tap would get past `submitting`.
  const busyRef = useRef(false);
  // One key per opened Add form; reused on retries so a slow save never creates a second copy.
  const addRequestIdRef = useRef('');
  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [paymentTypes, setPaymentTypes] = useState<PaymentTypeOption[]>([]);
  const [currencies, setCurrencies] = useState<CurrencyOption[]>([]);
  const [depositTypes, setDepositTypes] = useState<PaymentTypeOption[]>([]);
  const [addFile, setAddFile] = useState<File | null>(null);
  const [editFile, setEditFile] = useState<File | null>(null);
  const [removeExistingDoc, setRemoveExistingDoc] = useState(false);
  const [aiExtracting, setAiExtracting] = useState(false);
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [viewingTransaction, setViewingTransaction] = useState<Transaction | null>(null);

  const preferredCurrencyCode = useMemo(
    () => resolvePreferredCurrencyCode(user?.currencyId, currencies),
    [user?.currencyId, currencies],
  );

  const createAddFormDefaults = useCallback(
    (type: TransactionType = 'DEBIT') => ({
      type,
      title: '',
      merchant: '',
      category: '',
      amount: '',
      date: dateToInputFormat(new Date()),
      currency: preferredCurrencyCode || DEFAULT_CURRENCY_CODE,
      paymentType: '',
      notes: '',
      depositType: 'Account',
      isRecurring: false,
      recurringDay: String(new Date().getDate()),
    }),
    [preferredCurrencyCode],
  );

  const {
    register: registerAdd,
    handleSubmit: handleSubmitAdd,
    reset: resetAdd,
    watch: watchAdd,
    control: controlAdd,
    setValue: setValueAdd,
    formState: { errors: errorsAdd },
  } = useForm<TransactionFormInput>({
    defaultValues: {
      title: '',
      merchant: '',
      category: '',
      amount: '',
      date: dateToInputFormat(new Date()),
      currency: DEFAULT_CURRENCY_CODE,
      paymentType: '',
      notes: '',
      depositType: 'Account',
      isRecurring: false,
      recurringDay: String(new Date().getDate()),
    },
  });

  const {
    register: registerEdit,
    handleSubmit: handleSubmitEdit,
    reset: resetEdit,
    watch: watchEdit,
    control: controlEdit,
    setValue: setValueEdit,
    getValues: getValuesEdit,
    formState: { errors: errorsEdit },
  } = useForm<TransactionFormInput>();

  const selectedAddType = useWatch({ control: controlAdd, name: 'type' });
  const selectedEditType = useWatch({ control: controlEdit, name: 'type' });

  const filterCategoriesForType = useCallback(
    (type?: TransactionType) => {
      if (!type) return categories;
      return categories.filter((c) => {
        if (!c.type) return true;
        return c.type === type;
      });
    },
    [categories],
  );

  const filteredAddCategories = filterCategoriesForType(selectedAddType);
  const filteredEditCategories = filterCategoriesForType(selectedEditType);

  useEffect(() => {
    if (!isEditOpen || !selectedEditType) return;
    const currentCategory = getValuesEdit('category');
    if (!currentCategory) return;
    const allowed = filterCategoriesForType(selectedEditType);
    const stillValid = allowed.some((c) => c.name === currentCategory);
    if (!stillValid) {
      setValueEdit('category', '');
    }
    if (selectedEditType === 'CREDIT') {
      const deposit = getValuesEdit('depositType');
      if (!deposit && depositTypes.length > 0) {
        setValueEdit('depositType', depositTypes[0]?.name || 'Account');
      }
    }
    if (selectedEditType === 'DEBIT') {
      const pay = getValuesEdit('paymentType');
      if (!pay && paymentTypes.length > 0) {
        setValueEdit('paymentType', paymentTypes[0]?.name || '');
      }
    }
  }, [
    selectedEditType,
    isEditOpen,
    depositTypes,
    paymentTypes,
    filterCategoriesForType,
    getValuesEdit,
    setValueEdit,
  ]);

  const metadataFetchedRef = useRef(false);
  const searchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    fetchRecurring();
  }, [fetchRecurring]);

  useEffect(() => {
    browse.setFilters({
      type: activeFilter === 'ALL' ? undefined : activeFilter,
      search,
    });
    browse.setPage(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeFilter]);

  useEffect(() => {
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
    searchDebounceRef.current = setTimeout(() => {
      browse.setFilters({
        type: activeFilter === 'ALL' ? undefined : activeFilter,
        search,
      });
      browse.setPage(1);
    }, 300);
    return () => {
      if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  // Load all metadata (categories, payment types, currencies, deposit types) from DB
  useEffect(() => {
    if (metadataFetchedRef.current) return;
    metadataFetchedRef.current = true;
    const loadMetadata = async () => {
      try {
        const res = await axios.get('/api/user/metadata');
        const data = res.data;
        if (Array.isArray(data.categories)) setCategories(data.categories);
        if (Array.isArray(data.paymentTypes)) setPaymentTypes(data.paymentTypes);
        if (Array.isArray(data.currencies)) setCurrencies(data.currencies);
        if (Array.isArray(data.budgetDepositTypes)) setDepositTypes(data.budgetDepositTypes);
      } catch (err) {
        console.error('Failed to load metadata', err);
        metadataFetchedRef.current = false;
      }
    };
    loadMetadata();
  }, []);

  const handleOpenAdd = () => {
    addRequestIdRef.current = crypto.randomUUID();
    resetAdd(createAddFormDefaults('DEBIT'));
    setAddFile(null);
    setIsAddOpen(true);
  };

  const handleExtractWithAI = async () => {
    if (!addFile || !isOcrSupportedImageFile(addFile)) {
      addToast('AI extraction supports JPG, PNG, or WEBP images only', 'warning');
      return;
    }
    setAiExtracting(true);
    try {
      const fd = new FormData();
      fd.append('file', fileForOcrUpload(addFile));
      fd.append('categories', JSON.stringify(categories.map((c) => c.name)));
      fd.append('paymentTypes', JSON.stringify(paymentTypes.map((p) => p.name)));
      const res = await axios.post('/api/ai/ocr', fd);
      const ex = res.data.extraction as ReceiptExtraction | undefined;
      if (!ex) throw new Error('No extraction returned');
      if (ex.type) setValueAdd('type', ex.type);
      if (ex.title) setValueAdd('title', ex.title);
      if (ex.merchant) setValueAdd('merchant', ex.merchant);
      if (ex.amount != null) setValueAdd('amount', String(ex.amount));
      if (ex.date) setValueAdd('date', ex.date);
      if (ex.currency) setValueAdd('currency', ex.currency);
      const suggestedCategory = ex.category;
      if (suggestedCategory) {
        const match = categories.find(
          (c) => c.name.toLowerCase() === suggestedCategory.toLowerCase()
        );
        setValueAdd('category', match ? match.name : '');
      }
      const suggestedPaymentType = ex.paymentType;
      if (suggestedPaymentType && ex.type !== 'CREDIT') {
        const match = paymentTypes.find(
          (p) => p.name.toLowerCase() === suggestedPaymentType.toLowerCase()
        );
        if (match) setValueAdd('paymentType', match.name);
      }
      addToast('Receipt extracted — review the fields before saving', 'success');
    } catch (err) {
      const message =
        axios.isAxiosError(err) && typeof err.response?.data?.error === 'string'
          ? err.response.data.error
          : 'Could not extract from this receipt';
      addToast(message, 'error');
    } finally {
      setAiExtracting(false);
    }
  };

  // Handle floating FAB ?openAdd=true from customer layout
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('openAdd') === 'true') {
        window.history.replaceState({}, '', window.location.pathname);
        const timer = setTimeout(() => handleOpenAdd(), 0);
        return () => clearTimeout(timer);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const paginatedTransactions = browse.tableItems;
  const totalItems = browse.total;
  const isLoading = browse.isLoading;

  const handleItemsPerPageChange = (n: number) => {
    browse.setItemsPerPage(n);
  };

  const totalDebit = browse.totalDebit;
  const totalCredit = browse.totalCredit;

  const resolveCategoryForForm = (value: string): string => {
    const categoryMatch = categories.find(
      (c) =>
        c.name === value ||
        c.name.toLowerCase() === value.toLowerCase() ||
        c.name.toUpperCase().replace(/\s+/g, '_') === value.toUpperCase(),
    );
    return categoryMatch?.name ?? value;
  };

  const resolveDepositTypeForForm = (value: string): string => {
    const depositMatch = depositTypes.find(
      (d) => d.name === value || d.name.toLowerCase() === value.toLowerCase(),
    );
    return depositMatch?.name ?? value;
  };

  const handleOpenEdit = (t: Transaction) => {
    setEditingTransaction(t);
    setEditFile(null);
    setRemoveExistingDoc(false);
    resetEdit({
      type: t.type,
      title: t.title,
      merchant: t.merchant || '',
      category: resolveCategoryForForm(t.category),
      amount: t.amount.toString(),
      date: dateToInputFormat(t.date),
      currency: t.currency,
      paymentType: t.paymentType || '',
      notes: t.notes || '',
      depositType: resolveDepositTypeForForm(t.depositType || t.paymentType || 'Account'),
      isRecurring: t.isRecurring ?? false,
      recurringDay: t.isRecurring ? String(t.recurringDay ?? new Date(t.date).getDate()) : String(new Date(t.date).getDate()),
    });
    setIsEditOpen(true);
  };

  const handleDelete = async (id: string) => {
    if (busyRef.current || !window.confirm('Delete this transaction?')) return;
    busyRef.current = true;
    try {
      await deleteTransaction(id);
      addToast('Transaction deleted', 'success');
    } catch (err: unknown) {
      // Already gone (an earlier slow click went through): treat it as deleted.
      if (axios.isAxiosError(err) && err.response?.status === 404) {
        addToast('Transaction deleted', 'success');
      } else {
        addToast(getClientApiErrorMessage(err, 'Failed to delete transaction'), 'error');
      }
    } finally {
      busyRef.current = false;
      browse.refresh();
    }
  };

  const onSaveAdd = async (data: TransactionFormInput) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setSubmitting(true);
    try {
      await addTransaction({
        type: data.type || 'DEBIT',
        title: data.title,
        merchant: data.merchant,
        category: data.category,
        amount: parseFloat(data.amount),
        date: data.date,
        currency: data.currency,
        paymentType: data.paymentType,
        notes: data.notes,
        depositType: data.type === 'CREDIT' ? (data.depositType as 'Cash' | 'Account') : undefined,
        isRecurring: data.isRecurring ?? false,
        recurringDay: data.isRecurring ? Number(data.recurringDay) : null,
      }, addFile, addRequestIdRef.current || undefined);
      addToast('Transaction added successfully!', 'success');
      browse.refresh();
      setIsAddOpen(false);
      setAddFile(null);
    } catch (err: unknown) {
      addToast(getClientApiErrorMessage(err, 'Failed to add transaction.'), 'error');
    } finally {
      busyRef.current = false;
      setSubmitting(false);
    }
  };

  const onSaveEdit = async (data: TransactionFormInput) => {
    if (!editingTransaction || busyRef.current) return;
    busyRef.current = true;
    setSubmitting(true);
    try {
      const txnData: Partial<Transaction> = {
        type: data.type || 'DEBIT',
        title: data.title,
        merchant: data.merchant,
        category: data.category,
        amount: parseFloat(data.amount),
        date: data.date,
        currency: data.currency,
        paymentType: data.paymentType,
        notes: data.notes,
        depositType: data.type === 'CREDIT' ? (data.depositType as 'Cash' | 'Account') : undefined,
        isRecurring: data.isRecurring ?? false,
        recurringDay: data.isRecurring ? Number(data.recurringDay) : null,
      };
      if (removeExistingDoc && !editFile) {
        txnData.documentName = '';
        txnData.documentUrl = '';
      }
      await updateTransaction(editingTransaction.id, txnData, editFile);
      addToast('Transaction updated successfully!', 'success');
      browse.refresh();
      setIsEditOpen(false);
      setEditFile(null);
      setRemoveExistingDoc(false);
    } catch (err: unknown) {
      addToast(getClientApiErrorMessage(err, 'Failed to update transaction.'), 'error');
    } finally {
      busyRef.current = false;
      setSubmitting(false);
    }
  };

  const onEditValidationError = (fieldErrors: FieldErrors<TransactionFormInput>) => {
    const firstError = Object.values(fieldErrors).find((e) => e?.message);
    addToast(
      firstError?.message || 'Please fix the highlighted fields before saving.',
      'error',
    );
  };

  const getTypeBadge = (type: string) => {
    const baseClasses = "px-2 py-0.5 rounded-full text-[10px] font-bold";
    if (type === 'CREDIT') {
      return `${baseClasses} bg-secondary-container/10 text-on-secondary-container`;
    }
    return `${baseClasses} bg-error-container/30 text-error`;
  };

  return (
    <div className="flex flex-col gap-6 animate-in fade-in slide-in-from-bottom-5 duration-300">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-outline-variant/30 pb-6">
        <div>
          <h2 className="font-headline-lg text-headline-lg text-primary font-black tracking-tight">Personal Transactions</h2>
          <p className="font-body-lg text-body-lg text-on-surface-variant mt-1">
            Your private debit and credit ledger. Group expenses are managed separately under{' '}
            <Link href="/customer/groups" className="text-primary font-bold hover:underline">
              Groups
            </Link>
            .
          </p>
        </div>
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
          <Button onClick={() => setIsImportOpen(true)} variant="tertiary" className="self-start sm:self-auto">
            <span className="material-symbols-outlined text-sm">upload_file</span>
            Import
          </Button>
          <Button onClick={handleOpenAdd} className="self-start sm:self-auto">
            <span className="material-symbols-outlined text-sm">add</span>
            Add Transaction
          </Button>
        </div>
      </div>

      {/* Recurring transactions awaiting approval (shown on top of page 1) */}
      <RecurringApprovalPanel
        items={recurringItems}
        loading={recurringLoading}
        onApprove={async (items) => {
          const result = await approveRecurring(items);
          browse.refresh();
          return result;
        }}
      />

      <TransactionBrowseToolbar
        periodMode={browse.periodMode}
        onPeriodChange={browse.setPeriodMode}
        displayMode={browse.displayMode}
        onDisplayModeChange={browse.setDisplayMode}
        periodRange={browse.periodRange}
        onNavigate={browse.navigatePeriod}
        canNavigateForward={browse.periodMode !== 'ytd'}
      />

      {/* Filters */}
      <Card className="bg-surface-container-lowest flex flex-col lg:flex-row gap-4 items-stretch lg:items-center px-lg py-md" glass={false}>
        <div className="flex items-center gap-2">
          {(["ALL", "DEBIT", "CREDIT"] as const).map((f) => (
            <Button
              key={f}
              variant={activeFilter === f ? "primary" : "secondary"}
              onClick={() => setActiveFilter(f)}
              className="px-3 py-2"
            >
              {f === "ALL" ? "All" : f}
            </Button>
          ))}
        </div>

        <div className="relative flex-1 min-w-48 focus-within:ring-2 ring-primary/10 rounded-lg">
          <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-on-surface-variant text-sm">search</span>
          <input
            type="text"
            placeholder="Search by title, merchant or category..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-10 pr-4 py-2 bg-surface-container-low border border-outline-variant rounded-lg font-body-md text-body-md focus:outline-none focus:ring-0 text-on-surface"
          />
        </div>

        <div className="flex items-center gap-4 text-sm text-on-surface-variant whitespace-nowrap">
          <span>
            <span className="material-symbols-outlined text-error text-[16px] align-middle mr-1">south_west</span>
            <span className="font-medium text-error">{totalDebit.toFixed(2)}</span>
          </span>
          <span>
            <span className="material-symbols-outlined text-secondary text-[16px] align-middle mr-1">north_east</span>
            <span className="font-medium text-secondary">{totalCredit.toFixed(2)}</span>
          </span>
        </div>
      </Card>

      {browse.displayMode === 'calendar' ? (
        <TransactionCalendarGrid
          monthAnchor={browse.anchorDate}
          transactions={browse.calendarItems}
          onSelectTransaction={setViewingTransaction}
          onSelectDay={(_date, dayTxns) => {
            if (dayTxns.length === 1) setViewingTransaction(dayTxns[0]);
          }}
        />
      ) : null}

      {/* Transactions table */}
      {browse.displayMode === 'table' ? (
      <Card className="bg-surface-container-lowest p-0 overflow-hidden" glass={false}>
        <div className="px-6 py-4 border-b border-outline-variant bg-white/40">
          <h4 className="font-title-md text-title-md font-bold text-primary">Transaction Ledger</h4>
        </div>

        <div className="w-full overflow-x-auto scrollbar-hide">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Title / Merchant</TableHead>
                <TableHead>Category</TableHead>
                <TableHead align="right">Amount</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Date</TableHead>
                <TableHead align="right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow>
                  <TableCell colSpan={6} className="text-center py-8 text-on-surface-variant">
                    <div className="flex items-center justify-center gap-2">
                      <div className="w-5 h-5 border-2 border-primary/20 border-t-primary rounded-full animate-spin"></div>
                      <span>Loading transactions...</span>
                    </div>
                  </TableCell>
                </TableRow>
              ) : paginatedTransactions.length > 0 ? (
                paginatedTransactions.map((t) => (
                  <TableRow key={t.id} onClick={() => setViewingTransaction(t)} className="cursor-pointer">
                    <TableCell>
                      <span className="text-primary font-bold">{t.title}</span>
                      {t.merchant && t.merchant !== t.title && (
                        <span className="block text-[10px] text-on-surface-variant mt-0.5">{t.merchant}</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <span className="px-2 py-0.5 bg-secondary-container/10 text-on-secondary-container rounded-full text-[10px] font-bold">
                        {t.category}
                      </span>
                    </TableCell>
                    <TableCell align="right" className="font-mono-data text-mono-data font-bold text-primary">
                      {t.type === 'DEBIT' ? '−' : '+'}{t.currency} {t.amount.toFixed(2)}
                    </TableCell>
                    <TableCell>
                      <span className={getTypeBadge(t.type)}>{t.type}</span>
                    </TableCell>
                    <TableCell className="text-on-surface-variant font-medium">{t.date}</TableCell>
                    <TableCell align="right" onClick={(event) => event.stopPropagation()}>
                      <div className="flex justify-end">
                        <PersonalTransactionActionsMenu
                          transaction={t}
                          onView={setViewingTransaction}
                          onEdit={handleOpenEdit}
                          onDelete={handleDelete}
                          onConverted={() => browse.refresh()}
                        />
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              ) : (
                <TableRow>
                  <TableCell colSpan={6} className="text-center py-8 text-on-surface-variant italic">
                    No transactions found.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>

        <TablePagination
          currentPage={browse.page}
          totalItems={totalItems}
          itemsPerPage={browse.itemsPerPage}
          onPageChange={browse.setPage}
          onItemsPerPageChange={handleItemsPerPageChange}
        />
      </Card>
      ) : null}

      <Card className="bg-surface-container-lowest p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4" glass={false}>
        <div>
          <h4 className="font-title-md text-title-md font-bold text-primary">Add a transaction</h4>
          <p className="font-body-md text-on-surface-variant mt-1">
            Record a personal debit or credit. This ledger does not include group expenses.
          </p>
        </div>
        <Button onClick={handleOpenAdd} className="self-start sm:self-auto">
          <span className="material-symbols-outlined text-sm">add</span>
          Add Transaction
        </Button>
      </Card>

      {/* ---------------- ADD TRANSACTION MODAL ---------------- */}
      <Modal isOpen={isAddOpen} onClose={() => setIsAddOpen(false)} title="Add Transaction" subtitle="Record a new debit or credit entry" maxWidth="max-w-[45rem]">
        <form onSubmit={(e) => handleSubmitAdd(onSaveAdd)(e)} className="space-y-5">
          <TypeSelector register={registerAdd} watch={watchAdd} error={errorsAdd.type} />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormField label="Title" required error={errorsAdd.title?.message}>
              <input
                type="text"
                {...registerAdd('title', { required: 'Title is required' })}
                className={inputClassName}
                placeholder="E.g. Grocery shopping"
              />
            </FormField>

            <FormField label="Merchant">
              <input
                type="text"
                {...registerAdd('merchant')}
                className={inputClassName}
                placeholder="E.g. Whole Foods"
              />
            </FormField>
          </div>

          <SelectField
            register={registerAdd('category', { required: 'Category is required' })}
            error={errorsAdd.category?.message}
            label="Category"
            required
            options={filteredAddCategories}
            placeholder="Select a category"
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormField label="Amount" required error={errorsAdd.amount?.message}>
              <div className="relative">
                <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-on-surface-variant text-sm">payments</span>
                <input
                  type="number"
                  step="0.01"
                  {...registerAdd('amount', { required: 'Amount is required' })}
                  className={`${inputClassName} pl-10`}
                  placeholder="0.00"
                />
              </div>
            </FormField>

            {selectedAddType === 'DEBIT' && (
              <SelectField
                register={registerAdd('paymentType', { required: 'Payment type is required' })}
                error={errorsAdd.paymentType?.message}
                label="Payment Type"
                required
                options={paymentTypes}
                placeholder="Select payment type"
              />
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormField label="Date">
              <input
                type="date"
                {...registerAdd('date')}
                className={inputClassName}
              />
            </FormField>

            <SelectField
              register={registerAdd('currency', { required: 'Currency is required' })}
              error={errorsAdd.currency?.message}
              label="Currency"
              required
              options={currencies}
              placeholder="Select currency"
              valueKey="code"
              labelKey="code"
            />
          </div>

          <RecurringToggle register={registerAdd} watch={watchAdd} error={errorsAdd.recurringDay} />

          {selectedAddType === 'CREDIT' && (
            <div className="animate-in fade-in zoom-in-95 duration-200">
              <DepositTypeSelector register={registerAdd} watch={watchAdd} options={depositTypes} />
            </div>
          )}

          <FormField label="Notes">
            <textarea
              {...registerAdd('notes')}
              className={`${inputClassName} resize-none`}
              placeholder="Add additional notes..."
              rows={3}
            />
          </FormField>

          <DocumentUploader file={addFile} onFileChange={setAddFile} />

          {addFile && isOcrSupportedImageFile(addFile) && (
            <div className="flex items-center gap-3">
              <Button type="button" variant="secondary" onClick={handleExtractWithAI} disabled={aiExtracting}>
                <span className="material-symbols-outlined text-sm">auto_awesome</span>
                {aiExtracting ? 'Extracting...' : 'Extract with AI'}
              </Button>
              <span className="text-xs text-on-surface-variant">Auto-fill fields from the receipt image</span>
            </div>
          )}

          {addFile && !isOcrSupportedImageFile(addFile) && (
            <p className="text-xs text-on-surface-variant">
              AI receipt scan works on JPG, PNG, or WEBP images. PDFs can still be attached when you save.
            </p>
          )}

          <div className="flex justify-end gap-3 pt-4 border-t border-outline-variant">
            <Button type="button" variant="secondary" onClick={() => setIsAddOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? 'Saving...' : 'Add Transaction'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* ---------------- EDIT TRANSACTION MODAL ---------------- */}
      <Modal isOpen={isEditOpen} onClose={() => setIsEditOpen(false)} title={editingTransaction ? "Edit Transaction" : "Add Transaction"} subtitle="Update transaction details" maxWidth="max-w-[45rem]">
        <form onSubmit={(e) => handleSubmitEdit(onSaveEdit, onEditValidationError)(e)} className="space-y-5">
          <TypeSelector register={registerEdit} watch={watchEdit} error={errorsEdit.type} />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormField label="Title" required error={errorsEdit.title?.message}>
              <input
                type="text"
                {...registerEdit('title', { required: 'Title is required' })}
                className={inputClassName}
                placeholder="E.g. Grocery shopping"
              />
            </FormField>

            <FormField label="Merchant">
              <input
                type="text"
                {...registerEdit('merchant')}
                className={inputClassName}
                placeholder="E.g. Whole Foods"
              />
            </FormField>
          </div>

          <SelectField
            register={registerEdit('category', { required: 'Category is required' })}
            error={errorsEdit.category?.message}
            label="Category"
            required
            options={filteredEditCategories}
            placeholder="Select a category"
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormField label="Amount" required error={errorsEdit.amount?.message}>
              <div className="relative">
                <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-on-surface-variant text-sm">payments</span>
                <input
                  type="number"
                  step="0.01"
                  {...registerEdit('amount', { required: 'Amount is required' })}
                  className={`${inputClassName} pl-10`}
                  placeholder="0.00"
                />
              </div>
            </FormField>

            {selectedEditType === 'DEBIT' && (
              <SelectField
                register={registerEdit('paymentType', { required: 'Payment type is required' })}
                error={errorsEdit.paymentType?.message}
                label="Payment Type"
                required
                options={paymentTypes}
                placeholder="Select payment type"
              />
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormField label="Date">
              <input
                type="date"
                {...registerEdit('date')}
                className={inputClassName}
              />
            </FormField>

            <SelectField
              register={registerEdit('currency', { required: 'Currency is required' })}
              error={errorsEdit.currency?.message}
              label="Currency"
              required
              options={currencies}
              placeholder="Select currency"
              valueKey="code"
              labelKey="code"
            />
          </div>

          <RecurringToggle register={registerEdit} watch={watchEdit} error={errorsEdit.recurringDay} />

          {selectedEditType === 'CREDIT' && (
            <div className="animate-in fade-in zoom-in-95 duration-200">
              <DepositTypeSelector register={registerEdit} watch={watchEdit} options={depositTypes} />
              {errorsEdit.depositType?.message && (
                <p className="text-xs text-error mt-2">{errorsEdit.depositType.message}</p>
              )}
            </div>
          )}

          <FormField label="Notes">
            <textarea
              {...registerEdit('notes')}
              className={`${inputClassName} resize-none`}
              placeholder="Add additional notes..."
              rows={3}
            />
          </FormField>

          <DocumentUploader
            file={editFile}
            onFileChange={setEditFile}
            existingDocumentName={removeExistingDoc ? undefined : editingTransaction?.documentName}
            onRemoveExisting={() => {
              setRemoveExistingDoc(true);
              setEditFile(null);
            }}
          />

          <div className="flex justify-end gap-3 pt-4 border-t border-outline-variant">
            <Button type="button" variant="secondary" onClick={() => setIsEditOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? 'Saving...' : 'Update'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* ---------------- BULK CSV IMPORT MODAL ---------------- */}
      <ImportExpensesModal
        isOpen={isImportOpen}
        onClose={() => setIsImportOpen(false)}
        onImported={() => {
          browse.refresh();
          fetchRecurring();
        }}
      />

      <TransactionDetailModal
        transaction={viewingTransaction}
        open={viewingTransaction !== null}
        onClose={() => setViewingTransaction(null)}
      />
    </div>
  );
}