import {
  AccountCategory,
  Contact,
  BankAccount,
  Product,
  JournalVoucher,
  Invoice,
  Expense,
  FinancialTransaction,
  ChequeRecord,
  Warehouse,
  FabricLabel,
  DispatchOrder,
  WarehouseReceipt,
  WarehouseTransfer,
} from '../types/accounting';
import { getLabelReferenceCode, getWarehouseFullPath } from './warehouseUtils';

export interface ContactCardexRow {
  id: string;
  date: string;
  documentType:
    | 'سند افتتاحیه'
    | 'فاکتور فروش'
    | 'فاکتور خرید'
    | 'مرجوعی فروش'
    | 'مرجوعی خرید'
    | 'دریافت/پرداخت'
    | 'واریز بانکی'
    | 'پرداخت بانکی'
    | 'دریافت نقدی'
    | 'پرداخت نقدی'
    | 'چک دریافتی'
    | 'چک پرداختی'
    | 'خرج چک به طرف‌حساب'
    | 'برگشت چک'
    | 'استرداد چک'
    | 'تخفیف نقدی'
    | 'سند حسابداری';
  documentNumber: string | number;
  description: string;
  accountOrBank?: string;
  referenceCode?: string;
  debit: number;   // بدهکار (افزایش طلب ما از مشتری یا کاهش بدهی ما به تامین‌کننده)
  credit: number;  // بستانکار (کاهش طلب ما یا افزایش بدهی ما)
  balance: number; // مانده متوالی (مثبت = بدهکار، منفی = بستانکار)
  balanceType: 'بدهکار' | 'بستانکار' | 'تسویه';
}

