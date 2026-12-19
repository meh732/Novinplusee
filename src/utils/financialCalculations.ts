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
} from '../types/accounting';
import { getWarehouseFullPath } from './warehouseUtils';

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
            (item.tafsiliTitle === contact.name &&
              (item.accountCode === '10301' ||
                item.accountCode === '30101' ||
                item.accountCode.startsWith('403'))));

        const isMatchedManual =
          !v.isAutoGenerated &&
          ((item.contactId && item.contactId === contact.id) ||
            (item.tafsiliId && item.tafsiliId === contact.id) ||
            (item.tafsiliTitle && item.tafsiliTitle === contact.name) ||
            (item.description &&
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
            docType = linkedCheque?.type === 'receive' ? 'چک دریافتی' : 'چک پرداختی';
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

  // Sort chronologically by date, keeping initial balance always at row #1
  rows.sort((a, b) => {
    if (a.id.startsWith('init-')) return -1;
    if (b.id.startsWith('init-')) return 1;
    return a.date.localeCompare(b.date);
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
        .forEach((c) => {
          rows.push({
            id: `inv-cash-${inv.id}-${c.cashId}`,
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
        .forEach((b) => {
          rows.push({
            id: `inv-bank-${inv.id}-${b.bankId}`,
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
            (item.tafsiliTitle && item.tafsiliTitle === bank.title));

        const isMatchedManual =
          !v.isAutoGenerated &&
          item.accountCode.startsWith('101') &&
          ((item.tafsiliId && item.tafsiliId === bank.id) ||
            (item.tafsiliTitle && item.tafsiliTitle === bank.title) ||
            (item.description && item.description.includes(bank.title)));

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
        (ch.passedBankId === bank.id || ch.bankAccountId === bank.id) &&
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
    return a.date.localeCompare(b.date);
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
    const item = inv.items.find((i) => i.productId === product.id);
    if (!item) return;
    if (inv.type === 'purchase' || inv.type === 'sales_return') {
      invoiceAndAdjDelta += item.quantity;
      if (inv.type === 'purchase' && item.unitPrice > 0) {
        latestPurchasePrice = item.unitPrice;
      }
    } else if (inv.type === 'sales' || inv.type === 'purchase_return') {
      invoiceAndAdjDelta -= item.quantity;
    }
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

  const impliedInitialStock = Math.max(0, (Number(product.stockQuantity) || 0) - invoiceAndAdjDelta);
  const explicitInitStock = Number(product.initialStock) || 0;
  const effectiveInitialStock = explicitInitStock > 0 ? explicitInitStock : impliedInitialStock;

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

  // 2. Purchases, Sales, and Returns
  invoices.forEach((inv) => {
    const item = inv.items.find((i) => i.productId === product.id);
    if (!item) return;

    const fabricMeta = item.fabricDetails
      ? `${item.fabricDetails.rollCount} طاقه/کامپکت${
          item.fabricDetails.colors && item.fabricDetails.colors.length > 0
            ? ` (${item.fabricDetails.colors.join('، ')})`
            : ''
        }${item.fabricDetails.dispatchNumber ? ` — حواله #${item.fabricDetails.dispatchNumber}` : ''}`
      : undefined;

    if (inv.type === 'purchase') {
      rows.push({
        id: `inv-pur-${inv.id}`,
        date: inv.date,
        documentType: 'فاکتور خرید',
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
        id: `inv-sale-${inv.id}`,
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
        id: `inv-ret-sale-${inv.id}`,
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
        id: `inv-ret-pur-${inv.id}`,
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

  rows.sort((a, b) => {
    if (a.id.startsWith('init-')) return -1;
    if (b.id.startsWith('init-')) return 1;
    return a.date.localeCompare(b.date);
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
    runningQty += r.inQuantity - r.outQuantity;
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
    periodInQty: Math.max(0, totalInQty - effectiveInitialStock),
    totalInQty,
    totalOutQty,
    currentStock: runningQty,
    currentStockValue: Math.round(runningQty * finalUnitCost),
    effectiveBuyPrice: finalUnitCost,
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
 * - Fabric roll/compact QR label entries & warehouse dispatches (by weight & warehouse hierarchy)
 * - Direct purchase/sales/return invoice movements (not already tracked via fabric labels)
 * - Stocktaking adjustments
 * Supports filtering by parent warehouse (automatically includes all nested sub-warehouses), product, direction, and Shamsi date range.
 */
export function calculateWarehouseMovements(
  warehouses: Warehouse[],
  products: Product[],
  invoices: Invoice[],
  fabricLabels: FabricLabel[],
  dispatchOrders: DispatchOrder[],
  filters: WarehouseMovementFilters = {}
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

  // Resolve allowed warehouse IDs (selected warehouse + all nested children)
  let allowedWarehouseIds: Set<string> | null = null;
  if (filters.warehouseId && filters.warehouseId !== 'all') {
    allowedWarehouseIds = new Set<string>([filters.warehouseId]);
    let grew = true;
    while (grew) {
      grew = false;
      warehouses.forEach((w) => {
        if (w.parentId && allowedWarehouseIds!.has(w.parentId) && !allowedWarehouseIds!.has(w.id)) {
          allowedWarehouseIds!.add(w.id);
          grew = true;
        }
      });
    }
  }

  const rawRows: WarehouseMovementRow[] = [];
  const labelPurchaseInvoiceIds = new Set<string>();
  const labelDispatchIds = new Set<string>();

  // 1. Fabric Labels (exact roll/compact entries & dispatches by warehouse, color, and weight)
  fabricLabels.forEach((lbl) => {
    const prod = productMap.get(lbl.productId);
    const whPath = lbl.warehousePath || getWarehouseFullPath(lbl.warehouseId, warehouses) || 'انبار مرکزی';
    const pkgText = lbl.packageType === 'roll' ? 'طاقه' : 'کامپکت';
    const weight = Number(lbl.weightKg) || 0;
    if (lbl.purchaseInvoiceId) labelPurchaseInvoiceIds.add(lbl.purchaseInvoiceId);
    if (lbl.dispatchOrderId) labelDispatchIds.add(lbl.dispatchOrderId);

    // Entry row (ورود طاقه به انبار)
    const entryTypeLabel =
      lbl.entryType === 'production'
        ? 'ورود از تولید (طاقه)'
        : lbl.entryType === 'opening'
        ? 'موجودی اول دوره (طاقه)'
        : lbl.entryType === 'transfer'
        ? 'انتقال به انبار (طاقه)'
        : 'ورود خرید به انبار (طاقه)';

    rawRows.push({
      id: `lbl-in-${lbl.id}`,
      date: lbl.entryDate || 'ابتدای دوره',
      warehouseId: lbl.warehouseId || 'wh-main',
      warehousePath: whPath,
      productId: lbl.productId,
      productCode: lbl.productCode || prod?.code || '-',
      productTitle: lbl.productTitle || prod?.title || '-',
      colorName: lbl.colorName || '-',
      packageLabel: pkgText,
      qrOrRef: lbl.qrCode,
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

    // Exit row if dispatched (خروج طاقه از انبار)
    if (lbl.status === 'dispatched') {
      const disp = lbl.dispatchOrderId ? dispatchMap.get(lbl.dispatchOrderId) : undefined;
      rawRows.push({
        id: `lbl-out-${lbl.id}`,
        date: lbl.dispatchedDate || disp?.date || lbl.entryDate,
        warehouseId: lbl.warehouseId || 'wh-main',
        warehousePath: whPath,
        productId: lbl.productId,
        productCode: lbl.productCode || prod?.code || '-',
        productTitle: lbl.productTitle || prod?.title || '-',
        colorName: lbl.colorName || '-',
        packageLabel: pkgText,
        qrOrRef: lbl.qrCode,
        documentType: disp?.finalInvoiceNumber
          ? `خروج حواله #${disp.dispatchNumber} (فاکتور ${disp.finalInvoiceNumber})`
          : lbl.dispatchNumber
          ? `خروج حواله / بیجک #${lbl.dispatchNumber}`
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

  // 2. Direct Invoices (skip sales invoices created from dispatches & purchase invoices already logged via fabricLabels)
  invoices.forEach((inv) => {
    if (inv.type === 'sales' && inv.dispatchOrderId && labelDispatchIds.has(inv.dispatchOrderId)) {
      return;
    }
    if (inv.type === 'purchase' && labelPurchaseInvoiceIds.has(inv.id)) {
      return;
    }

    inv.items.forEach((item, idx) => {
      const prod = productMap.get(item.productId);
      const isIn = inv.type === 'purchase' || inv.type === 'sales_return';
      const docType =
        inv.type === 'purchase'
          ? 'ورود فاکتور خرید'
          : inv.type === 'sales'
          ? 'خروج فاکتور فروش'
          : inv.type === 'sales_return'
          ? 'ورود مرجوعی فروش'
          : 'خروج مرجوعی خرید';

      rawRows.push({
        id: `inv-mv-${inv.id}-${idx}`,
        date: inv.date,
        warehouseId: 'wh-general',
        warehousePath: prod?.warehouseLocation || 'انبار عمومی / فاکتور',
        productId: item.productId,
        productCode: item.productCode || prod?.code || '-',
        productTitle: item.productTitle || prod?.title || '-',
        colorName: item.fabricDetails?.colors?.join('، ') || '-',
        packageLabel: item.fabricDetails?.rollCount
          ? `${item.fabricDetails.rollCount} طاقه`
          : item.unit || prod?.unit || 'عدد',
        qrOrRef: inv.dispatchNumber ? `حواله #${inv.dispatchNumber}` : `فاکتور ${inv.invoiceNumber}`,
        documentType: docType,
        documentNumber: inv.invoiceNumber,
        contactName: inv.contactName,
        direction: isIn ? 'in' : 'out',
        unit: item.unit || prod?.unit || 'عدد',
        inQty: isIn ? Number(item.quantity) || 0 : 0,
        outQty: !isIn ? Number(item.quantity) || 0 : 0,
        runningBalance: 0,
        notes: item.description || inv.notes,
      });
    });
  });

  // 3. Stocktaking Adjustments
  products.forEach((prod) => {
    (prod.stockAdjustments || []).forEach((adj, idx) => {
      const diff = Number(adj.diffQty) || 0;
      if (diff === 0) return;
      const isIn = diff > 0;
      rawRows.push({
        id: `adj-mv-${prod.id}-${adj.id || idx}`,
        date: adj.date,
        warehouseId: 'wh-general',
        warehousePath: prod.warehouseLocation || 'انبار عمومی',
        productId: prod.id,
        productCode: prod.code,
        productTitle: prod.title,
        colorName: '-',
        packageLabel: prod.unit,
        qrOrRef: adj.voucherNumber ? `سند ${adj.voucherNumber}` : 'تعدیل انبارگردانی',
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

  // Apply structural filters (warehouse + product + search) before chronological running balance
  const q = (filters.search || '').trim().toLowerCase();
  const baseFiltered = rawRows.filter((r) => {
    if (allowedWarehouseIds && !allowedWarehouseIds.has(r.warehouseId)) return false;
    if (filters.productId && filters.productId !== 'all' && r.productId !== filters.productId) return false;
    if (q) {
      const hay = `${r.productTitle} ${r.productCode} ${r.warehousePath} ${r.colorName} ${r.qrOrRef} ${r.contactName} ${r.documentType} ${r.documentNumber}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  // Sort chronologically (opening first, then date ascending, then IN before OUT on same date)
  baseFiltered.sort((a, b) => {
    const aOpen = a.date === 'ابتدای دوره' ? 0 : 1;
    const bOpen = b.date === 'ابتدای دوره' ? 0 : 1;
    if (aOpen !== bOpen) return aOpen - bOpen;
    const cmp = a.date.localeCompare(b.date);
    if (cmp !== 0) return cmp;
    if (a.direction !== b.direction) return a.direction === 'in' ? -1 : 1;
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