export function calculateContactCardex(
  contact: Contact,
  invoices: Invoice[],
  vouchers: JournalVoucher[],
  expenses: Expense[],
  financialTransactions: FinancialTransaction[] = [],
  cheques: ChequeRecord[] = []
): {
  rows: ContactCardexRow[];
  initialBalance: number;
  initialBalanceType: 'debit' | 'credit' | 'none';
  totalDebit: number;
  totalCredit: number;
  finalBalance: number;
  finalBalanceType: 'بدهکار' | 'بستانکار' | 'تسویه';
} {
  let rows: ContactCardexRow[] = [];
  const initBal = Number(contact.initialBalance) || 0;

  // 1. Initial balance (موجودی / مانده اول دوره شخص)
  if (initBal > 0) {
    const isDebit = contact.initialBalanceType !== 'credit';
    rows.push({
      id: 'init-bal',
      date: 'ابتدای دوره',
      documentType: 'سند افتتاحیه',
      documentNumber: 'افتتاحیه',
      description: `مانده اول دوره طرف‌حساب (${isDebit ? 'بدهکار' : 'بستانکار'})`,
      debit: isDebit ? initBal : 0,
      credit: !isDebit ? initBal : 0,
      balance: 0,
      balanceType: isDebit ? 'بدهکار' : 'بستانکار',
    });
  }

  // 2. Invoices related to this contact (itemized settlements for exact line-by-line audit)
  invoices
    .filter((inv) => inv.contactId === contact.id)
    .forEach((inv) => {
      const cashLegs = (inv.settlement?.cashPayments || []).filter((c) => (c.amount || 0) > 0);
      const bankLegs = (inv.settlement?.bankPayments || []).filter((b) => (b.amount || 0) > 0);
      const chequeLegs = (inv.settlement?.chequePayments || []).filter((ch) => (ch.amount || 0) > 0);
      const discountAmt = inv.settlement?.discountAmount || 0;

      const pushSettlementLegs = (
        isCustomerCredit: boolean,
        actionPrefix: string
      ) => {
        cashLegs.forEach((c, idx) => {
          rows.push({
            id: `inv-cash-${inv.id}-${idx}`,
            date: inv.date,
            documentType: isCustomerCredit ? 'دریافت نقدی' : 'پرداخت نقدی',
            documentNumber: inv.invoiceNumber,
            description: `${actionPrefix} نقدی فاکتور ${inv.invoiceNumber} — ${c.cashTitle || 'صندوق'}`,
            accountOrBank: c.cashTitle || 'صندوق نقدی',
            debit: isCustomerCredit ? 0 : c.amount,
            credit: isCustomerCredit ? c.amount : 0,
            balance: 0,
            balanceType: isCustomerCredit ? 'بستانکار' : 'بدهکار',
          });
        });

        bankLegs.forEach((b, idx) => {
          rows.push({
            id: `inv-bank-${inv.id}-${idx}`,
            date: inv.date,
            documentType: isCustomerCredit ? 'واریز بانکی' : 'پرداخت بانکی',
            documentNumber: inv.invoiceNumber,
            description: `${actionPrefix} بانکی/کارتخوان فاکتور ${inv.invoiceNumber} — ${b.bankTitle || 'بانک'}${
              b.trackingCode ? ` (پیگیری: ${b.trackingCode})` : ''
            }`,
            accountOrBank: b.bankTitle || 'حساب بانکی',
            referenceCode: b.trackingCode || undefined,
            debit: isCustomerCredit ? 0 : b.amount,
            credit: isCustomerCredit ? b.amount : 0,
            balance: 0,
            balanceType: isCustomerCredit ? 'بستانکار' : 'بدهکار',
          });
        });

        chequeLegs.forEach((ch, idx) => {
          rows.push({
            id: `inv-chq-${inv.id}-${idx}`,
            date: inv.date,
            documentType: isCustomerCredit ? 'چک دریافتی' : 'چک پرداختی',
            documentNumber: ch.chequeNumber || inv.invoiceNumber,
            description: `${isCustomerCredit ? 'دریافت' : 'صدور'} چک ش ${ch.chequeNumber} (${ch.bankName || 'بانک'}) سررسید ${ch.dueDate} — فاکتور ${inv.invoiceNumber}`,
            accountOrBank: ch.bankName || 'چک صیادی',
            referenceCode: ch.chequeNumber,
            debit: isCustomerCredit ? 0 : ch.amount,
            credit: isCustomerCredit ? ch.amount : 0,
            balance: 0,
            balanceType: isCustomerCredit ? 'بستانکار' : 'بدهکار',
          });
        });

        if (discountAmt > 0) {
          rows.push({
            id: `inv-disc-${inv.id}`,
            date: inv.date,
            documentType: 'تخفیف نقدی',
            documentNumber: inv.invoiceNumber,
            description: `تخفیف نقدی پای فاکتور ${inv.invoiceNumber}`,
            accountOrBank: 'تخفیف تسویه',
            debit: isCustomerCredit ? 0 : discountAmt,
            credit: isCustomerCredit ? discountAmt : 0,
            balance: 0,
            balanceType: isCustomerCredit ? 'بستانکار' : 'بدهکار',
          });
        }
      };

      if (inv.type === 'sales') {
        rows.push({
          id: `inv-${inv.id}`,
          date: inv.date,
          documentType: 'فاکتور فروش',
          documentNumber: inv.invoiceNumber,
          description: `فاکتور فروش شماره ${inv.invoiceNumber}${inv.dispatchNumber ? ` (حواله #${inv.dispatchNumber})` : ''}${inv.notes ? ' - ' + inv.notes : ''}`,
          accountOrBank: inv.dispatchNumber ? `حواله انبار #${inv.dispatchNumber}` : 'فروش کالا',
          debit: inv.grandTotal,
          credit: 0,
          balance: 0,
          balanceType: 'بدهکار',
        });
        pushSettlementLegs(true, 'دریافت وجه');
      } else if (inv.type === 'purchase') {
        rows.push({
          id: `inv-${inv.id}`,
          date: inv.date,
          documentType: 'فاکتور خرید',
          documentNumber: inv.invoiceNumber,
          description: `فاکتور خرید شماره ${inv.invoiceNumber}${inv.notes ? ' - ' + inv.notes : ''}`,
          accountOrBank: 'خرید کالا',
          debit: 0,
          credit: inv.grandTotal,
          balance: 0,
          balanceType: 'بستانکار',
        });
        pushSettlementLegs(false, 'پرداخت وجه');
      } else if (inv.type === 'sales_return') {
        rows.push({
          id: `ret-${inv.id}`,
          date: inv.date,
          documentType: 'مرجوعی فروش',
          documentNumber: inv.invoiceNumber,
          description: `برگشت از فروش فاکتور ${inv.invoiceNumber}`,
          accountOrBank: 'برگشت از فروش',
          debit: 0,
          credit: inv.grandTotal,
          balance: 0,
          balanceType: 'بستانکار',
        });
        pushSettlementLegs(false, 'استرداد وجه');
      } else if (inv.type === 'purchase_return') {
        rows.push({
          id: `ret-${inv.id}`,
          date: inv.date,
          documentType: 'مرجوعی خرید',
          documentNumber: inv.invoiceNumber,
          description: `برگشت از خرید فاکتور ${inv.invoiceNumber}`,
          accountOrBank: 'برگشت از خرید',
          debit: inv.grandTotal,
          credit: 0,
          balance: 0,
          balanceType: 'بدهکار',
        });
        pushSettlementLegs(true, 'دریافت استرداد');
      }
    });

  // Lookup maps to enrich voucher lines with bank/cash/cheque details
  const txById = new Map(financialTransactions.map((t) => [t.id, t]));
  const chequeById = new Map(cheques.map((c) => [c.id, c]));

  // 3. Treasury receipts/payments, standalone cheques, and manual journal vouchers with this contact
  vouchers
    .filter(
      (v) =>
        v.sourceType !== 'invoice' &&
        v.sourceType !== 'stocktaking' &&
        v.type !== 'closing' &&
        v.type !== 'opening'
    )
    .forEach((v) => {
      const linkedTx = v.sourceId ? txById.get(v.sourceId) : undefined;
      const linkedCheque = v.sourceId ? chequeById.get(v.sourceId) : undefined;
      const bankCounterItem = v.items.find((it) => it.accountCode.startsWith('101'));

      v.items.forEach((item) => {
        const isMatchedAuto =
          v.isAutoGenerated &&
          (item.contactId === contact.id ||
            item.tafsiliId === contact.id ||
            (!item.contactId &&
              !item.tafsiliId &&
              item.tafsiliTitle === contact.name &&
              (item.accountCode === '10301' ||
                item.accountCode === '30101' ||
                item.accountCode.startsWith('403'))));

        const isMatchedManual =
          !v.isAutoGenerated &&
          ((item.contactId && item.contactId === contact.id) ||
            (item.tafsiliId && item.tafsiliId === contact.id) ||
            (!item.contactId && !item.tafsiliId && item.tafsiliTitle && item.tafsiliTitle === contact.name) ||
            (!item.contactId &&
              !item.tafsiliId &&
              !item.tafsiliTitle &&
              item.description &&
              item.description.includes(contact.name) &&
              (item.accountCode === '10301' ||
                item.accountCode === '30101' ||
                item.accountCode.startsWith('403'))));

        if (isMatchedAuto || isMatchedManual) {
          let docType: ContactCardexRow['documentType'] = 'سند حسابداری';
          if (v.sourceType === 'receipt') {
            docType = linkedTx?.paymentMethod === 'cash' ? 'دریافت نقدی' : 'واریز بانکی';
          } else if (v.sourceType === 'payment') {
            docType = linkedTx?.paymentMethod === 'cash' ? 'پرداخت نقدی' : 'پرداخت بانکی';
          } else if (v.sourceType === 'cheque') {
            if (v.type === 'cheque_endorse') {
              docType = 'خرج چک به طرف‌حساب';
            } else if (v.type === 'cheque_bounce') {
              docType = (v.description || '').includes('استرداد') ? 'استرداد چک' : 'برگشت چک';
            } else {
              docType = linkedCheque?.type === 'receive' ? 'چک دریافتی' : 'چک پرداختی';
            }
          }

          const accountOrBank =
            linkedTx?.destinationAccountTitle ||
            linkedTx?.sourceAccountTitle ||
            linkedCheque?.bankName ||
            bankCounterItem?.tafsiliTitle ||
            bankCounterItem?.accountTitle ||
            undefined;

          const referenceCode =
            linkedTx?.trackingNumber ||
            linkedCheque?.chequeNumber ||
            v.referenceNumber ||
            undefined;

          rows.push({
            id: `vch-${v.id}-${item.id}`,
            date: v.date,
            documentType: docType,
            documentNumber: v.voucherNumber,
            description: item.description || v.description,
            accountOrBank,
            referenceCode,
            debit: item.debit,
            credit: item.credit,
            balance: 0,
            balanceType: item.debit > item.credit ? 'بدهکار' : 'بستانکار',
          });
        }
      });
    });

  // 4. Fallback for financialTransactions (receipt/payment) if autoGenerateVouchers was disabled
  const voucherIds = new Set(vouchers.map((v) => v.id).filter(Boolean));
  const voucherSourceIds = new Set(vouchers.map((v) => v.sourceId).filter(Boolean));
  financialTransactions
    .filter(
      (tx) =>
        tx.contactId === contact.id &&
        !voucherSourceIds.has(tx.id) &&
        !(tx.voucherId && voucherIds.has(tx.voucherId))
    )
    .forEach((tx) => {
      if (tx.type === 'receipt') {
        rows.push({
          id: `ftx-${tx.id}`,
          date: tx.date,
          documentType: tx.paymentMethod === 'cash' ? 'دریافت نقدی' : 'واریز بانکی',
          documentNumber: tx.transactionNumber,
          description: tx.description || tx.title,
          accountOrBank: tx.destinationAccountTitle,
          referenceCode: tx.trackingNumber,
          debit: 0,
          credit: tx.amount,
          balance: 0,
          balanceType: 'بستانکار',
        });
      } else if (tx.type === 'payment') {
        rows.push({
          id: `ftx-${tx.id}`,
          date: tx.date,
          documentType: tx.paymentMethod === 'cash' ? 'پرداخت نقدی' : 'پرداخت بانکی',
          documentNumber: tx.transactionNumber,
          description: tx.description || tx.title,
          accountOrBank: tx.sourceAccountTitle,
          referenceCode: tx.trackingNumber,
          debit: tx.amount,
          credit: 0,
          balance: 0,
          balanceType: 'بدهکار',
        });
      }
    });

  // 5. Fallback for standalone cheques ONLY (exclude invoice cheques which were already counted in Step 2!)
  cheques
    .filter(
      (ch) =>
        ch.contactId === contact.id &&
        !ch.invoiceId &&
        !ch.id.startsWith('chq-inv-') &&
        !voucherSourceIds.has(ch.id) &&
        !(ch.voucherId && voucherIds.has(ch.voucherId)) &&
        ch.status !== 'returned'
    )
    .forEach((ch) => {
      const isReceivable = ch.type === 'receive';
      rows.push({
        id: `chq-${ch.id}`,
        date: ch.issueDate || ch.dueDate,
        documentType: isReceivable ? 'چک دریافتی' : 'چک پرداختی',
        documentNumber: ch.chequeNumber,
        description: `${isReceivable ? 'چک دریافتی' : 'چک پرداختی'} ش ${ch.chequeNumber} (${ch.bankName})`,
        accountOrBank: ch.bankName,
        referenceCode: ch.chequeNumber,
        debit: isReceivable ? 0 : ch.amount,
        credit: isReceivable ? ch.amount : 0,
        balance: 0,
        balanceType: isReceivable ? 'بستانکار' : 'بدهکار',
      });
    });

  // 5b. Fallback for cheques endorsed to this contact when autoGenerateVouchers was disabled
  cheques
    .filter(
      (ch) =>
        ch.status === 'endorsed' &&
        ch.endorsedToContactId === contact.id &&
        !voucherSourceIds.has(ch.id)
    )
    .forEach((ch) => {
      rows.push({
        id: `chq-end-${ch.id}`,
        date: ch.endorsedDate || ch.dueDate,
        documentType: 'خرج چک به طرف‌حساب',
        documentNumber: ch.chequeNumber,
        description: `واگذاری (خرج) چک ش ${ch.chequeNumber} (${ch.bankName}) در وجه ${contact.name}`,
        accountOrBank: ch.bankName,
        referenceCode: ch.chequeNumber,
        debit: ch.amount,
        credit: 0,
        balance: 0,
        balanceType: 'بدهکار',
      });
    });

  // Sort chronologically by date, keeping initial balance always at row #1 with deterministic tie-breaker
  rows.sort((a, b) => {
    if (a.id.startsWith('init-')) return -1;
    if (b.id.startsWith('init-')) return 1;
    const dateCmp = a.date.localeCompare(b.date);
    if (dateCmp !== 0) return dateCmp;
    const numCmp = String(a.documentNumber || '').localeCompare(String(b.documentNumber || ''), undefined, { numeric: true });
    if (numCmp !== 0) return numCmp;
    return a.id.localeCompare(b.id);
  });

  // Compute running balance
  let running = 0;
  let totalDebit = 0;
  let totalCredit = 0;

  rows = rows.map((r) => {
    totalDebit += r.debit;
    totalCredit += r.credit;
    running += r.debit - r.credit;
    const balanceType: 'بدهکار' | 'بستانکار' | 'تسویه' =
      running > 0 ? 'بدهکار' : running < 0 ? 'بستانکار' : 'تسویه';
    return {
      ...r,
      balance: Math.abs(running),
      balanceType,
    };
  });

  const finalBalance = Math.abs(running);
  const finalBalanceType: 'بدهکار' | 'بستانکار' | 'تسویه' =
    running > 0 ? 'بدهکار' : running < 0 ? 'بستانکار' : 'تسویه';

  return {
    rows,
    initialBalance: initBal,
    initialBalanceType: initBal > 0 ? (contact.initialBalanceType === 'credit' ? 'credit' : 'debit') : 'none',
    totalDebit,
    totalCredit,
    finalBalance,
    finalBalanceType,
  };
}

export interface BankCardexRow {
  id: string;
  date: string;
  documentType: string;
  documentNumber: string | number;
  contactName?: string;
  trackingCode?: string;
  description: string;
  inflow: number;  // واریز / بدهکار بانک
  outflow: number; // برداشت / بستانکار بانک
  balance: number; // مانده حساب
}

export function calculateBankCardex(
  bank: BankAccount,
  invoices: Invoice[],
  expenses: Expense[],
  vouchers: JournalVoucher[],
  financialTransactions: FinancialTransaction[] = [],
  cheques: ChequeRecord[] = []
): {
  rows: BankCardexRow[];
  initialBalance: number;
  periodInflow: number;
  totalInflow: number;
  totalOutflow: number;
  currentBalance: number;
} {
  let rows: BankCardexRow[] = [];
  const initBankBal = Number(bank.initialBalance) || 0;

  // Initial balance (موجودی اول دوره بانک / صندوق)
  if (initBankBal > 0) {
    rows.push({
      id: 'init-bank',
      date: 'ابتدای دوره',
      documentType: 'موجودی اول دوره',
      documentNumber: 'افتتاحیه',
      description: `موجودی اول دوره (${bank.title})`,
      inflow: initBankBal,
      outflow: 0,
      balance: initBankBal,
    });
  }

  // Bank receipts & payments in Invoices
  invoices.forEach((inv) => {
    const isInflowInvoice = inv.type === 'sales' || inv.type === 'purchase_return';
    if (bank.type === 'cash') {
      (inv.settlement?.cashPayments || [])
        .filter((c) => c.cashId === bank.id || c.cashTitle === bank.title)
        .forEach((c, idx) => {
          rows.push({
            id: `inv-cash-${inv.id}-${c.cashId}-${idx}`,
            date: inv.date,
            documentType: isInflowInvoice ? 'دریافت نقد فاکتور' : 'پرداخت نقد فاکتور',
            documentNumber: inv.invoiceNumber,
            contactName: inv.contactName,
            description: `${isInflowInvoice ? 'دریافت' : 'پرداخت'} نقد فاکتور شماره ${inv.invoiceNumber} - ${inv.contactName}`,
            inflow: isInflowInvoice ? c.amount : 0,
            outflow: isInflowInvoice ? 0 : c.amount,
            balance: 0,
          });
        });
    } else {
      (inv.settlement?.bankPayments || [])
        .filter((b) => b.bankId === bank.id || b.bankTitle === bank.title)
        .forEach((b, idx) => {
          rows.push({
            id: `inv-bank-${inv.id}-${b.bankId}-${idx}`,
            date: inv.date,
            documentType: isInflowInvoice
              ? bank.type === 'pos'
                ? 'تراکنش کارتخوان'
                : 'واریز بانکی فاکتور'
              : 'حواله بانکی فاکتور',
            documentNumber: inv.invoiceNumber,
            contactName: inv.contactName,
            trackingCode: b.trackingCode,
            description: `${isInflowInvoice ? 'دریافت' : 'پرداخت'} وجه فاکتور شماره ${inv.invoiceNumber} - ${inv.contactName}${b.trackingCode ? ' (کد: ' + b.trackingCode + ')' : ''}`,
            inflow: isInflowInvoice ? b.amount : 0,
            outflow: isInflowInvoice ? 0 : b.amount,
            balance: 0,
          });
        });
    }
  });

  // Expenses paid from this account
  expenses
    .filter(
      (exp) =>
        exp.sourceAccountId === bank.id ||
        (!exp.sourceAccountId && exp.sourceAccountTitle === bank.title)
    )
    .forEach((exp) => {
      rows.push({
        id: `exp-${exp.id}`,
        date: exp.date,
        documentType: 'ثبت هزینه',
        documentNumber: exp.expenseNumber,
        contactName: exp.beneficiary,
        trackingCode: exp.trackingNumber,
        description: `${exp.accountTitle} - ${exp.description || exp.title || ''}${exp.beneficiary ? ' (به: ' + exp.beneficiary + ')' : ''}`,
        inflow: 0,
        outflow: exp.amount,
        balance: 0,
      });
    });

  const bankTxById = new Map(financialTransactions.map((t) => [t.id, t]));
  const bankChqById = new Map(cheques.map((c) => [c.id, c]));

  // Treasury receipts, payments, transfers, cheque clearances, and manual vouchers involving this bank/cash
  vouchers
    .filter(
      (v) =>
        v.sourceType !== 'invoice' &&
        v.sourceType !== 'expense' &&
        v.sourceType !== 'stocktaking' &&
        v.type !== 'closing' &&
        v.type !== 'opening'
    )
    .forEach((v) => {
      const linkedTx = v.sourceId ? bankTxById.get(v.sourceId) : undefined;
      const linkedChq = v.sourceId ? bankChqById.get(v.sourceId) : undefined;

      v.items.forEach((item) => {
        const isMatchedAuto =
          v.isAutoGenerated &&
          item.accountCode.startsWith('101') &&
          ((item.tafsiliId && item.tafsiliId === bank.id) ||
            (!item.tafsiliId && item.tafsiliTitle && item.tafsiliTitle === bank.title));

        const isMatchedManual =
          !v.isAutoGenerated &&
          item.accountCode.startsWith('101') &&
          ((item.tafsiliId && item.tafsiliId === bank.id) ||
            (!item.tafsiliId && item.tafsiliTitle && item.tafsiliTitle === bank.title) ||
            (!item.tafsiliId && !item.tafsiliTitle && item.description && item.description.includes(bank.title)));

        if (isMatchedAuto || isMatchedManual) {
          const docLabel =
            v.sourceType === 'receipt'
              ? 'دریافت وجه خزانه‌داری'
              : v.sourceType === 'payment'
              ? 'پرداخت وجه خزانه‌داری'
              : v.sourceType === 'transfer'
              ? 'انتقال داخلی وجه'
              : v.sourceType === 'cheque'
              ? 'وصول / پاس چک'
              : item.debit > 0
              ? 'سند حسابداری (واریز)'
              : 'سند حسابداری (برداشت)';

          const contactName =
            linkedTx?.contactName ||
            linkedChq?.contactName ||
            (v.sourceType === 'transfer'
              ? item.debit > 0
                ? linkedTx?.sourceAccountTitle
                : linkedTx?.destinationAccountTitle
              : undefined);
          const trackingCode =
            linkedTx?.trackingNumber || linkedChq?.chequeNumber || v.referenceNumber;

          if (item.debit > 0) {
            rows.push({
              id: `vch-deb-${v.id}-${item.id}`,
              date: v.date,
              documentType: docLabel,
              documentNumber: v.voucherNumber,
              contactName,
              trackingCode,
              description: item.description || v.description,
              inflow: item.debit,
              outflow: 0,
              balance: 0,
            });
          }
          if (item.credit > 0) {
            rows.push({
              id: `vch-crd-${v.id}-${item.id}`,
              date: v.date,
              documentType: docLabel,
              documentNumber: v.voucherNumber,
              contactName,
              trackingCode,
              description: item.description || v.description,
              inflow: 0,
              outflow: item.credit,
              balance: 0,
            });
          }
        }
      });
    });

  // Fallback for financialTransactions if autoGenerateVouchers was disabled
  const bankVoucherIds = new Set(vouchers.map((v) => v.id).filter(Boolean));
  const bankVoucherSourceIds = new Set(vouchers.map((v) => v.sourceId).filter(Boolean));
  financialTransactions
    .filter(
      (tx) =>
        !bankVoucherSourceIds.has(tx.id) &&
        !(tx.voucherId && bankVoucherIds.has(tx.voucherId))
    )
    .forEach((tx) => {
      if ((tx.type === 'receipt' || tx.type === 'transfer') && tx.destinationAccountId === bank.id) {
        rows.push({
          id: `ftx-in-${tx.id}`,
          date: tx.date,
          documentType: tx.type === 'transfer' ? 'انتقال داخلی وجه' : 'دریافت وجه خزانه‌داری',
          documentNumber: tx.transactionNumber,
          description: tx.description || tx.title,
          inflow: tx.amount,
          outflow: 0,
          balance: 0,
        });
      }
      if ((tx.type === 'payment' || tx.type === 'transfer') && tx.sourceAccountId === bank.id) {
        rows.push({
          id: `ftx-out-${tx.id}`,
          date: tx.date,
          documentType: tx.type === 'transfer' ? 'انتقال داخلی وجه' : 'پرداخت وجه خزانه‌داری',
          documentNumber: tx.transactionNumber,
          description: tx.description || tx.title,
          inflow: 0,
          outflow: tx.amount,
          balance: 0,
        });
      }
    });

  // Fallback for passed cheques if autoGenerateVouchers was disabled
  cheques
    .filter(
      (ch) =>
        ch.status === 'passed' &&
        (ch.passedBankId ? ch.passedBankId === bank.id : ch.bankAccountId === bank.id) &&
        !bankVoucherSourceIds.has(ch.id) &&
        !(ch.passedVoucherId && bankVoucherIds.has(ch.passedVoucherId))
    )
    .forEach((ch) => {
      const isReceivable = ch.type === 'receive';
      rows.push({
        id: `chq-pass-${ch.id}`,
        date: ch.passedDate || ch.dueDate,
        documentType: 'وصول / پاس چک',
        documentNumber: ch.chequeNumber,
        description: `وصول چک ${isReceivable ? 'دریافتی' : 'پرداختی'} ش ${ch.chequeNumber}`,
        inflow: isReceivable ? ch.amount : 0,
        outflow: isReceivable ? 0 : ch.amount,
        balance: 0,
      });
    });

  rows.sort((a, b) => {
    if (a.id.startsWith('init-')) return -1;
    if (b.id.startsWith('init-')) return 1;
    const dateCmp = a.date.localeCompare(b.date);
    if (dateCmp !== 0) return dateCmp;
    const numCmp = String(a.documentNumber || '').localeCompare(String(b.documentNumber || ''), undefined, { numeric: true });
    if (numCmp !== 0) return numCmp;
    return a.id.localeCompare(b.id);
  });

  let running = 0;
  let totalInflow = 0;
  let totalOutflow = 0;

  rows = rows.map((r) => {
    totalInflow += r.inflow;
    totalOutflow += r.outflow;
    running += r.inflow - r.outflow;
    return {
      ...r,
      balance: running,
    };
  });

  return {
    rows,
    initialBalance: initBankBal,
    periodInflow: Math.max(0, totalInflow - initBankBal),
    totalInflow,
    totalOutflow,
    currentBalance: running,
  };
}

export interface ProductCardexRow {
  id: string;
  date: string;
  documentType: string;
  documentNumber: string | number;
  contactName: string;
  notes?: string;
  inQuantity: number;
  inUnitPrice: number;
  inTotalPrice: number;
  outQuantity: number;
  outUnitPrice: number;
  outTotalPrice: number;
  remainingQuantity: number;
  remainingValue: number;
}

export function calculateProductCardex(
  product: Product,
  invoices: Invoice[]
): {
  rows: ProductCardexRow[];
  initialStock: number;
  periodInQty: number;
  totalInQty: number;
  totalOutQty: number;
  currentStock: number;
  currentStockValue: number;
  effectiveBuyPrice: number;
} {
  let rows: ProductCardexRow[] = [];

  // Calculate net movement from invoices and stockAdjustments, and find latest purchase unitPrice if product.buyPrice is 0
  let invoiceAndAdjDelta = 0;
  let latestPurchasePrice = 0;
  invoices.forEach((inv) => {
    const matchedItems = inv.items.filter((i) => i.productId === product.id);
    if (matchedItems.length === 0) return;
    matchedItems.forEach((item) => {
      if (inv.type === 'purchase' || inv.type === 'sales_return') {
        invoiceAndAdjDelta += item.quantity;
        if (inv.type === 'purchase' && item.unitPrice > 0) {
          latestPurchasePrice = item.unitPrice;
        }
      } else if (inv.type === 'sales' || inv.type === 'purchase_return') {
        invoiceAndAdjDelta -= item.quantity;
      }
    });
  });
  (product.stockAdjustments || []).forEach((adj) => {
    invoiceAndAdjDelta += adj.diffQty;
  });

  const baseBuyPrice =
    Number(product.buyPrice) > 0
      ? Number(product.buyPrice)
      : latestPurchasePrice > 0
      ? latestPurchasePrice
      : 0;

  const hasExplicitInit =
    product.initialStock !== undefined && product.initialStock !== null && !Number.isNaN(Number(product.initialStock));
  const impliedInitialStock = Math.max(0, (Number(product.stockQuantity) || 0) - invoiceAndAdjDelta);
  const effectiveInitialStock = hasExplicitInit
    ? Math.max(0, Number(product.initialStock) || 0)
    : impliedInitialStock;

  // 1. Initial stock (موجودی اول دوره انبار)
  if (effectiveInitialStock > 0) {
    rows.push({
      id: 'init-stock',
      date: 'ابتدای دوره',
      documentType: 'موجودی اول دوره',
      documentNumber: 'افتتاحیه',
      contactName: 'انبار مرکزی',
      inQuantity: effectiveInitialStock,
      inUnitPrice: baseBuyPrice,
      inTotalPrice: effectiveInitialStock * baseBuyPrice,
      outQuantity: 0,
      outUnitPrice: 0,
      outTotalPrice: 0,
      remainingQuantity: effectiveInitialStock,
      remainingValue: effectiveInitialStock * baseBuyPrice,
    });
  }

  // 2. Purchases, Sales, and Returns (iterate ALL matching rows per invoice)
  invoices.forEach((inv) => {
    const matchedItems = inv.items.filter((i) => i.productId === product.id);
    if (matchedItems.length === 0) return;

    matchedItems.forEach((item, rowIdx) => {
      const fabricMeta = item.fabricDetails
        ? `${item.fabricDetails.rollCount} طاقه/کامپکت${
            item.fabricDetails.colors && item.fabricDetails.colors.length > 0
              ? ` (${item.fabricDetails.colors.join('، ')})`
              : ''
          }${item.fabricDetails.dispatchNumber ? ` — حواله #${item.fabricDetails.dispatchNumber}` : ''}`
        : undefined;

      if (inv.type === 'purchase') {
        rows.push({
          id: `inv-pur-${inv.id}-${rowIdx}`,
          date: inv.date,
          documentType: inv.warehouseReceiptNumber
            ? `فاکتور خرید (رسید #${inv.warehouseReceiptNumber})`
            : 'فاکتور خرید',
          documentNumber: inv.invoiceNumber,
          contactName: inv.contactName,
          notes: fabricMeta || item.description,
          inQuantity: item.quantity,
          inUnitPrice: item.unitPrice,
          inTotalPrice: item.quantity * item.unitPrice,
          outQuantity: 0,
          outUnitPrice: 0,
          outTotalPrice: 0,
          remainingQuantity: 0,
          remainingValue: 0,
        });
      } else if (inv.type === 'sales') {
        rows.push({
          id: `inv-sale-${inv.id}-${rowIdx}`,
          date: inv.date,
          documentType: inv.dispatchNumber ? `فاکتور فروش (حواله #${inv.dispatchNumber})` : 'فاکتور فروش',
          documentNumber: inv.invoiceNumber,
          contactName: inv.contactName,
          notes: fabricMeta || item.description,
          inQuantity: 0,
          inUnitPrice: 0,
          inTotalPrice: 0,
          outQuantity: item.quantity,
          outUnitPrice: item.unitPrice,
          outTotalPrice: item.quantity * item.unitPrice,
          remainingQuantity: 0,
          remainingValue: 0,
        });
      } else if (inv.type === 'sales_return') {
        rows.push({
          id: `inv-ret-sale-${inv.id}-${rowIdx}`,
          date: inv.date,
          documentType: 'مرجوعی از فروش',
          documentNumber: inv.invoiceNumber,
          contactName: inv.contactName,
          notes: fabricMeta || item.description,
          inQuantity: item.quantity,
          inUnitPrice: item.unitPrice,
          inTotalPrice: item.quantity * item.unitPrice,
          outQuantity: 0,
          outUnitPrice: 0,
          outTotalPrice: 0,
          remainingQuantity: 0,
          remainingValue: 0,
        });
      } else if (inv.type === 'purchase_return') {
        rows.push({
          id: `inv-ret-pur-${inv.id}-${rowIdx}`,
          date: inv.date,
          documentType: 'مرجوعی از خرید',
          documentNumber: inv.invoiceNumber,
          contactName: inv.contactName,
          notes: fabricMeta || item.description,
          inQuantity: 0,
          inUnitPrice: 0,
          inTotalPrice: 0,
          outQuantity: item.quantity,
          outUnitPrice: item.unitPrice,
          outTotalPrice: item.quantity * item.unitPrice,
          remainingQuantity: 0,
          remainingValue: 0,
        });
      }
    });
  });

  // 3. Stocktaking Adjustments (انبارگردانی - اضافه و کسری انبار)
  (product.stockAdjustments || []).forEach((adj, idx) => {
    const isSurplus = adj.diffQty > 0;
    const absQty = Math.abs(adj.diffQty);
    if (absQty === 0) return;
    const unitPrice = adj.unitPrice || adj.unitCost || product.buyPrice || 0;

    rows.push({
      id: `adj-${adj.id || idx}`,
      date: adj.date,
      documentType: isSurplus ? 'انبارگردانی (اضافه انبار)' : 'انبارگردانی (کسری انبار)',
      documentNumber: adj.voucherId ? adj.voucherId.replace('vch-', '') : `ADJ-${idx + 1}`,
      contactName: adj.reason || 'شمارش فیزیکی انبار',
      notes: adj.reason,
      inQuantity: isSurplus ? absQty : 0,
      inUnitPrice: isSurplus ? unitPrice : 0,
      inTotalPrice: isSurplus ? absQty * unitPrice : 0,
      outQuantity: !isSurplus ? absQty : 0,
      outUnitPrice: !isSurplus ? unitPrice : 0,
      outTotalPrice: !isSurplus ? absQty * unitPrice : 0,
      remainingQuantity: 0,
      remainingValue: 0,
    });
  });

  const getRowPriority = (row: ProductCardexRow): number => {
    if (row.id.startsWith('init-')) return 0;
    if (row.id.startsWith('inv-pur-')) return 1;
    if (row.id.startsWith('inv-ret-sale-')) return 2;
    if (row.id.startsWith('adj-') && row.inQuantity > 0) return 3;
    if (row.id.startsWith('inv-sale-')) return 4;
    if (row.id.startsWith('inv-ret-pur-')) return 5;
    if (row.id.startsWith('adj-') && row.outQuantity > 0) return 6;
    return row.inQuantity > 0 ? 3 : 6;
  };

  const parseDocNum = (val: string | number): number => {
    const num = Number(String(val).replace(/[^\d.-]/g, ''));
    return Number.isFinite(num) ? num : Number.MAX_SAFE_INTEGER;
  };

  rows.sort((a, b) => {
    if (a.id.startsWith('init-')) return -1;
    if (b.id.startsWith('init-')) return 1;
    const dCmp = a.date.localeCompare(b.date);
    if (dCmp !== 0) return dCmp;
    const pCmp = getRowPriority(a) - getRowPriority(b);
    if (pCmp !== 0) return pCmp;
    const nCmp = parseDocNum(a.documentNumber) - parseDocNum(b.documentNumber);
    if (nCmp !== 0) return nCmp;
    return a.id.localeCompare(b.id);
  });

  let runningQty = 0;
  let totalInQty = 0;
  let totalOutQty = 0;
  let runningUnitCost = baseBuyPrice;

  rows = rows.map((r) => {
    if (r.inQuantity > 0 && r.inUnitPrice > 0) {
      if (runningQty <= 0 || runningUnitCost <= 0) {
        runningUnitCost = r.inUnitPrice;
      } else {
        runningUnitCost = Math.round(
          (runningQty * runningUnitCost + r.inQuantity * r.inUnitPrice) / (runningQty + r.inQuantity)
        );
      }
    }
    totalInQty += r.inQuantity;
    totalOutQty += r.outQuantity;
    runningQty = Number((runningQty + r.inQuantity - r.outQuantity).toFixed(3));
    const unitCostForValuation = runningUnitCost > 0 ? runningUnitCost : baseBuyPrice;
    const remainingValue = Math.round(runningQty * unitCostForValuation);
    return {
      ...r,
      remainingQuantity: runningQty,
      remainingValue,
    };
  });

  const finalUnitCost = runningUnitCost > 0 ? runningUnitCost : baseBuyPrice;

  return {
    rows,
    initialStock: effectiveInitialStock,
    periodInQty: Number(Math.max(0, totalInQty - effectiveInitialStock).toFixed(3)),
    totalInQty: Number(totalInQty.toFixed(3)),
    totalOutQty: Number(totalOutQty.toFixed(3)),
    currentStock: runningQty,
    currentStockValue: Math.round(runningQty * finalUnitCost),
    effectiveBuyPrice: finalUnitCost,
  };
}

export type WarehouseCardexMovementKind =
  | 'opening'
  | 'receipt_in'
  | 'direct_in'
  | 'transfer_in'
  | 'transfer_out'
  | 'dispatch_out'
  | 'direct_out'
  | 'return_in'
  | 'return_out'
  | 'adjustment_in'
  | 'adjustment_out';

export interface WarehouseItemCardexRow {
  id: string;
  date: string;
  kind: WarehouseCardexMovementKind;
  movementLabel: string;
  documentRef: string;
  referenceCode?: string;
  warehouseId: string;
  warehousePath: string;
  packageSummary: string;
  counterparty: string;
  notes?: string;
  inQty: number;
  outQty: number;
  runningBalance: number;
  isInternalTransfer?: boolean;
}

export interface WarehouseItemCardexFilters {
  warehouseId?: string;
  fromDate?: string;
  toDate?: string;
  search?: string;
}

const resolveAllowedWarehouseIds = (
  warehouses: Warehouse[],
  warehouseId?: string
): Set<string> | null => {
  if (!warehouseId || warehouseId === 'all') return null;
  const allowed = new Set<string>([warehouseId]);
  let grew = true;
  while (grew) {
    grew = false;
    warehouses.forEach((w) => {
      if (w.parentId && allowed.has(w.parentId) && !allowed.has(w.id)) {
        allowed.add(w.id);
        grew = true;
      }
    });
  }
  return allowed;
};

const formatPkgTypeFa = (pkg?: string) =>
  pkg === 'compact'
    ? 'کامپکت'
    : pkg === 'roll'
    ? 'طاقه'
    : pkg === 'carton'
    ? 'کارتن'
    : pkg === 'unit'
    ? 'واحد'
    : pkg || 'بسته';

/**
 * Pure Physical Warehouse Item Cardex (تاریخچه دقیق ورود و خروج کالا در انبار — بدون نمایش فاکتور مالی).
 * Combines opening balance, scale/warehouse receipts, standalone QR labels, inter-warehouse transfers
 * (both OUT from source and IN to destination), dispatch exits, direct non-receipt/non-dispatch stock entries,
 * and stocktaking adjustments without ever double-counting receipt-linked purchases or dispatch-linked sales.
 */
export function calculateWarehouseItemCardex(
  product: Product,
  warehouses: Warehouse[],
  invoices: Invoice[],
  fabricLabels: FabricLabel[],
  dispatchOrders: DispatchOrder[],
  warehouseReceipts: WarehouseReceipt[] = [],
  warehouseTransfers: WarehouseTransfer[] = [],
  filters: WarehouseItemCardexFilters = {}
): {
  rows: WarehouseItemCardexRow[];
  initialStock: number;
  totalInQty: number;
  totalOutQty: number;
  transferQty: number;
  currentBalance: number;
  inStockLabelsCount: number;
  inStockLabelsWeight: number;
} {
  const defaultWhId = warehouses[0]?.id || 'wh-main';
  const defaultWhPath = getWarehouseFullPath(defaultWhId, warehouses) || 'انبار مرکزی';
  const allowedWhIds = resolveAllowedWarehouseIds(warehouses, filters.warehouseId);
  const dispatchMap = new Map(dispatchOrders.map((d) => [d.id, d]));
  const labelMap = new Map(fabricLabels.map((l) => [l.id, l]));
  const qrToRefMap = new Map<string, string>();
  fabricLabels.forEach((l) => {
    qrToRefMap.set(l.qrCode, getLabelReferenceCode(l));
  });

  const rawRows: WarehouseItemCardexRow[] = [];
  const receiptLabelIds = new Set<string>();
  const receiptLinkedInvoiceIds = new Set<string>();
  const labelPurchaseInvoiceIds = new Set<string>();
  const labelDispatchIds = new Set<string>();
  let openingTrackedQty = 0;

  // 1. Warehouse Receipts (Scale / Inbound Warehouse Receipts)
  warehouseReceipts.forEach((rcp) => {
    if (rcp.purchaseInvoiceId) receiptLinkedInvoiceIds.add(rcp.purchaseInvoiceId);
    const whPath = rcp.warehousePath || getWarehouseFullPath(rcp.warehouseId, warehouses) || defaultWhPath;
    rcp.items.forEach((item, idx) => {
      if (item.productId !== product.id) return;
      if (item.labelId) receiptLabelIds.add(item.labelId);
      const qty = Number(item.weightKg) || 0;
      if (qty <= 0) return;

      const isOpening = rcp.entryType === 'opening';
      if (isOpening) openingTrackedQty += qty;

      const matchedLbl = item.labelId ? labelMap.get(item.labelId) : undefined;
      const refCode = matchedLbl
        ? getLabelReferenceCode(matchedLbl)
        : item.qrCode
        ? qrToRefMap.get(item.qrCode)
        : `RCP-${rcp.receiptNumber}`;

      const pkgFa = formatPkgTypeFa(item.packageType);
      const pkgSummary = `${item.packageCount || 1} ${pkgFa}${item.colorName ? ` (${item.colorName})` : ''}`;

      rawRows.push({
        id: `rcp-in-${rcp.id}-${item.id || idx}`,
        date: rcp.date || 'ابتدای دوره',
        kind: isOpening ? 'opening' : 'receipt_in',
        movementLabel:
          rcp.entryType === 'production'
            ? 'رسید انبار (ورود از تولید)'
            : isOpening
            ? 'رسید انبار (اول دوره)'
            : 'رسید انبار (ورود کالا)',
        documentRef: `رسید #${rcp.receiptNumber}${item.qrCode ? ` · ${item.qrCode}` : ''}`,
        referenceCode: refCode,
        warehouseId: rcp.warehouseId || defaultWhId,
        warehousePath: whPath,
        packageSummary: pkgSummary,
        counterparty: rcp.supplierName || 'ورود به انبار',
        notes: [item.lotNumber ? `لات ${item.lotNumber}` : '', rcp.notes].filter(Boolean).join(' — ') || undefined,
        inQty: qty,
        outQty: 0,
        runningBalance: 0,
      });
    });
  });

  // 2. Fabric Labels (standalone entries not already inside a WarehouseReceipt + ALL dispatch exits)
  fabricLabels.forEach((lbl) => {
    if (lbl.productId !== product.id) return;
    if (lbl.purchaseInvoiceId) labelPurchaseInvoiceIds.add(lbl.purchaseInvoiceId);
    if (lbl.dispatchOrderId) labelDispatchIds.add(lbl.dispatchOrderId);

    const qty = Number(lbl.weightKg) || 0;
    const pkgFa = formatPkgTypeFa(lbl.packageType);
    const pkgSummary = `1 ${pkgFa}${lbl.colorName ? ` (${lbl.colorName})` : ''}`;
    const refCode = getLabelReferenceCode(lbl);

    // Entry leg (only if not already emitted from WarehouseReceipt)
    if (!receiptLabelIds.has(lbl.id) && qty > 0) {
      const firstTransfer = lbl.transferHistory && lbl.transferHistory.length > 0 ? lbl.transferHistory[0] : null;
      const originWhId = firstTransfer?.fromWarehouseId || lbl.warehouseId || defaultWhId;
      const originWhPath =
        firstTransfer?.fromWarehousePath ||
        lbl.warehousePath ||
        getWarehouseFullPath(originWhId, warehouses) ||
        defaultWhPath;
      const isOpening = lbl.entryType === 'opening';
      if (isOpening) openingTrackedQty += qty;

      rawRows.push({
        id: `lbl-in-${lbl.id}`,
        date: lbl.entryDate || 'ابتدای دوره',
        kind: isOpening ? 'opening' : 'receipt_in',
        movementLabel:
          lbl.entryType === 'production'
            ? 'ورود لیبل تولید به انبار'
            : isOpening
            ? 'موجودی اول دوره (لیبل)'
            : 'ورود طاقه / لیبل به انبار',
        documentRef: lbl.receiptNumber
          ? `رسید #${lbl.receiptNumber} · ${lbl.qrCode}`
          : lbl.qrCode,
        referenceCode: refCode,
        warehouseId: originWhId,
        warehousePath: originWhPath,
        packageSummary: pkgSummary,
        counterparty: lbl.supplierName || 'ورود به انبار',
        notes: lbl.notes,
        inQty: qty,
        outQty: 0,
        runningBalance: 0,
      });
    }

    // Dispatch exit leg
    if (lbl.status === 'dispatched' && qty > 0) {
      const disp = lbl.dispatchOrderId ? dispatchMap.get(lbl.dispatchOrderId) : undefined;
      const exitWhId = lbl.warehouseId || defaultWhId;
      const exitWhPath = lbl.warehousePath || getWarehouseFullPath(exitWhId, warehouses) || defaultWhPath;

      rawRows.push({
        id: `lbl-out-${lbl.id}`,
        date: lbl.dispatchedDate || disp?.date || lbl.entryDate,
        kind: 'dispatch_out',
        movementLabel: lbl.dispatchNumber
          ? `حواله خروج / بیجک #${lbl.dispatchNumber}`
          : disp?.dispatchNumber
          ? `حواله خروج / بیجک #${disp.dispatchNumber}`
          : 'خروج طاقه از انبار',
        documentRef: lbl.qrCode,
        referenceCode: refCode,
        warehouseId: exitWhId,
        warehousePath: exitWhPath,
        packageSummary: pkgSummary,
        counterparty: lbl.dispatchedToContactName || disp?.contactName || 'خروج از انبار',
        notes: disp?.warehouseNotes || lbl.notes,
        inQty: 0,
        outQty: qty,
        runningBalance: 0,
      });
    }
  });

  // 3. Inter-Warehouse Transfers (OUT from source + IN to destination)
  warehouseTransfers.forEach((tr) => {
    const fromPath = tr.fromWarehousePath || getWarehouseFullPath(tr.fromWarehouseId, warehouses) || defaultWhPath;
    const toPath = tr.toWarehousePath || getWarehouseFullPath(tr.toWarehouseId, warehouses) || defaultWhPath;
    tr.items.forEach((item, idx) => {
      if (item.productId !== product.id) return;
      const qty = Number(item.quantity) || 0;
      if (qty <= 0) return;
      const pkgSummary = `${item.packageCount || 1} ${formatPkgTypeFa(item.packageType)}${
        item.colorName ? ` (${item.colorName})` : ''
      }`;
      const qrText =
        item.qrCodes && item.qrCodes.length > 0
          ? item.qrCodes.length === 1
            ? item.qrCodes[0]
            : `${item.qrCodes[0]} (+${item.qrCodes.length - 1})`
          : '';
      const refList = (item.qrCodes || []).map((qr) => qrToRefMap.get(qr)).filter(Boolean) as string[];
      const refCode =
        refList.length === 1
          ? refList[0]
          : refList.length > 1
          ? `${refList[0]} (+${refList.length - 1})`
          : `TR-${tr.transferNumber}`;
      const docRef = `حواله انتقال #${tr.transferNumber}${qrText ? ` · ${qrText}` : ''}`;

      // Transfer OUT from source warehouse
      rawRows.push({
        id: `tr-out-${tr.id}-${item.id || idx}`,
        date: tr.date,
        kind: 'transfer_out',
        movementLabel: 'انتقال خروجی به انبار دیگر',
        documentRef: docRef,
        referenceCode: refCode,
        warehouseId: tr.fromWarehouseId,
        warehousePath: fromPath,
        packageSummary: pkgSummary,
        counterparty: `مقصد: ${toPath}`,
        notes: [refList.length > 1 ? `کدهای ارجاع: ${refList.join('، ')}` : '', tr.notes].filter(Boolean).join(' — ') || undefined,
        inQty: 0,
        outQty: qty,
        runningBalance: 0,
        isInternalTransfer: true,
      });

      // Transfer IN to destination warehouse
      rawRows.push({
        id: `tr-in-${tr.id}-${item.id || idx}`,
        date: tr.date,
        kind: 'transfer_in',
        movementLabel: 'انتقال ورودی از انبار دیگر',
        documentRef: docRef,
        referenceCode: refCode,
        warehouseId: tr.toWarehouseId,
        warehousePath: toPath,
        packageSummary: pkgSummary,
        counterparty: `مبدا: ${fromPath}`,
        notes: [refList.length > 1 ? `کدهای ارجاع: ${refList.join('، ')}` : '', tr.notes].filter(Boolean).join(' — ') || undefined,
        inQty: qty,
        outQty: 0,
        runningBalance: 0,
        isInternalTransfer: true,
      });
    });
  });

  // 4. Direct Stock Entries / Exits from non-receipt purchases (e.g., Yarn), direct sales, and returns
  //    (Strictly physical warehouse wording — never duplicating receipt or dispatch movements!)
  invoices.forEach((inv) => {
    if (
      inv.type === 'purchase' &&
      (inv.warehouseReceiptId || receiptLinkedInvoiceIds.has(inv.id) || labelPurchaseInvoiceIds.has(inv.id))
    ) {
      return;
    }
    if (inv.type === 'sales' && inv.dispatchOrderId && labelDispatchIds.has(inv.dispatchOrderId)) {
      return;
    }

    const whId = inv.warehouseId || defaultWhId;
    const whPath = getWarehouseFullPath(whId, warehouses) || product.warehouseLocation || defaultWhPath;

    inv.items.forEach((item, idx) => {
      if (item.productId !== product.id) return;
      const qty = Number(item.quantity) || 0;
      if (qty <= 0) return;

      const isIn = inv.type === 'purchase' || inv.type === 'sales_return';
      const kind: WarehouseCardexMovementKind =
        inv.type === 'purchase'
          ? 'direct_in'
          : inv.type === 'sales'
          ? 'direct_out'
          : inv.type === 'sales_return'
          ? 'return_in'
          : 'return_out';
      const movementLabel =
        inv.type === 'purchase'
          ? 'ورود مستقیم به انبار'
          : inv.type === 'sales'
          ? 'خروج مستقیم از انبار'
          : inv.type === 'sales_return'
          ? 'ورود برگشتی به انبار'
          : 'خروج برگشتی از انبار';
      const pkgSummary = item.fabricDetails?.rollCount
        ? `${item.fabricDetails.rollCount} ${item.fabricDetails.packageType || 'طاقه'}`
        : product.secondaryUnit
        ? `${item.unit || product.unit} (${product.secondaryUnit})`
        : item.unit || product.unit;

      rawRows.push({
        id: `dir-mv-${inv.id}-${idx}`,
        date: inv.date,
        kind,
        movementLabel,
        documentRef: `${isIn ? 'ورود' : 'خروج'} #${inv.invoiceNumber}`,
        referenceCode: `DOC-${inv.invoiceNumber}`,
        warehouseId: whId,
        warehousePath: whPath,
        packageSummary: pkgSummary,
        counterparty: inv.contactName,
        notes: item.description || inv.notes,
        inQty: isIn ? qty : 0,
        outQty: !isIn ? qty : 0,
        runningBalance: 0,
      });
    });
  });

  // 5. Stocktaking Adjustments
  (product.stockAdjustments || []).forEach((adj, idx) => {
    const diff = Number(adj.diffQty) || 0;
    if (diff === 0) return;
    const isIn = diff > 0;
    const adjWhId = adj.warehouseId || defaultWhId;
    const adjWhPath =
      adj.warehousePath ||
      (adj.warehouseId ? getWarehouseFullPath(adj.warehouseId, warehouses) : '') ||
      product.warehouseLocation ||
      defaultWhPath;
    const adjRefs = (adj.qrCodes || []).map((qr) => qrToRefMap.get(qr)).filter(Boolean) as string[];
    const qrSuffix =
      adj.qrCodes && adj.qrCodes.length > 0
        ? ` · ${adj.qrCodes.slice(0, 3).join('، ')}${adj.qrCodes.length > 3 ? ` (+${adj.qrCodes.length - 3})` : ''}`
        : '';
    rawRows.push({
      id: `adj-kc-${adj.id || idx}`,
      date: adj.date,
      kind: isIn ? 'adjustment_in' : 'adjustment_out',
      movementLabel: isIn ? 'تعدیل انبارگردانی (مازاد)' : 'تعدیل انبارگردانی (کسری)',
      documentRef: `${adj.voucherNumber ? `انبارگردانی #${adj.voucherNumber}` : `ADJ-${idx + 1}`}${qrSuffix}`,
      referenceCode: adjRefs.length === 1 ? adjRefs[0] : adjRefs.length > 1 ? `${adjRefs[0]} (+${adjRefs.length - 1})` : `ADJ-${idx + 1}`,
      warehouseId: adjWhId,
      warehousePath: adjWhPath,
      packageSummary:
        adj.qrCodes && adj.qrCodes.length > 0
          ? `${adj.qrCodes.length} لیبل (${product.unit})`
          : product.unit,
      counterparty: adj.reason || 'شمارش فیزیکی انبار',
      notes: [adjRefs.length > 1 ? `کدهای ارجاع: ${adjRefs.join('، ')}` : '', adj.reason].filter(Boolean).join(' — ') || undefined,
      inQty: isIn ? Math.abs(diff) : 0,
      outQty: !isIn ? Math.abs(diff) : 0,
      runningBalance: 0,
    });
  });

  // 6. Opening stock (if explicit initialStock exceeds already-tracked opening receipts/labels)
  const explicitInit = Number(product.initialStock) || 0;
  const remainingOpening = Number(Math.max(0, explicitInit - openingTrackedQty).toFixed(3));
  if (remainingOpening > 0) {
    rawRows.push({
      id: `init-wh-${product.id}`,
      date: 'ابتدای دوره',
      kind: 'opening',
      movementLabel: 'موجودی اول دوره انبار',
      documentRef: 'افتتاحیه',
      referenceCode: `OPEN-${product.code}`,
      warehouseId: defaultWhId,
      warehousePath: product.warehouseLocation || defaultWhPath,
      packageSummary: product.secondaryUnit ? `${product.unit} / ${product.secondaryUnit}` : product.unit,
      counterparty: 'موجودی افتتاحیه',
      inQty: remainingOpening,
      outQty: 0,
      runningBalance: 0,
    });
  }

  // Filter by warehouse first (so running balance is exact for the chosen warehouse or all warehouses)
  const whFiltered = rawRows.filter((r) => {
    if (allowedWhIds && !allowedWhIds.has(r.warehouseId)) return false;
    return true;
  });

  // Sort chronologically: opening first, then date asc, then IN/transfer_out order cleanly
  const kindOrder: Record<WarehouseCardexMovementKind, number> = {
    opening: 0,
    receipt_in: 1,
    direct_in: 2,
    return_in: 3,
    transfer_out: 4,
    transfer_in: 5,
    dispatch_out: 6,
    direct_out: 7,
    return_out: 8,
    adjustment_in: 9,
    adjustment_out: 10,
  };

  const extractRefNum = (ref: string): number => {
    const m = ref.match(/\d+/);
    return m ? Number(m[0]) : Number.MAX_SAFE_INTEGER;
  };

  whFiltered.sort((a, b) => {
    const aOpen = a.date === 'ابتدای دوره' ? 0 : 1;
    const bOpen = b.date === 'ابتدای دوره' ? 0 : 1;
    if (aOpen !== bOpen) return aOpen - bOpen;
    const dCmp = a.date.localeCompare(b.date);
    if (dCmp !== 0) return dCmp;
    const kCmp = kindOrder[a.kind] - kindOrder[b.kind];
    if (kCmp !== 0) return kCmp;
    const nCmp = extractRefNum(a.documentRef) - extractRefNum(b.documentRef);
    if (nCmp !== 0) return nCmp;
    return a.id.localeCompare(b.id);
  });

  // Running physical balance
  let running = 0;
  const withRunning = whFiltered.map((r) => {
    running = Number((running + r.inQty - r.outQty).toFixed(3));
    return {
      ...r,
      runningBalance: running,
    };
  });

  // Apply date & text search filters for display (including referenceCode & QR!)
  const q = (filters.search || '').trim().toLowerCase();
  const displayRows = withRunning.filter((r) => {
    if (filters.fromDate && r.date !== 'ابتدای دوره' && r.date < filters.fromDate) return false;
    if (filters.toDate && r.date !== 'ابتدای دوره' && r.date > filters.toDate) return false;
    if (q) {
      const hay = `${r.movementLabel} ${r.documentRef} ${r.referenceCode || ''} ${r.warehousePath} ${r.packageSummary} ${r.counterparty} ${r.notes || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const isAllWarehouses = !allowedWhIds;
  const initialStock = Number(
    displayRows.filter((r) => r.kind === 'opening').reduce((s, r) => s + r.inQty, 0).toFixed(3)
  );
  const totalInQty = Number(
    displayRows
      .filter((r) => r.kind !== 'opening' && (!isAllWarehouses || !r.isInternalTransfer))
      .reduce((s, r) => s + r.inQty, 0)
      .toFixed(3)
  );
  const totalOutQty = Number(
    displayRows
      .filter((r) => !isAllWarehouses || !r.isInternalTransfer)
      .reduce((s, r) => s + r.outQty, 0)
      .toFixed(3)
  );
  const transferQty = Number(
    displayRows
      .filter((r) => r.kind === 'transfer_out')
      .reduce((s, r) => s + r.outQty, 0)
      .toFixed(3)
  );
  const currentBalance =
    displayRows.length > 0 ? displayRows[displayRows.length - 1].runningBalance : 0;

  const inStockLabels = fabricLabels.filter(
    (l) =>
      l.productId === product.id &&
      l.status === 'in_stock' &&
      (!allowedWhIds || allowedWhIds.has(l.warehouseId || defaultWhId))
  );
  const inStockLabelsWeight = Number(
    inStockLabels.reduce((s, l) => s + (Number(l.weightKg) || 0), 0).toFixed(2)
  );

  return {
    rows: displayRows,
    initialStock,
    totalInQty,
    totalOutQty,
    transferQty,
    currentBalance,
    inStockLabelsCount: inStockLabels.length,
    inStockLabelsWeight,
  };
}

export interface WarehouseMovementRow {
  id: string;
  date: string;
  warehouseId: string;
  warehousePath: string;
  productId: string;
  productCode: string;
  productTitle: string;
  colorName: string;
  packageLabel: string;
  qrOrRef: string;
  referenceCode?: string;
  documentType: string;
  documentNumber: string | number;
  contactName: string;
  direction: 'in' | 'out';
  unit: string;
  inQty: number;
  outQty: number;
  runningBalance: number;
  notes?: string;
}

export interface WarehouseMovementFilters {
  warehouseId?: string;
  productId?: string;
  direction?: 'all' | 'in' | 'out';
  fromDate?: string;
  toDate?: string;
  search?: string;
}

/**
 * Exact line-by-line warehouse IN/OUT movement ledger combining:
 * - Warehouse receipts (scale & bulk)
 * - Fabric roll/compact QR label entries & warehouse dispatches (by weight & warehouse hierarchy)
 * - Inter-warehouse transfers (source OUT + destination IN)
 * - Direct non-receipt/non-dispatch stock entries & exits
 * - Stocktaking adjustments
 * Supports filtering by parent warehouse (automatically includes all nested sub-warehouses), product, direction, and Shamsi date range.
 */
export function calculateWarehouseMovements(
  warehouses: Warehouse[],
  products: Product[],
  invoices: Invoice[],
  fabricLabels: FabricLabel[],
  dispatchOrders: DispatchOrder[],
  filters: WarehouseMovementFilters = {},
  warehouseReceipts: WarehouseReceipt[] = [],
  warehouseTransfers: WarehouseTransfer[] = []
): {
  rows: WarehouseMovementRow[];
  totalInQty: number;
  totalOutQty: number;
  netBalance: number;
  inCount: number;
  outCount: number;
} {
  const productMap = new Map(products.map((p) => [p.id, p]));
  const dispatchMap = new Map(dispatchOrders.map((d) => [d.id, d]));
  const defaultWhId = warehouses[0]?.id || 'wh-main';
  const defaultWhPath = getWarehouseFullPath(defaultWhId, warehouses) || 'انبار مرکزی';

  const allowedWarehouseIds = resolveAllowedWarehouseIds(warehouses, filters.warehouseId);

  const rawRows: WarehouseMovementRow[] = [];
  const receiptLabelIds = new Set<string>();
  const receiptLinkedInvoiceIds = new Set<string>();
  const labelPurchaseInvoiceIds = new Set<string>();
  const labelDispatchIds = new Set<string>();
  const openingTrackedByProduct = new Map<string, number>();
  const labelMap = new Map(fabricLabels.map((l) => [l.id, l]));
  const qrToRefMap = new Map<string, string>();
  fabricLabels.forEach((l) => {
    qrToRefMap.set(l.qrCode, getLabelReferenceCode(l));
  });

  // 1. Warehouse Receipts
  warehouseReceipts.forEach((rcp) => {
    if (rcp.purchaseInvoiceId) receiptLinkedInvoiceIds.add(rcp.purchaseInvoiceId);
    const whPath = rcp.warehousePath || getWarehouseFullPath(rcp.warehouseId, warehouses) || defaultWhPath;
    rcp.items.forEach((item, idx) => {
      if (item.labelId) receiptLabelIds.add(item.labelId);
      const prod = productMap.get(item.productId);
      const qty = Number(item.weightKg) || 0;
      if (qty <= 0) return;
      if (rcp.entryType === 'opening') {
        openingTrackedByProduct.set(item.productId, (openingTrackedByProduct.get(item.productId) || 0) + qty);
      }
      const matchedLbl = item.labelId ? labelMap.get(item.labelId) : undefined;
      const refCode = matchedLbl
        ? getLabelReferenceCode(matchedLbl)
        : item.qrCode
        ? qrToRefMap.get(item.qrCode)
        : `RCP-${rcp.receiptNumber}`;
      rawRows.push({
        id: `rcp-mv-${rcp.id}-${item.id || idx}`,
        date: rcp.date || 'ابتدای دوره',
        warehouseId: rcp.warehouseId || defaultWhId,
        warehousePath: whPath,
        productId: item.productId,
        productCode: item.productCode || prod?.code || '-',
        productTitle: item.productTitle || prod?.title || '-',
        colorName: item.colorName || '-',
        packageLabel: `${item.packageCount || 1} ${formatPkgTypeFa(item.packageType)}`,
        qrOrRef: item.qrCode || `رسید #${rcp.receiptNumber}`,
        referenceCode: refCode,
        documentType: `رسید انبار #${rcp.receiptNumber}`,
        documentNumber: rcp.receiptNumber,
        contactName: rcp.supplierName || 'ورود انبار',
        direction: 'in',
        unit: prod?.unit || 'کیلوگرم',
        inQty: qty,
        outQty: 0,
        runningBalance: 0,
        notes: rcp.notes,
      });
    });
  });

  // 2. Fabric Labels (standalone entries + all dispatch exits)
  fabricLabels.forEach((lbl) => {
    const prod = productMap.get(lbl.productId);
    const pkgText = formatPkgTypeFa(lbl.packageType);
    const weight = Number(lbl.weightKg) || 0;
    const refCode = getLabelReferenceCode(lbl);
    if (lbl.purchaseInvoiceId) labelPurchaseInvoiceIds.add(lbl.purchaseInvoiceId);
    if (lbl.dispatchOrderId) labelDispatchIds.add(lbl.dispatchOrderId);

    if (!receiptLabelIds.has(lbl.id)) {
      const firstTransfer = lbl.transferHistory && lbl.transferHistory.length > 0 ? lbl.transferHistory[0] : null;
      const originWhId = firstTransfer?.fromWarehouseId || lbl.warehouseId || defaultWhId;
      const originWhPath =
        firstTransfer?.fromWarehousePath ||
        lbl.warehousePath ||
        getWarehouseFullPath(originWhId, warehouses) ||
        defaultWhPath;

      if (lbl.entryType === 'opening') {
        openingTrackedByProduct.set(lbl.productId, (openingTrackedByProduct.get(lbl.productId) || 0) + weight);
      }

      const entryTypeLabel =
        lbl.entryType === 'production'
          ? 'ورود از تولید (طاقه)'
          : lbl.entryType === 'opening'
          ? 'موجودی اول دوره (طاقه)'
          : lbl.entryType === 'transfer'
          ? 'ورود انتقالی (طاقه)'
          : 'ورود به انبار (لیبل)';

      rawRows.push({
        id: `lbl-in-${lbl.id}`,
        date: lbl.entryDate || 'ابتدای دوره',
        warehouseId: originWhId,
        warehousePath: originWhPath,
        productId: lbl.productId,
        productCode: lbl.productCode || prod?.code || '-',
        productTitle: lbl.productTitle || prod?.title || '-',
        colorName: lbl.colorName || '-',
        packageLabel: pkgText,
        qrOrRef: lbl.qrCode,
        referenceCode: refCode,
        documentType: entryTypeLabel,
        documentNumber: lbl.lotNumber || lbl.qrCode,
        contactName: lbl.supplierName || 'ورود انبار',
        direction: 'in',
        unit: 'کیلوگرم',
        inQty: weight,
        outQty: 0,
        runningBalance: 0,
        notes: lbl.notes,
      });
    }

    // Exit row if dispatched
    if (lbl.status === 'dispatched') {
      const disp = lbl.dispatchOrderId ? dispatchMap.get(lbl.dispatchOrderId) : undefined;
      const exitWhPath = lbl.warehousePath || getWarehouseFullPath(lbl.warehouseId, warehouses) || defaultWhPath;
      rawRows.push({
        id: `lbl-out-${lbl.id}`,
        date: lbl.dispatchedDate || disp?.date || lbl.entryDate,
        warehouseId: lbl.warehouseId || defaultWhId,
        warehousePath: exitWhPath,
        productId: lbl.productId,
        productCode: lbl.productCode || prod?.code || '-',
        productTitle: lbl.productTitle || prod?.title || '-',
        colorName: lbl.colorName || '-',
        packageLabel: pkgText,
        qrOrRef: lbl.qrCode,
        referenceCode: refCode,
        documentType: lbl.dispatchNumber
          ? `حواله خروج / بیجک #${lbl.dispatchNumber}`
          : disp?.dispatchNumber
          ? `حواله خروج / بیجک #${disp.dispatchNumber}`
          : 'خروج طاقه از انبار',
        documentNumber: lbl.dispatchNumber || disp?.dispatchNumber || lbl.qrCode,
        contactName: lbl.dispatchedToContactName || disp?.contactName || 'مشتری',
        direction: 'out',
        unit: 'کیلوگرم',
        inQty: 0,
        outQty: weight,
        runningBalance: 0,
        notes: disp?.warehouseNotes || lbl.notes,
      });
    }
  });

  // 3. Inter-Warehouse Transfers
  warehouseTransfers.forEach((tr) => {
    const fromPath = tr.fromWarehousePath || getWarehouseFullPath(tr.fromWarehouseId, warehouses) || defaultWhPath;
    const toPath = tr.toWarehousePath || getWarehouseFullPath(tr.toWarehouseId, warehouses) || defaultWhPath;
    tr.items.forEach((item, idx) => {
      const prod = productMap.get(item.productId);
      const qty = Number(item.quantity) || 0;
      if (qty <= 0) return;
      const pkgText = `${item.packageCount || 1} ${formatPkgTypeFa(item.packageType)}`;
      const qrText =
        item.qrCodes && item.qrCodes.length > 0
          ? item.qrCodes.length === 1
            ? item.qrCodes[0]
            : `${item.qrCodes[0]} (+${item.qrCodes.length - 1})`
          : `انتقال #${tr.transferNumber}`;
      const refList = (item.qrCodes || []).map((qr) => qrToRefMap.get(qr)).filter(Boolean) as string[];
      const refCode =
        refList.length === 1 ? refList[0] : refList.length > 1 ? `${refList[0]} (+${refList.length - 1})` : `TR-${tr.transferNumber}`;

      rawRows.push({
        id: `tr-mv-out-${tr.id}-${item.id || idx}`,
        date: tr.date,
        warehouseId: tr.fromWarehouseId,
        warehousePath: fromPath,
        productId: item.productId,
        productCode: item.productCode || prod?.code || '-',
        productTitle: item.productTitle || prod?.title || '-',
        colorName: item.colorName || '-',
        packageLabel: pkgText,
        qrOrRef: qrText,
        referenceCode: refCode,
        documentType: `حواله انتقال خروجی #${tr.transferNumber}`,
        documentNumber: tr.transferNumber,
        contactName: `مقصد: ${toPath}`,
        direction: 'out',
        unit: item.unit || prod?.unit || 'کیلوگرم',
        inQty: 0,
        outQty: qty,
        runningBalance: 0,
        notes: tr.notes,
      });

      rawRows.push({
        id: `tr-mv-in-${tr.id}-${item.id || idx}`,
        date: tr.date,
        warehouseId: tr.toWarehouseId,
        warehousePath: toPath,
        productId: item.productId,
        productCode: item.productCode || prod?.code || '-',
        productTitle: item.productTitle || prod?.title || '-',
        colorName: item.colorName || '-',
        packageLabel: pkgText,
        qrOrRef: qrText,
        referenceCode: refCode,
        documentType: `حواله انتقال ورودی #${tr.transferNumber}`,
        documentNumber: tr.transferNumber,
        contactName: `مبدا: ${fromPath}`,
        direction: 'in',
        unit: item.unit || prod?.unit || 'کیلوگرم',
        inQty: qty,
        outQty: 0,
        runningBalance: 0,
        notes: tr.notes,
      });
    });
  });

  // 4. Direct Stock Entries/Exits (skip invoices already tracked via receipts, fabricLabels, or dispatches)
  invoices.forEach((inv) => {
    if (inv.type === 'sales' && inv.dispatchOrderId && labelDispatchIds.has(inv.dispatchOrderId)) {
      return;
    }
    if (
      inv.type === 'purchase' &&
      (inv.warehouseReceiptId || receiptLinkedInvoiceIds.has(inv.id) || labelPurchaseInvoiceIds.has(inv.id))
    ) {
      return;
    }

    const whId = inv.warehouseId || defaultWhId;
    const whPath = getWarehouseFullPath(whId, warehouses) || defaultWhPath;

    inv.items.forEach((item, idx) => {
      const prod = productMap.get(item.productId);
      const isIn = inv.type === 'purchase' || inv.type === 'sales_return';
      const docType =
        inv.type === 'purchase'
          ? 'ورود مستقیم به انبار'
          : inv.type === 'sales'
          ? 'خروج مستقیم از انبار'
          : inv.type === 'sales_return'
          ? 'ورود برگشتی به انبار'
          : 'خروج برگشتی از انبار';

      rawRows.push({
        id: `inv-mv-${inv.id}-${idx}`,
        date: inv.date,
        warehouseId: whId,
        warehousePath: prod?.warehouseLocation || whPath,
        productId: item.productId,
        productCode: item.productCode || prod?.code || '-',
        productTitle: item.productTitle || prod?.title || '-',
        colorName: item.fabricDetails?.colors?.join('، ') || '-',
        packageLabel: item.fabricDetails?.rollCount
          ? `${item.fabricDetails.rollCount} ${item.fabricDetails.packageType || 'طاقه'}`
          : prod?.secondaryUnit
          ? `${item.unit || prod.unit} / ${prod.secondaryUnit}`
          : item.unit || prod?.unit || 'کیلوگرم',
        qrOrRef: inv.dispatchNumber ? `حواله #${inv.dispatchNumber}` : `برگ #${inv.invoiceNumber}`,
        referenceCode: `DOC-${inv.invoiceNumber}`,
        documentType: docType,
        documentNumber: inv.invoiceNumber,
        contactName: inv.contactName,
        direction: isIn ? 'in' : 'out',
        unit: item.unit || prod?.unit || 'کیلوگرم',
        inQty: isIn ? Number(item.quantity) || 0 : 0,
        outQty: !isIn ? Number(item.quantity) || 0 : 0,
        runningBalance: 0,
        notes: item.description || inv.notes,
      });
    });
  });

  // 5. Stocktaking Adjustments
  products.forEach((prod) => {
    (prod.stockAdjustments || []).forEach((adj, idx) => {
      const diff = Number(adj.diffQty) || 0;
      if (diff === 0) return;
      const isIn = diff > 0;
      const adjRefs = (adj.qrCodes || []).map((qr) => qrToRefMap.get(qr)).filter(Boolean) as string[];
      rawRows.push({
        id: `adj-mv-${prod.id}-${adj.id || idx}`,
        date: adj.date,
        warehouseId: adj.warehouseId || defaultWhId,
        warehousePath: adj.warehousePath || prod.warehouseLocation || defaultWhPath,
        productId: prod.id,
        productCode: prod.code,
        productTitle: prod.title,
        colorName: '-',
        packageLabel: prod.unit,
        qrOrRef: adj.voucherNumber ? `انبارگردانی #${adj.voucherNumber}` : 'تعدیل انبارگردانی',
        referenceCode: adjRefs.length === 1 ? adjRefs[0] : adjRefs.length > 1 ? `${adjRefs[0]} (+${adjRefs.length - 1})` : `ADJ-${idx + 1}`,
        documentType: isIn ? 'ورود مازاد انبارگردانی' : 'خروج کسری انبارگردانی',
        documentNumber: adj.voucherNumber || `ADJ-${idx + 1}`,
        contactName: adj.reason || 'شمارش فیزیکی',
        direction: isIn ? 'in' : 'out',
        unit: prod.unit,
        inQty: isIn ? Math.abs(diff) : 0,
        outQty: !isIn ? Math.abs(diff) : 0,
        runningBalance: 0,
        notes: adj.reason,
      });
    });
  });

  // 6. Opening stock rows (so movement ledger running balance NEVER falsely dips negative when products start with opening balance!)
  products.forEach((prod) => {
    const explicitInit = Number(prod.initialStock) || 0;
    const alreadyTracked = openingTrackedByProduct.get(prod.id) || 0;
    const remainingOpening = Number(Math.max(0, explicitInit - alreadyTracked).toFixed(3));
    if (remainingOpening > 0) {
      rawRows.push({
        id: `open-mv-${prod.id}`,
        date: 'ابتدای دوره',
        warehouseId: defaultWhId,
        warehousePath: prod.warehouseLocation || defaultWhPath,
        productId: prod.id,
        productCode: prod.code,
        productTitle: prod.title,
        colorName: '-',
        packageLabel: prod.secondaryUnit ? `${prod.unit} / ${prod.secondaryUnit}` : prod.unit,
        qrOrRef: 'افتتاحیه',
        referenceCode: `OPEN-${prod.code}`,
        documentType: 'موجودی اول دوره انبار',
        documentNumber: 'افتتاحیه',
        contactName: 'موجودی افتتاحیه',
        direction: 'in',
        unit: prod.unit,
        inQty: remainingOpening,
        outQty: 0,
        runningBalance: 0,
      });
    }
  });

  // Apply structural filters (warehouse + product + search including referenceCode & QR!)
  const q = (filters.search || '').trim().toLowerCase();
  const baseFiltered = rawRows.filter((r) => {
    if (allowedWarehouseIds && !allowedWarehouseIds.has(r.warehouseId)) return false;
    if (filters.productId && filters.productId !== 'all' && r.productId !== filters.productId) return false;
    if (q) {
      const hay = `${r.productTitle} ${r.productCode} ${r.warehousePath} ${r.colorName} ${r.qrOrRef} ${r.referenceCode || ''} ${r.contactName} ${r.documentType} ${r.documentNumber}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  // Sort chronologically (opening first, then date ascending, then IN before OUT on same date, then numeric doc number)
  baseFiltered.sort((a, b) => {
    const aOpen = a.date === 'ابتدای دوره' ? 0 : 1;
    const bOpen = b.date === 'ابتدای دوره' ? 0 : 1;
    if (aOpen !== bOpen) return aOpen - bOpen;
    const cmp = a.date.localeCompare(b.date);
    if (cmp !== 0) return cmp;
    if (a.direction !== b.direction) return a.direction === 'in' ? -1 : 1;
    const aNum = Number(String(a.documentNumber).replace(/[^\d]/g, '')) || Number.MAX_SAFE_INTEGER;
    const bNum = Number(String(b.documentNumber).replace(/[^\d]/g, '')) || Number.MAX_SAFE_INTEGER;
    if (aNum !== bNum) return aNum - bNum;
    return a.id.localeCompare(b.id);
  });

  // Compute exact running balance BEFORE applying date/direction display filters so running balance stays true!
  let running = 0;
  const withRunning = baseFiltered.map((r) => {
    running = Number((running + r.inQty - r.outQty).toFixed(3));
    return {
      ...r,
      runningBalance: running,
    };
  });

  // Apply date range & direction filters
  const finalRows = withRunning.filter((r) => {
    if (filters.direction && filters.direction !== 'all' && r.direction !== filters.direction) {
      return false;
    }
    if (filters.fromDate && r.date !== 'ابتدای دوره' && r.date < filters.fromDate) {
      return false;
    }
    if (filters.toDate && r.date !== 'ابتدای دوره' && r.date > filters.toDate) {
      return false;
    }
    return true;
  });

  const totalInQty = Number(finalRows.reduce((s, r) => s + r.inQty, 0).toFixed(3));
  const totalOutQty = Number(finalRows.reduce((s, r) => s + r.outQty, 0).toFixed(3));
  const netBalance = finalRows.length > 0 ? finalRows[finalRows.length - 1].runningBalance : 0;

  return {
    rows: finalRows,
    totalInQty,
    totalOutQty,
    netBalance,
    inCount: finalRows.filter((r) => r.direction === 'in').length,
    outCount: finalRows.filter((r) => r.direction === 'out').length,
  };
}

export interface TrialBalanceItem {
  code: string;
  title: string;
  level: string;
  parentCode?: string;
  initialDebit: number;
  initialCredit: number;
  turnoverDebit: number;
  turnoverCredit: number;
  finalDebit: number;
  finalCredit: number;
}

export function calculateTrialBalance(
  chartOfAccounts: AccountCategory[],
  vouchers: JournalVoucher[]
): {
  items: TrialBalanceItem[];
  totalTurnoverDebit: number;
  totalTurnoverCredit: number;
  totalFinalDebit: number;
  totalFinalCredit: number;
  isBalanced: boolean;
} {
  // Aggregate debit and credit turnover per exact accountCode across all vouchers
  const initDebitMap = new Map<string, number>();
  const initCreditMap = new Map<string, number>();
  const debitMap = new Map<string, number>();
  const creditMap = new Map<string, number>();
  const codeTitleFallback = new Map<string, string>();

  vouchers.forEach((v) => {
    const isOpening = v.type === 'opening';
    v.items.forEach((item) => {
      const code = String(item.accountCode || '').trim();
      if (!code) return;
      const deb = Number(item.debit) || 0;
      const crd = Number(item.credit) || 0;
      if (item.accountTitle && !codeTitleFallback.has(code)) {
        codeTitleFallback.set(code, item.accountTitle);
      }
      if (isOpening) {
        initDebitMap.set(code, (initDebitMap.get(code) || 0) + deb);
        initCreditMap.set(code, (initCreditMap.get(code) || 0) + crd);
      }
      debitMap.set(code, (debitMap.get(code) || 0) + deb);
      creditMap.set(code, (creditMap.get(code) || 0) + crd);
    });
  });

  // Include any orphaned voucher codes safely so Trial Balance NEVER drops a posted line
  const knownCodes = new Set(chartOfAccounts.map((a) => a.code));
  const effectiveAccounts: AccountCategory[] = [...chartOfAccounts];
  for (const code of new Set([...debitMap.keys(), ...creditMap.keys()])) {
    if (!knownCodes.has(code)) {
      effectiveAccounts.push({
        id: `orphan-${code}`,
        code,
        title: codeTitleFallback.get(code) || `حساب ${code}`,
        level: 'moein',
        parentCode: code.length > 3 ? code.slice(0, 3) : code.slice(0, 1),
        nature: 'both',
      });
    }
  }

  // Build parent -> descendants lookup so every parent aggregates its exact subtree
  const childrenByParent = new Map<string, string[]>();
  effectiveAccounts.forEach((acc) => {
    if (acc.parentCode) {
      const arr = childrenByParent.get(acc.parentCode) || [];
      arr.push(acc.code);
      childrenByParent.set(acc.parentCode, arr);
    }
  });

  const collectSubtreeCodes = (rootCode: string): Set<string> => {
    const visited = new Set<string>([rootCode]);
    const queue = [rootCode];
    while (queue.length > 0) {
      const curr = queue.shift()!;
      const directChildren = childrenByParent.get(curr) || [];
      for (const ch of directChildren) {
        if (!visited.has(ch)) {
          visited.add(ch);
          queue.push(ch);
        }
      }
    }
    // Also match prefix-based voucher codes for accounts that have no explicit parentCode match
    for (const vCode of new Set([...debitMap.keys(), ...creditMap.keys()])) {
      if (vCode.startsWith(rootCode) && !visited.has(vCode)) {
        // Ensure we only match valid hierarchy prefix (e.g. '1' matches '10101', '101' matches '10101')
        const acc = effectiveAccounts.find((a) => a.code === rootCode);
        if (acc && (acc.level === 'group' || acc.level === 'kol' || acc.level === 'moein')) {
          visited.add(vCode);
        }
      }
    }
    return visited;
  };

  // Compute totals for each account
  const items: TrialBalanceItem[] = effectiveAccounts.map((acc) => {
    const subtree = collectSubtreeCodes(acc.code);
    let initialDebit = 0;
    let initialCredit = 0;
    let turnoverDebit = 0;
    let turnoverCredit = 0;

    subtree.forEach((code) => {
      initialDebit += initDebitMap.get(code) || 0;
      initialCredit += initCreditMap.get(code) || 0;
      turnoverDebit += debitMap.get(code) || 0;
      turnoverCredit += creditMap.get(code) || 0;
    });

    const net = turnoverDebit - turnoverCredit;
    const finalDebit = net > 0 ? net : 0;
    const finalCredit = net < 0 ? Math.abs(net) : 0;

    return {
      code: acc.code,
      title: acc.title,
      level: acc.level,
      parentCode: acc.parentCode,
      initialDebit,
      initialCredit,
      turnoverDebit,
      turnoverCredit,
      finalDebit,
      finalCredit,
    };
  });

  // Compute exact 4-column Trial Balance totals from leaf/posting accounts (no double counting)
  let totalTurnoverDebit = 0;
  let totalTurnoverCredit = 0;
  let totalFinalDebit = 0;
  let totalFinalCredit = 0;

  const allPostedCodes = new Set([...debitMap.keys(), ...creditMap.keys()]);
  allPostedCodes.forEach((code) => {
    const d = debitMap.get(code) || 0;
    const c = creditMap.get(code) || 0;
    totalTurnoverDebit += d;
    totalTurnoverCredit += c;
    const net = d - c;
    if (net > 0) totalFinalDebit += net;
    else if (net < 0) totalFinalCredit += Math.abs(net);
  });

  const isBalanced =
    Math.abs(totalTurnoverDebit - totalTurnoverCredit) < 1 &&
    Math.abs(totalFinalDebit - totalFinalCredit) < 1;

  return {
    items,
    totalTurnoverDebit,
    totalTurnoverCredit,
    totalFinalDebit,
    totalFinalCredit,
    isBalanced,
  };
}

export interface ProfitAndLossResult {
  grossSales: number;
  salesReturns: number;
  salesDiscounts: number;
  netSales: number;
  cogs: number;
  purchaseDiscountsAndReturns: number;
  inventoryAdjustmentNet: number; // مثبت = اضافه انبار (کاهش بهای تمام شده)، منفی = کسری انبار (افزایش هزینه)
  grossProfit: number;
  totalOperatingExpenses: number;
  expenseDetails: { code?: string; category: string; amount: number }[];
  operatingProfit: number;
  otherIncome: number;
  financialExpenses: number;
  financialAndNonOpExpenses: number;
  netProfit: number;
  source: 'ledger' | 'operational';
}

/**
 * Iranian Accounting Standard No. 1 Multi-Step Income Statement (صورت سود و زیان استاندارد ایران).
 * When `vouchers` are provided, computes directly from General Ledger temporary accounts (Groups 5, 6, 7)
 * so P&L Net Profit === Year-End Closing Net Profit === Balance Sheet Current Period Profit with 0 discrepancy!
 */
export function calculateProfitAndLoss(
  invoices: Invoice[],
  expenses: Expense[],
  products: Product[],
  vouchers?: JournalVoucher[],
  chartOfAccounts?: AccountCategory[]
): ProfitAndLossResult {
  if (vouchers && chartOfAccounts) {
    // Exclude closing vouchers ONLY if we are viewing a closed year? No — in an active year there are no closing vouchers;
    // in a closed year after closing vouchers are posted, temp accounts are 0; so compute from vouchers directly!
    // Wait: if someone views P&L on a year that already has closing vouchers in `vouchers`, ignore `type === 'closing'`
    // ONLY? No: keep active-year P&L exact to open ledger balances so Balance Sheet = Assets - Liab - Eq - P&L === 0!
    const debitByCode = new Map<string, number>();
    const creditByCode = new Map<string, number>();
    const titleByCode = new Map<string, string>();

    chartOfAccounts.forEach((a) => titleByCode.set(a.code, a.title));
    vouchers.forEach((v) => {
      v.items.forEach((it) => {
        const code = String(it.accountCode || '').trim();
        if (!code) return;
        debitByCode.set(code, (debitByCode.get(code) || 0) + (Number(it.debit) || 0));
        creditByCode.set(code, (creditByCode.get(code) || 0) + (Number(it.credit) || 0));
        if (!titleByCode.has(code) && it.accountTitle) {
          titleByCode.set(code, it.accountTitle);
        }
      });
    });

    const netCredit = (code: string) => (creditByCode.get(code) || 0) - (debitByCode.get(code) || 0);
    const netDebit = (code: string) => (debitByCode.get(code) || 0) - (creditByCode.get(code) || 0);

    const allCodes = Array.from(new Set([...debitByCode.keys(), ...creditByCode.keys()]));

    let grossSales = 0;
    let salesReturns = 0;
    let salesDiscounts = 0;
    let otherIncome = 0;

    let cogsDirect = 0;
    let purchaseDiscountsAndReturns = 0;
    let inventoryAdjustmentNet = 0;

    const opExpenseDetails: { code?: string; category: string; amount: number }[] = [];
    let totalOperatingExpenses = 0;
    let financialAndNonOpExpenses = 0;

    allCodes.forEach((code) => {
      const cNet = netCredit(code);
      const dNet = netDebit(code);
      if (Math.abs(cNet) < 0.001) return;

      if (code.startsWith('5')) {
        if (code.startsWith('501')) {
          grossSales += cNet;
        } else if (code === '50201') {
          salesReturns += dNet;
        } else if (code.startsWith('502')) {
          salesDiscounts += dNet;
        } else if (code.startsWith('503')) {
          otherIncome += cNet;
        } else {
          // Any custom Group 5 revenue account
          grossSales += cNet;
        }
      } else if (code.startsWith('6')) {
        if (code.startsWith('604')) {
          // Credit balance in 604xx = surplus (+), Debit balance = deficit (-)
          inventoryAdjustmentNet += cNet;
        } else if (code.startsWith('603')) {
          // Purchase returns & discounts (normal credit -> reduces COGS)
          purchaseDiscountsAndReturns += cNet;
        } else {
          // 601xx (COGS), 602xx (Purchases/Freight-in), or custom Group 6 cost account
          cogsDirect += dNet;
        }
      } else if (code.startsWith('7')) {
        const title = titleByCode.get(code) || `هزینه ${code}`;
        if (code.startsWith('704')) {
          financialAndNonOpExpenses += dNet;
        } else {
          totalOperatingExpenses += dNet;
          opExpenseDetails.push({ code, category: title, amount: dNet });
        }
      }
    });

    const netSales = grossSales - salesReturns - salesDiscounts;
    const cogs = cogsDirect - purchaseDiscountsAndReturns;
    const grossProfit = netSales - cogs + inventoryAdjustmentNet;
    const operatingProfit = grossProfit - totalOperatingExpenses;
    const netProfit = operatingProfit + otherIncome - financialAndNonOpExpenses;

    return {
      grossSales,
      salesReturns,
      salesDiscounts,
      netSales,
      cogs,
      purchaseDiscountsAndReturns,
      inventoryAdjustmentNet,
      grossProfit,
      totalOperatingExpenses,
      expenseDetails: opExpenseDetails.sort((a, b) => (a.code || '').localeCompare(b.code || '')),
      operatingProfit,
      otherIncome,
      financialExpenses: financialAndNonOpExpenses,
      financialAndNonOpExpenses,
      netProfit,
      source: 'ledger',
    };
  }

  // Fallback operational calculation (when vouchers are not passed)
  const salesInvoices = invoices.filter((i) => i.type === 'sales');
  const grossSales = salesInvoices.reduce((sum, inv) => sum + inv.subTotal, 0);

  const salesReturnInvoices = invoices.filter((i) => i.type === 'sales_return');
  const salesReturns = salesReturnInvoices.reduce(
    (sum, inv) =>
      sum +
      Math.max(
        0,
        inv.subTotal -
          (inv.totalItemsDiscount || 0) -
          (inv.totalInvoiceDiscount || 0) -
          (inv.settlement?.discountAmount || 0)
      ),
    0
  );

  const salesDiscounts = salesInvoices.reduce(
    (sum, inv) =>
      sum +
      (inv.totalItemsDiscount || 0) +
      (inv.totalInvoiceDiscount || 0) +
      (inv.settlement?.discountAmount || 0),
    0
  );

  const netSales = Math.max(0, grossSales - salesReturns - salesDiscounts);

  const purchasePriceMap = new Map<string, number>();
  invoices
    .filter((i) => i.type === 'purchase')
    .forEach((inv) => {
      inv.items.forEach((it) => {
        if (it.productId && it.unitPrice > 0) {
          purchasePriceMap.set(it.productId, it.unitPrice);
        }
      });
    });

  let cogs = 0;
  salesInvoices.forEach((inv) => {
    inv.items.forEach((item) => {
      const prd = products.find((p) => p.id === item.productId);
      const fallbackPurPrice = purchasePriceMap.get(item.productId) || 0;
      const buyPrice =
        prd && prd.buyPrice > 0
          ? prd.buyPrice
          : fallbackPurPrice > 0
          ? fallbackPurPrice
          : item.unitPrice * 0.75;
      cogs += item.quantity * buyPrice;
    });
  });
  salesReturnInvoices.forEach((inv) => {
    inv.items.forEach((item) => {
      const prd = products.find((p) => p.id === item.productId);
      const fallbackPurPrice = purchasePriceMap.get(item.productId) || 0;
      const buyPrice =
        prd && prd.buyPrice > 0
          ? prd.buyPrice
          : fallbackPurPrice > 0
          ? fallbackPurPrice
          : item.unitPrice * 0.75;
      cogs = Math.max(0, cogs - item.quantity * buyPrice);
    });
  });

  let inventoryAdjustmentNet = 0;
  products.forEach((prd) => {
    const fallbackPurPrice = purchasePriceMap.get(prd.id) || 0;
    const effectiveCost = prd.buyPrice > 0 ? prd.buyPrice : fallbackPurPrice;
    (prd.stockAdjustments || []).forEach((adj) => {
      inventoryAdjustmentNet += adj.diffQty * (adj.unitPrice || adj.unitCost || effectiveCost || 0);
    });
  });

  const grossProfit = netSales - cogs + inventoryAdjustmentNet;

  const expCategoryMap = new Map<string, number>();
  expenses.forEach((exp) => {
    const catTitle = exp.accountTitle || 'هزینه‌های عمومی';
    expCategoryMap.set(catTitle, (expCategoryMap.get(catTitle) || 0) + exp.amount);
  });

  const expenseDetails = Array.from(expCategoryMap.entries()).map(([category, amount]) => ({
    category,
    amount,
  }));
  const totalOperatingExpenses = expenses.reduce((sum, exp) => sum + exp.amount, 0);
  const operatingProfit = grossProfit - totalOperatingExpenses;
  const netProfit = operatingProfit;

  return {
    grossSales,
    salesReturns,
    salesDiscounts,
    netSales,
    cogs,
    purchaseDiscountsAndReturns: 0,
    inventoryAdjustmentNet,
    grossProfit,
    totalOperatingExpenses,
    expenseDetails,
    operatingProfit,
    otherIncome: 0,
    financialExpenses: 0,
    financialAndNonOpExpenses: 0,
    netProfit,
    source: 'operational',
  };
}

export interface LabelLifecycleEvent {
  id: string;
  date: string;
  stage: 'entry' | 'receipt' | 'purchase_invoice' | 'transfer' | 'stocktaking' | 'dispatch' | 'sales_invoice';
  title: string;
  reference: string;
  warehousePath?: string;
  counterparty?: string;
  weightKg?: number;
  details?: string;
}

export interface LabelTraceResult {
  label: FabricLabel;
  referenceCode: string;
  product?: Product;
  currentWarehousePath: string;
  events: LabelLifecycleEvent[];
}

/**
 * Full end-to-end barcode / reference-code traceability for a single roll/compact label.
 * Matches QR code, Reference Code (کد ارجاع), or Lot number.
 */
export function traceLabelLifecycle(
  rawQuery: string,
  fabricLabels: FabricLabel[],
  products: Product[],
  warehouses: Warehouse[],
  warehouseReceipts: WarehouseReceipt[] = [],
  warehouseTransfers: WarehouseTransfer[] = [],
  dispatchOrders: DispatchOrder[] = [],
  invoices: Invoice[] = []
): LabelTraceResult[] {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return [];

  const productMap = new Map(products.map((p) => [p.id, p]));
  const receiptMap = new Map(warehouseReceipts.map((r) => [r.id, r]));
  const dispatchMap = new Map(dispatchOrders.map((d) => [d.id, d]));
  const invoiceMap = new Map(invoices.map((i) => [i.id, i]));

  const matched = fabricLabels.filter((lbl) => {
    const ref = getLabelReferenceCode(lbl).toLowerCase();
    return (
      lbl.qrCode.toLowerCase().includes(q) ||
      ref.includes(q) ||
      (lbl.lotNumber && lbl.lotNumber.toLowerCase().includes(q))
    );
  });

  return matched.map((lbl) => {
    const refCode = getLabelReferenceCode(lbl);
    const product = productMap.get(lbl.productId);
    const currentWhPath =
      lbl.warehousePath || getWarehouseFullPath(lbl.warehouseId, warehouses) || 'انبار مرکزی';
    const events: LabelLifecycleEvent[] = [];

    // 1. Entry / Scale Receipt
    const firstTransfer = lbl.transferHistory && lbl.transferHistory.length > 0 ? lbl.transferHistory[0] : null;
    const originWhPath = firstTransfer?.fromWarehousePath || currentWhPath;
    const rcp = lbl.receiptId ? receiptMap.get(lbl.receiptId) : undefined;
    if (rcp) {
      events.push({
        id: `ev-rcp-${rcp.id}`,
        date: rcp.date || lbl.entryDate,
        stage: 'receipt',
        title:
          rcp.entryType === 'production'
            ? 'ثبت در رسید انبار (ورود از تولید)'
            : rcp.entryType === 'opening'
            ? 'ثبت موجودی اول دوره'
            : 'توزین باسکول و صدور رسید انبار',
        reference: `رسید #${rcp.receiptNumber}`,
        warehousePath: rcp.warehousePath || originWhPath,
        counterparty: rcp.supplierName || lbl.supplierName,
        weightKg: lbl.weightKg,
        details: [lbl.lotNumber ? `پارت ${lbl.lotNumber}` : '', rcp.notes].filter(Boolean).join(' — ') || undefined,
      });
    } else {
      events.push({
        id: `ev-in-${lbl.id}`,
        date: lbl.entryDate || lbl.createdAt,
        stage: 'entry',
        title:
          lbl.entryType === 'production'
            ? 'صدور لیبل تولید و ورود به انبار'
            : lbl.entryType === 'opening'
            ? 'ثبت موجودی اول دوره با لیبل'
            : 'صدور لیبل و ورود به انبار',
        reference: lbl.qrCode,
        warehousePath: originWhPath,
        counterparty: lbl.supplierName,
        weightKg: lbl.weightKg,
        details: [lbl.lotNumber ? `پارت ${lbl.lotNumber}` : '', lbl.notes].filter(Boolean).join(' — ') || undefined,
      });
    }

    // 2. Linked Purchase Invoice
    const purInv = lbl.purchaseInvoiceId ? invoiceMap.get(lbl.purchaseInvoiceId) : undefined;
    if (purInv) {
      events.push({
        id: `ev-pur-${purInv.id}`,
        date: purInv.date,
        stage: 'purchase_invoice',
        title: 'ثبت فاکتور خرید مرتبط',
        reference: `فاکتور خرید #${purInv.invoiceNumber}`,
        counterparty: purInv.contactName,
        weightKg: lbl.weightKg,
      });
    }

    // 3. Inter-Warehouse Transfers (from label history or transfers collection)
    if (lbl.transferHistory && lbl.transferHistory.length > 0) {
      lbl.transferHistory.forEach((th, idx) => {
        events.push({
          id: `ev-th-${th.id || idx}`,
          date: th.date,
          stage: 'transfer',
          title: `انتقال بین انبارها (#${th.transferNumber})`,
          reference: `حواله انتقال #${th.transferNumber}`,
          warehousePath: `${th.fromWarehousePath} ← ${th.toWarehousePath}`,
          weightKg: lbl.weightKg,
          details: th.notes,
        });
      });
    } else {
      warehouseTransfers.forEach((tr) => {
        const hit = tr.items.some((it) => it.qrCodes?.includes(lbl.qrCode));
        if (!hit) return;
        events.push({
          id: `ev-tr-${tr.id}`,
          date: tr.date,
          stage: 'transfer',
          title: `انتقال بین انبارها (#${tr.transferNumber})`,
          reference: `حواله انتقال #${tr.transferNumber}`,
          warehousePath: `${tr.fromWarehousePath || getWarehouseFullPath(tr.fromWarehouseId, warehouses)} ← ${
            tr.toWarehousePath || getWarehouseFullPath(tr.toWarehouseId, warehouses)
          }`,
          weightKg: lbl.weightKg,
          details: tr.notes,
        });
      });
    }

    // 4. Stocktaking Adjustments referencing this QR
    (product?.stockAdjustments || []).forEach((adj, idx) => {
      if (!adj.qrCodes || !adj.qrCodes.includes(lbl.qrCode)) return;
      events.push({
        id: `ev-adj-${adj.id || idx}`,
        date: adj.date,
        stage: 'stocktaking',
        title: adj.diffQty >= 0 ? 'انبارگردانی (مازاد / بازیابی لیبل)' : 'انبارگردانی (کسری لیبل)',
        reference: adj.voucherNumber ? `سند #${adj.voucherNumber}` : `ADJ-${idx + 1}`,
        warehousePath: adj.warehousePath || currentWhPath,
        weightKg: lbl.weightKg,
        details: adj.reason,
      });
    });

    // 5. Dispatch Order / Bijak
    const disp = lbl.dispatchOrderId ? dispatchMap.get(lbl.dispatchOrderId) : undefined;
    if (disp || lbl.status === 'dispatched' || lbl.status === 'reserved') {
      events.push({
        id: `ev-disp-${disp?.id || lbl.id}`,
        date: lbl.dispatchedDate || disp?.date || lbl.entryDate,
        stage: 'dispatch',
        title:
          lbl.status === 'dispatched'
            ? 'خروج قطعی با حواله خروج / بیجک'
            : 'رزرو شده در حواله خروج',
        reference: disp ? `حواله #${disp.dispatchNumber}` : lbl.dispatchNumber ? `حواله #${lbl.dispatchNumber}` : lbl.qrCode,
        warehousePath: currentWhPath,
        counterparty: lbl.dispatchedToContactName || disp?.contactName,
        weightKg: lbl.weightKg,
        details: disp?.warehouseNotes,
      });
    }

    // 6. Final Sales Invoice
    const saleInv = lbl.finalInvoiceId
      ? invoiceMap.get(lbl.finalInvoiceId)
      : disp?.finalInvoiceId
      ? invoiceMap.get(disp.finalInvoiceId)
      : undefined;
    if (saleInv) {
      events.push({
        id: `ev-sale-${saleInv.id}`,
        date: saleInv.date,
        stage: 'sales_invoice',
        title: 'صدور فاکتور فروش نهایی',
        reference: `فاکتور فروش #${saleInv.invoiceNumber}`,
        counterparty: saleInv.contactName,
        weightKg: lbl.weightKg,
      });
    }

    const stageOrder: Record<LabelLifecycleEvent['stage'], number> = {
      entry: 1,
      receipt: 1,
      purchase_invoice: 2,
      transfer: 3,
      stocktaking: 4,
      dispatch: 5,
      sales_invoice: 6,
    };

    events.sort((a, b) => {
      const dCmp = (a.date || '').localeCompare(b.date || '');
      if (dCmp !== 0) return dCmp;
      return stageOrder[a.stage] - stageOrder[b.stage];
    });

    return {
      label: lbl,
      referenceCode: refCode,
      product,
      currentWarehousePath: currentWhPath,
      events,
    };
  });
}
