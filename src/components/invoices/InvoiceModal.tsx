import React, { useState, useEffect, useMemo } from 'react';
import {
  DispatchOrder,
  FabricLabel,
  Invoice,
  InvoiceItem,
  InvoiceType,
  MultiSettlement,
  ChequePayment,
  ProductKind,
  WarehouseReceipt
} from '../../types/accounting';
import { useAccounting } from '../../context/AccountingContext';
import {
  getCurrentShamsiDate,
  formatCurrency,
  formatNumberWithCommas,
  parseNumberFromInput
} from '../../utils/dateUtils';
import {
  FABRIC_SECONDARY_UNITS,
  GENERAL_SELECTABLE_UNITS,
  YARN_PRIMARY_UNIT,
  YARN_SECONDARY_UNIT,
  getDefaultFabricPackageType,
  getProductKind,
  isFabricProduct,
  isYarnProduct,
} from '../../utils/productUnits';
import { buildWarehouseTree, flattenWarehouseTree } from '../../utils/warehouseUtils';
import { getNextInvoiceNumber } from '../../utils/sequenceUtils';
import { ShamsiDateInput } from '../common/ShamsiDateInput';
import {
  X,
  Plus,
  Trash2,
  Receipt,
  ShoppingCart,
  DollarSign,
  Landmark,
  CreditCard,
  FileCheck,
  UserPlus,
  CornerDownLeft,
  Split,
  CheckCircle2,
  AlertCircle,
  HelpCircle,
  Tag,
  PackagePlus,
  Printer,
  Scale,
  QrCode,
  Warehouse as WarehouseIcon
} from 'lucide-react';
import { SearchableProductSelect } from '../common/SearchableProductSelect';

interface InvoiceModalProps {
  initialType?: InvoiceType;
  skipTypeSelector?: boolean;
  invoiceToEdit?: Invoice | null;
  prefillFromDispatch?: DispatchOrder | null;
  prefillFromReceipt?: WarehouseReceipt | null;
  onClose: () => void;
  onSavedAndPrint?: (invoice: Invoice) => void;
  onDispatchInvoiceSaved?: (invoice: Invoice) => void;
  onPurchaseLabelsGenerated?: (labels: FabricLabel[], invoice: Invoice) => void;
}

export const InvoiceModal: React.FC<InvoiceModalProps> = ({
  initialType = 'sales',
  skipTypeSelector = false,
  invoiceToEdit,
  prefillFromDispatch,
  prefillFromReceipt,
  onClose,
  onSavedAndPrint,
  onDispatchInvoiceSaved,
  onPurchaseLabelsGenerated,
}) => {
  const {
    contacts,
    products,
    productCategories,
    bankAccounts,
    warehouses,
    fabricLabels,
    warehouseReceipts,
    settings,
    addInvoice,
    updateInvoice,
    completeDispatchWithInvoice,
    invoices,
    financialYears,
    dispatchOrders,
    addContact,
    addProduct
  } = useAccounting();

  const flatWarehouses = useMemo(
    () => flattenWarehouseTree(buildWarehouseTree(warehouses, fabricLabels)),
    [warehouses, fabricLabels]
  );

  const [linkedDispatch, setLinkedDispatch] = useState<DispatchOrder | null>(
    prefillFromDispatch || null
  );
  const [linkedReceipt, setLinkedReceipt] = useState<WarehouseReceipt | null>(
    prefillFromReceipt || null
  );
  const [selectedWarehouseId, setSelectedWarehouseId] = useState<string>(
    prefillFromReceipt?.warehouseId ||
      invoiceToEdit?.warehouseId ||
      warehouses[0]?.id ||
      'wh-main'
  );
  const [formError, setFormError] = useState<string | null>(null);

  // Mobile active tab view
  const [mobileTab, setMobileTab] = useState<'info' | 'items' | 'settlement'>('items');

  // Show Purchase vs Sales selector FIRST when creating a blank invoice
  const [showTypeSelector, setShowTypeSelector] = useState<boolean>(
    !invoiceToEdit && !prefillFromDispatch && !prefillFromReceipt && !skipTypeSelector
  );

  const allowSalesWithoutDispatch = Boolean(settings.warehouseWorkflow?.allowSalesWithoutDispatch);
  const continueInvoiceAcrossYears = Boolean(settings.numbering?.continueInvoiceNumberAcrossYears);
  const computeNextInvoiceNo = (type: InvoiceType) =>
    getNextInvoiceNumber(invoices, {
      type,
      activeFiscalYear: settings.financialYear,
      continueAcrossYears: continueInvoiceAcrossYears,
      financialYears,
    });

  // Invoice basic details
  const [invoiceType, setInvoiceType] = useState<InvoiceType>(
    invoiceToEdit?.type || (prefillFromReceipt ? 'purchase' : initialType)
  );
  const [invoiceNumber, setInvoiceNumber] = useState<number>(() => {
    if (invoiceToEdit) return invoiceToEdit.invoiceNumber;
    return computeNextInvoiceNo((prefillFromReceipt ? 'purchase' : initialType) as InvoiceType);
  });

  const hideFabricInSalesPicker =
    !invoiceToEdit &&
    invoiceType === 'sales' &&
    !allowSalesWithoutDispatch &&
    (!linkedDispatch || linkedDispatch.status !== 'warehouse_finalized');

  const selectableProducts = useMemo(() => {
    if (hideFabricInSalesPicker) {
      return products.filter((p) => !isFabricProduct(p));
    }
    return products;
  }, [products, hideFabricInSalesPicker]);
  const [date, setDate] = useState<string>(
    invoiceToEdit?.date || prefillFromReceipt?.date || getCurrentShamsiDate()
  );
  const [dueDate] = useState<string>(invoiceToEdit?.dueDate || '');
  const [selectedContactId, setSelectedContactId] = useState<string>(
    invoiceToEdit?.contactId ||
      prefillFromDispatch?.contactId ||
      prefillFromReceipt?.supplierId ||
      ''
  );
  const [notes, setNotes] = useState<string>(
    invoiceToEdit?.notes ||
      (prefillFromDispatch
        ? `صادر شده بر مبنای حواله خروج / بیجک #${prefillFromDispatch.dispatchNumber}${
            prefillFromDispatch.notes ? ` - ${prefillFromDispatch.notes}` : ''
          }`
        : prefillFromReceipt
        ? `صادر شده بر مبنای رسید انبار #${prefillFromReceipt.receiptNumber} (${prefillFromReceipt.warehousePath})${
            prefillFromReceipt.notes ? ` - ${prefillFromReceipt.notes}` : ''
          }`
        : '')
  );
  const [invoiceDiscount, setInvoiceDiscount] = useState<number>(invoiceToEdit?.totalInvoiceDiscount || 0);

  // Quick contact inline add state
  const [showQuickContact, setShowQuickContact] = useState(false);
  const [quickContactName, setQuickContactName] = useState('');
  const [quickContactPhone, setQuickContactPhone] = useState('');

  // Quick product inline add state (selectable units — no free-text typing)
  const [showQuickProduct, setShowQuickProduct] = useState(false);
  const [quickProductTitle, setQuickProductTitle] = useState('');
  const [quickProductKind, setQuickProductKind] = useState<ProductKind>('fabric');
  const [quickProductUnit, setQuickProductUnit] = useState('کیلوگرم');
  const [quickProductSecondaryUnit, setQuickProductSecondaryUnit] = useState('طاقه');
  const [quickProductBuyPrice, setQuickProductBuyPrice] = useState<number>(0);
  const [quickProductSalePrice, setQuickProductSalePrice] = useState<number>(0);
  const [quickProductInitialStock, setQuickProductInitialStock] = useState<number>(0);

  // Keyboard shortcut hints toggle
  const [showKeyboardHelp, setShowKeyboardHelp] = useState(false);

  // Helper: convert a weighed WarehouseReceipt into Purchase Invoice items (grouped by product with full roll details)
  const buildItemsFromReceipt = (rcp: WarehouseReceipt): InvoiceItem[] => {
    const grouped = new Map<
      string,
      {
        productId: string;
        productCode?: string;
        productTitle: string;
        totalWeightKg: number;
        packageCount: number;
        pkgTypes: Set<string>;
        colors: Set<string>;
        rolls: NonNullable<InvoiceItem['fabricDetails']>['rolls'];
      }
    >();

    rcp.items.forEach((it) => {
      const key = it.productId;
      const existing = grouped.get(key) || {
        productId: it.productId,
        productCode: it.productCode,
        productTitle: it.productTitle,
        totalWeightKg: 0,
        packageCount: 0,
        pkgTypes: new Set<string>(),
        colors: new Set<string>(),
        rolls: [],
      };
      existing.totalWeightKg += Number(it.weightKg) || 0;
      existing.packageCount += Number(it.packageCount) || 1;
      const pkgFa =
        it.packageType === 'compact'
          ? 'کامپکت'
          : it.packageType === 'roll'
          ? 'طاقه'
          : it.packageType === 'carton'
          ? 'کارتن'
          : 'واحد';
      existing.pkgTypes.add(pkgFa);
      if (it.colorName) existing.colors.add(it.colorName);
      if (it.qrCode && (it.packageType === 'roll' || it.packageType === 'compact')) {
        existing.rolls!.push({
          qrCode: it.qrCode,
          colorName: it.colorName || 'خام',
          packageType: it.packageType,
          weightKg: Number(it.weightKg) || 0,
          warehousePath: rcp.warehousePath,
        });
      }
      grouped.set(key, existing);
    });

    const taxPct = settings.enableTax !== false ? (settings.defaultTaxRate ?? 10) : 0;
    return Array.from(grouped.values()).map((g, idx) => {
      const prd = products.find((p) => p.id === g.productId);
      const qty = Number(g.totalWeightKg.toFixed(2));
      const unitPrice = prd?.buyPrice || 0;
      const gross = Math.round(qty * unitPrice);
      const taxAmount = Math.round((gross * taxPct) / 100);
      const pkgLabel = Array.from(g.pkgTypes).join('/');
      const colorsArr = Array.from(g.colors);
      return {
        id: `itm-rcp-${Date.now()}-${idx}`,
        productId: g.productId,
        productCode: g.productCode || prd?.code,
        productTitle: g.productTitle || prd?.title || 'کالا',
        unit: prd?.unit || 'کیلوگرم',
        quantity: qty,
        unitPrice,
        discountPercent: 0,
        discountAmount: 0,
        taxPercent: taxPct,
        taxAmount,
        totalPrice: gross + taxAmount,
        description: `رسید انبار #${rcp.receiptNumber} (${g.packageCount} ${pkgLabel}${
          colorsArr.length ? ` - ${colorsArr.join('، ')}` : ''
        })`,
        fabricDetails:
          g.rolls && g.rolls.length > 0
            ? {
                rollCount: g.rolls.length,
                packageType: pkgLabel,
                colors: colorsArr,
                rolls: g.rolls,
              }
            : undefined,
      };
    });
  };

  // Invoice Items
  const [items, setItems] = useState<InvoiceItem[]>(() => {
    if (invoiceToEdit && invoiceToEdit.items.length > 0) {
      return invoiceToEdit.items;
    }
    if (prefillFromDispatch) {
      const dispatchLinesWithRolls = prefillFromDispatch.lines.filter((ln) => ln.actualWeightKg > 0);
      const sourceLines =
        dispatchLinesWithRolls.length > 0 ? dispatchLinesWithRolls : prefillFromDispatch.lines;
      if (sourceLines.length > 0) {
        return sourceLines.map((ln, idx) => {
          const prd = products.find((p) => p.id === ln.productId);
          const rolls = prefillFromDispatch.scannedRolls.filter((r) => r.lineId === ln.id);
          const qty =
            ln.actualWeightKg > 0 ? Number(ln.actualWeightKg.toFixed(2)) : Number(ln.requestedCount) || 1;
          const unitPrice = Number(ln.unitPrice) || 0;
          const gross = Math.round(qty * unitPrice);
          const discountPercent = ln.discountPercent || 0;
          const discountAmount = Math.round((gross * discountPercent) / 100);
          const afterDiscount = Math.max(0, gross - discountAmount);
          const taxPercent = ln.taxPercent || 0;
          const taxAmount = Math.round((afterDiscount * taxPercent) / 100);
          const totalPrice = afterDiscount + taxAmount;
          const uniqueColors = Array.from(new Set(rolls.map((r) => r.colorName).filter(Boolean)));
          const pkgLabel =
            ln.packageType === 'roll'
              ? 'طاقه'
              : ln.packageType === 'compact'
              ? 'کامپکت'
              : 'طاقه/کامپکت';

          return {
            id: `itm-dsp-${Date.now()}-${idx}`,
            productId: ln.productId,
            productCode: ln.productCode || prd?.code,
            productTitle: ln.productTitle,
            unit: prd?.unit || 'کیلوگرم',
            quantity: qty,
            unitPrice,
            discountPercent,
            discountAmount,
            taxPercent,
            taxAmount,
            totalPrice,
            description: `حواله #${prefillFromDispatch.dispatchNumber} (${rolls.length} ${pkgLabel}${
              uniqueColors.length ? ` - ${uniqueColors.join('، ')}` : ''
            })`,
            fabricDetails:
              rolls.length > 0
                ? {
                    rollCount: rolls.length,
                    packageType: pkgLabel,
                    colors: uniqueColors,
                    dispatchNumber: prefillFromDispatch.dispatchNumber,
                    rolls: rolls.map((r) => ({
                      qrCode: r.qrCode,
                      colorName: r.colorName,
                      packageType: r.packageType,
                      weightKg: r.weightKg,
                      warehousePath: r.warehousePath,
                    })),
                  }
                : undefined,
          };
        });
      }
    }
    if (prefillFromReceipt && prefillFromReceipt.items.length > 0) {
      return buildItemsFromReceipt(prefillFromReceipt);
    }
    return [
      {
        id: `item-${Date.now()}-1`,
        productId: '',
        productTitle: '',
        unit: 'کیلوگرم',
        quantity: 1,
        unitPrice: 0,
        discountPercent: 0,
        discountAmount: 0,
        taxPercent: settings.defaultTaxRate ?? 10,
        taxAmount: 0,
        totalPrice: 0,
      },
    ];
  });

  // Multi-Settlement State
  const [cashList, setCashList] = useState<{ cashId: string; cashTitle: string; amount: number }[]>(
    invoiceToEdit?.settlement?.cashPayments || []
  );
  const [bankList, setBankList] = useState<
    { bankId: string; bankTitle: string; amount: number; trackingCode?: string }[]
  >(invoiceToEdit?.settlement?.bankPayments || []);
  const [chequeList, setChequeList] = useState<ChequePayment[]>(
    invoiceToEdit?.settlement?.chequePayments || []
  );
  const [discountSettlement, setDiscountSettlement] = useState<number>(
    invoiceToEdit?.settlement?.discountAmount || 0
  );

  // Show all contacts, sorted with matching type first so any custom contact can be selected for Purchase or Sales
  const isPurchaseMode = invoiceType === 'purchase' || invoiceType === 'purchase_return';
  const availableContacts = [...contacts].sort((a, b) => {
    const aPreferred = isPurchaseMode
      ? a.type === 'supplier' || a.type === 'both'
      : a.type === 'customer' || a.type === 'both';
    const bPreferred = isPurchaseMode
      ? b.type === 'supplier' || b.type === 'both'
      : b.type === 'customer' || b.type === 'both';
    if (aPreferred && !bPreferred) return -1;
    if (!aPreferred && bPreferred) return 1;
    return 0;
  });

  // Auto select first contact if none selected
  useEffect(() => {
    if (!selectedContactId && availableContacts.length > 0) {
      setSelectedContactId(availableContacts[0].id);
    }
  }, [invoiceType, availableContacts, selectedContactId]);

  // Recalculate row amounts
  const updateItemField = (index: number, field: keyof InvoiceItem, val: any) => {
    setItems((prev) => {
      const next = [...prev];
      const row = { ...next[index], [field]: val };

      if (field === 'productId') {
        const prd = products.find((p) => p.id === val);
        if (prd) {
          row.productTitle = prd.title;
          row.productCode = prd.code;
          row.unit = prd.unit || 'کیلوگرم';
          row.unitPrice = isPurchaseMode ? prd.buyPrice : prd.salePrice;
          if (!isYarnProduct(prd) && !linkedReceipt) {
            const defPkg = getDefaultFabricPackageType(prd) === 'compact' ? 'کامپکت' : 'طاقه';
            row.fabricDetails = {
              rollCount: 1,
              packageType: row.fabricDetails?.packageType || defPkg,
              colors: row.fabricDetails?.colors?.length ? row.fabricDetails.colors : ['خام'],
            };
          } else if (isYarnProduct(prd)) {
            row.fabricDetails = undefined;
          }
        }
      }

      // Calculations
      const sub = (row.quantity || 0) * (row.unitPrice || 0);
      const discAmt = row.discountPercent > 0 ? (sub * row.discountPercent) / 100 : (row.discountAmount || 0);
      const afterDisc = Math.max(0, sub - discAmt);
      const taxAmt = row.taxPercent > 0 ? (afterDisc * row.taxPercent) / 100 : 0;
      const total = afterDisc + taxAmt;

      row.discountAmount = Math.round(discAmt);
      row.taxAmount = Math.round(taxAmt);
      row.totalPrice = Math.round(total);

      next[index] = row;
      return next;
    });
  };

  const updateItemFabricMeta = (index: number, patch: { packageType?: string; color?: string }) => {
    setItems((prev) =>
      prev.map((row, idx) => {
        if (idx !== index) return row;
        const current = row.fabricDetails || { rollCount: 1, packageType: 'طاقه', colors: ['خام'] };
        return {
          ...row,
          fabricDetails: {
            ...current,
            packageType: patch.packageType !== undefined ? patch.packageType : current.packageType,
            colors: patch.color !== undefined ? [patch.color] : current.colors,
          },
        };
      })
    );
  };

  const addItemRow = (focusNewRow = true) => {
    const newId = `item-${Date.now()}-${items.length + 1}`;
    setItems((prev) => [
      ...prev,
      {
        id: newId,
        productId: '',
        productTitle: '',
        unit: 'عدد',
        quantity: 1,
        unitPrice: 0,
        discountPercent: 0,
        discountAmount: 0,
        taxPercent: settings.defaultTaxRate ?? 10,
        taxAmount: 0,
        totalPrice: 0,
      },
    ]);

    if (focusNewRow) {
      setTimeout(() => {
        const el = document.getElementById(`input-item-${items.length}-product`);
        if (el) {
          el.focus();
        }
      }, 60);
    }
  };

  const removeItemRow = (index: number) => {
    if (items.length <= 1) {
      // Clear single row instead of deleting
      setItems([
        {
          id: `item-${Date.now()}-1`,
          productId: '',
          productTitle: '',
          unit: 'عدد',
          quantity: 1,
          unitPrice: 0,
          discountPercent: 0,
          discountAmount: 0,
          taxPercent: settings.defaultTaxRate ?? 10,
          taxAmount: 0,
          totalPrice: 0,
        },
      ]);
      return;
    }
    setItems((prev) => prev.filter((_, idx) => idx !== index));
  };

  // Grand Totals Calculation
  const subTotal = items.reduce((sum, item) => sum + (item.quantity || 0) * (item.unitPrice || 0), 0);
  const totalItemsDiscount = items.reduce((sum, item) => sum + (item.discountAmount || 0), 0);
  const totalTax = items.reduce((sum, item) => sum + (item.taxAmount || 0), 0);
  const grandTotal = Math.max(0, subTotal - totalItemsDiscount - invoiceDiscount + totalTax);

  // Settlement Calculations
  const totalCashPaid = cashList.reduce((sum, c) => sum + (c.amount || 0), 0);
  const totalBankPaid = bankList.reduce((sum, b) => sum + (b.amount || 0), 0);
  const totalCheques = chequeList.reduce((sum, ch) => sum + (ch.amount || 0), 0);
  const totalPaid = totalCashPaid + totalBankPaid + totalCheques + discountSettlement;
  const isOverpaid = totalPaid > grandTotal;
  const overpaidAmount = isOverpaid ? totalPaid - grandTotal : 0;
  const remainingCredit = isOverpaid ? 0 : grandTotal - totalPaid;
  const isSettlementBalanced = !isOverpaid && totalPaid + remainingCredit === grandTotal;

  // ----------------------------------------------------
  // MULTI-BANK & SETTLEMENT HELPERS
  // ----------------------------------------------------
  // Auto-balance settlement if overpaid or unbalanced
  const handleAutoBalanceSettlement = () => {
    if (!isOverpaid) return;
    let excess = totalPaid - grandTotal;

    // 1. First reduce settlement discount if present
    if (discountSettlement > 0 && excess > 0) {
      const reduce = Math.min(discountSettlement, excess);
      setDiscountSettlement((prev) => Math.max(0, prev - reduce));
      excess -= reduce;
    }

    // 2. Reduce cheque payments
    if (chequeList.length > 0 && excess > 0) {
      setChequeList((prev) => {
        const next = [...prev];
        for (let i = next.length - 1; i >= 0 && excess > 0; i--) {
          const reduce = Math.min(next[i].amount, excess);
          next[i] = { ...next[i], amount: next[i].amount - reduce };
          excess -= reduce;
        }
        return next;
      });
    }

    // 3. Reduce bank payments
    if (bankList.length > 0 && excess > 0) {
      setBankList((prev) => {
        const next = [...prev];
        for (let i = next.length - 1; i >= 0 && excess > 0; i--) {
          const reduce = Math.min(next[i].amount, excess);
          next[i] = { ...next[i], amount: next[i].amount - reduce };
          excess -= reduce;
        }
        return next;
      });
    }

    // 4. Reduce cash payments
    if (cashList.length > 0 && excess > 0) {
      setCashList((prev) => {
        const next = [...prev];
        for (let i = next.length - 1; i >= 0 && excess > 0; i--) {
          const reduce = Math.min(next[i].amount, excess);
          next[i] = { ...next[i], amount: next[i].amount - reduce };
          excess -= reduce;
        }
        return next;
      });
    }
  };

  // Add another bank account row
  const addBankItem = (targetBankId?: string, defaultAmount?: number) => {
    const banks = bankAccounts.filter((b) => b.type === 'bank' || b.type === 'pos');
    const bAcc = targetBankId ? bankAccounts.find((b) => b.id === targetBankId) : (banks[bankList.length % banks.length] || bankAccounts[0]);
    const fillAmount = defaultAmount !== undefined ? defaultAmount : (remainingCredit > 0 ? remainingCredit : 0);

    setBankList((prev) => [
      ...prev,
      {
        bankId: bAcc?.id || 'bank-1',
        bankTitle: bAcc?.title || 'حساب بانکی',
        amount: fillAmount,
        trackingCode: '',
      },
    ]);
  };

  // Assign remaining balance to a specific bank row
  const assignRemainingToBank = (index: number) => {
    setBankList((prev) =>
      prev.map((item, i) => {
        if (i === index) {
          return { ...item, amount: item.amount + remainingCredit };
        }
        return item;
      })
    );
  };

  // Evenly distribute remaining balance across all existing bank rows
  const splitRemainingAcrossBanks = () => {
    if (bankList.length === 0) {
      // Add all registered banks and split grand total
      const availableBanks = bankAccounts.filter((b) => b.type === 'bank' || b.type === 'pos');
      if (availableBanks.length === 0) return;
      const count = availableBanks.length;
      const portion = Math.floor(grandTotal / count);
      const remainder = grandTotal % count;

      setBankList(
        availableBanks.map((b, idx) => ({
          bankId: b.id,
          bankTitle: b.title,
          amount: portion + (idx === 0 ? remainder : 0),
          trackingCode: '',
        }))
      );
      return;
    }

    // Split among existing bank rows
    const count = bankList.length;
    const totalToSplit = totalBankPaid + remainingCredit;
    const portion = Math.floor(totalToSplit / count);
    const remainder = totalToSplit % count;

    setBankList((prev) =>
      prev.map((item, idx) => ({
        ...item,
        amount: portion + (idx === 0 ? remainder : 0),
      }))
    );
  };

  // Add Cash payment item
  const addCashItem = (defaultAmount?: number) => {
    const cashAccounts = bankAccounts.filter((b) => b.type === 'cash');
    const cashAcc = cashAccounts[cashList.length % (cashAccounts.length || 1)] || bankAccounts[0];
    const fillAmount = defaultAmount !== undefined ? defaultAmount : (remainingCredit > 0 ? remainingCredit : 0);

    setCashList((prev) => [
      ...prev,
      {
        cashId: cashAcc?.id || 'cash-1',
        cashTitle: cashAcc?.title || 'صندوق اصلی',
        amount: fillAmount,
      },
    ]);
  };

  // Assign remaining balance to cash row
  const assignRemainingToCash = (index: number) => {
    setCashList((prev) =>
      prev.map((item, i) => {
        if (i === index) {
          return { ...item, amount: item.amount + remainingCredit };
        }
        return item;
      })
    );
  };

  // Add Cheque item
  const addChequeItem = () => {
    setChequeList((prev) => [
      ...prev,
      {
        id: `chq-${Date.now()}-${prev.length + 1}`,
        chequeNumber: '',
        bankName: 'بانک ملت',
        amount: remainingCredit > 0 ? remainingCredit : 0,
        dueDate: getCurrentShamsiDate(),
        sayadNumber: '',
        status: 'pending',
      },
    ]);
  };

  // Quick helper to settle all remaining with POS/Bank or Cash
  const handleQuickSettleAll = (method: 'pos' | 'cash' | 'clear') => {
    if (method === 'clear') {
      setBankList([]);
      setCashList([]);
      setChequeList([]);
      return;
    }

    if (method === 'cash') {
      const primaryCash = bankAccounts.find((b) => b.type === 'cash') || bankAccounts[0];
      if (primaryCash) {
        setCashList([
          {
            cashId: primaryCash.id,
            cashTitle: primaryCash.title,
            amount: grandTotal,
          },
        ]);
        setBankList([]);
        setChequeList([]);
      }
    } else {
      const primaryBank =
        bankAccounts.find((b) => b.type === 'pos' || b.type === 'bank') || bankAccounts[0];
      if (primaryBank) {
        setBankList([
          {
            bankId: primaryBank.id,
            bankTitle: primaryBank.title,
            amount: grandTotal,
            trackingCode: `POS-${Math.floor(100000 + Math.random() * 900000)}`,
          },
        ]);
        setCashList([]);
        setChequeList([]);
      }
    }
  };

  // ----------------------------------------------------
  // KEYBOARD NAVIGATION (Enter to next field / row)
  // ----------------------------------------------------
  const handleKeyDown = (
    e: React.KeyboardEvent,
    nextTargetId?: string,
    isLastOfRow?: boolean,
    rowIndex?: number
  ) => {
    // Submit with Ctrl+Enter or Cmd+Enter
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      handleSubmit(e as any);
      return;
    }

    // Escape closes modal
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }

    // Enter navigation
    if (e.key === 'Enter') {
      e.preventDefault();

      if (isLastOfRow && rowIndex !== undefined) {
        if (rowIndex === items.length - 1) {
          // Add next row and focus its product input
          addItemRow(true);
        } else {
          // Focus next row product
          const nextRowEl = document.getElementById(`input-item-${rowIndex + 1}-product`);
          if (nextRowEl) {
            nextRowEl.focus();
            if ('select' in nextRowEl && typeof nextRowEl.select === 'function') {
              (nextRowEl as HTMLInputElement).select();
            }
          }
        }
        return;
      }

      if (nextTargetId) {
        const nextEl = document.getElementById(nextTargetId);
        if (nextEl) {
          nextEl.focus();
          if ('select' in nextEl && typeof nextEl.select === 'function') {
            (nextEl as HTMLInputElement).select();
          }
        }
      }
    }
  };

  // Focus and select input on focus
  const handleInputFocus = (e: React.FocusEvent<HTMLInputElement>) => {
    e.target.select();
  };

  // Inline Contact Add
  const handleAddQuickContact = () => {
    if (!quickContactName.trim()) return;
    const newCnt = addContact({
      name: quickContactName.trim(),
      phone: quickContactPhone.trim(),
      mobile: quickContactPhone.trim(),
      type: 'both',
      creditLimit: 100000000,
      initialBalance: 0,
      initialBalanceType: 'debit',
    });
    setSelectedContactId(newCnt.id);
    setQuickContactName('');
    setQuickContactPhone('');
    setShowQuickContact(false);
  };

  // Inline Product Add (with selectable units by product kind)
  const handleAddQuickProduct = () => {
    if (!quickProductTitle.trim()) return;
    const defaultCat = productCategories[0];
    const resolvedUnit =
      quickProductKind === 'fabric'
        ? 'کیلوگرم'
        : quickProductKind === 'yarn'
        ? YARN_PRIMARY_UNIT
        : quickProductUnit || 'عدد';
    const resolvedSecondaryUnit =
      quickProductKind === 'fabric'
        ? quickProductSecondaryUnit === 'کامپکت'
          ? 'کامپکت'
          : 'طاقه'
        : quickProductKind === 'yarn'
        ? YARN_SECONDARY_UNIT
        : undefined;

    const newPrd = addProduct({
      title: quickProductTitle.trim(),
      categoryId: defaultCat?.id || 'cat-1',
      categoryTitle: defaultCat?.title || 'کالاهای عمومی',
      productKind: quickProductKind,
      unit: resolvedUnit,
      secondaryUnit: resolvedSecondaryUnit,
      buyPrice: quickProductBuyPrice || 0,
      salePrice: quickProductSalePrice || quickProductBuyPrice || 0,
      initialStock: quickProductInitialStock || 0,
      stockQuantity: quickProductInitialStock || 0,
      reorderPoint: 5,
    });

    // Put into first empty row or add a new row
    const emptyIdx = items.findIndex((it) => !it.productId && !it.productTitle.trim());
    if (emptyIdx !== -1) {
      updateItemField(emptyIdx, 'productId', newPrd.id);
    } else {
      const price = isPurchaseMode ? newPrd.buyPrice : newPrd.salePrice;
      const taxPct = settings.enableTax !== false ? (settings.defaultTaxRate ?? 10) : 0;
      const taxAmt = Math.round((price * taxPct) / 100);
      setItems((prev) => [
        ...prev,
        {
          id: `item-${Date.now()}-${prev.length + 1}`,
          productId: newPrd.id,
          productCode: newPrd.code,
          productTitle: newPrd.title,
          unit: newPrd.unit || 'کیلوگرم',
          quantity: 1,
          unitPrice: price,
          discountPercent: 0,
          discountAmount: 0,
          taxPercent: taxPct,
          taxAmount: taxAmt,
          totalPrice: price + taxAmt,
          fabricDetails:
            quickProductKind === 'fabric'
              ? {
                  rollCount: 1,
                  packageType: resolvedSecondaryUnit || 'طاقه',
                  colors: ['خام'],
                }
              : undefined,
        },
      ]);
    }

    setQuickProductTitle('');
    setQuickProductBuyPrice(0);
    setQuickProductSalePrice(0);
    setQuickProductInitialStock(0);
    setShowQuickProduct(false);
  };

  // Attach an existing un-invoiced dispatch order directly into a new sales invoice
  const handleAttachDispatchOrder = (dispatchId: string) => {
    if (!dispatchId) {
      setLinkedDispatch(null);
      return;
    }
    const dsp = dispatchOrders.find((d) => d.id === dispatchId);
    if (!dsp) return;
    setLinkedDispatch(dsp);
    setInvoiceType('sales');
    setSelectedContactId(dsp.contactId);
    setNotes((prev) =>
      prev && prev.includes(`#${dsp.dispatchNumber}`)
        ? prev
        : `صادر شده بر مبنای حواله خروج / بیجک #${dsp.dispatchNumber}${
            dsp.notes ? ` - ${dsp.notes}` : ''
          }`
    );

    const dispatchLinesWithRolls = dsp.lines.filter((ln) => ln.actualWeightKg > 0);
    const sourceLines = dispatchLinesWithRolls.length > 0 ? dispatchLinesWithRolls : dsp.lines;
    if (sourceLines.length > 0) {
      setItems(
        sourceLines.map((ln, idx) => {
          const prd = products.find((p) => p.id === ln.productId);
          const rolls = dsp.scannedRolls.filter((r) => r.lineId === ln.id);
          const qty =
            ln.actualWeightKg > 0
              ? Number(ln.actualWeightKg.toFixed(2))
              : Number(ln.requestedCount) || 1;
          const unitPrice = Number(ln.unitPrice) || 0;
          const gross = Math.round(qty * unitPrice);
          const discountPercent = ln.discountPercent || 0;
          const discountAmount = Math.round((gross * discountPercent) / 100);
          const afterDiscount = Math.max(0, gross - discountAmount);
          const taxPercent = ln.taxPercent || 0;
          const taxAmount = Math.round((afterDiscount * taxPercent) / 100);
          const totalPrice = afterDiscount + taxAmount;
          const uniqueColors = Array.from(new Set(rolls.map((r) => r.colorName).filter(Boolean)));
          const pkgLabel =
            ln.packageType === 'roll'
              ? 'طاقه'
              : ln.packageType === 'compact'
              ? 'کامپکت'
              : 'طاقه/کامپکت';

          return {
            id: `itm-dsp-${Date.now()}-${idx}`,
            productId: ln.productId,
            productCode: ln.productCode || prd?.code,
            productTitle: ln.productTitle,
            unit: prd?.unit || 'کیلوگرم',
            quantity: qty,
            unitPrice,
            discountPercent,
            discountAmount,
            taxPercent,
            taxAmount,
            totalPrice,
            description: `حواله #${dsp.dispatchNumber} (${rolls.length} ${pkgLabel}${
              uniqueColors.length ? ` - ${uniqueColors.join('، ')}` : ''
            })`,
            fabricDetails:
              rolls.length > 0
                ? {
                    rollCount: rolls.length,
                    packageType: pkgLabel,
                    colors: uniqueColors,
                    dispatchNumber: dsp.dispatchNumber,
                    rolls: rolls.map((r) => ({
                      qrCode: r.qrCode,
                      colorName: r.colorName,
                      packageType: r.packageType,
                      weightKg: r.weightKg,
                      warehousePath: r.warehousePath,
                    })),
                  }
                : undefined,
          };
        })
      );
    }
    setFormError(null);
  };

  // Attach an existing open Warehouse Receipt directly into a new Purchase Invoice
  const handleAttachWarehouseReceipt = (receiptId: string) => {
    if (!receiptId) {
      setLinkedReceipt(null);
      return;
    }
    const rcp = warehouseReceipts.find((r) => r.id === receiptId);
    if (!rcp) return;
    setLinkedReceipt(rcp);
    setInvoiceType('purchase');
    setSelectedWarehouseId(rcp.warehouseId);
    if (rcp.supplierId) setSelectedContactId(rcp.supplierId);
    if (rcp.date) setDate(rcp.date);
    setNotes((prev) =>
      prev && prev.includes(`#${rcp.receiptNumber}`)
        ? prev
        : `صادر شده بر مبنای رسید انبار #${rcp.receiptNumber} (${rcp.warehousePath})${
            rcp.notes ? ` - ${rcp.notes}` : ''
          }`
    );
    if (rcp.items.length > 0) {
      setItems(buildItemsFromReceipt(rcp));
    }
    setFormError(null);
  };

  // Save invoice handler
  const saveInvoiceProcess = (shouldPrint: boolean) => {
    setFormError(null);
    if (!selectedContactId) {
      setFormError('لطفاً طرف حساب فاکتور را مشخص فرمایید.');
      setMobileTab('info');
      return;
    }

    const rawValidItems = items.filter((it) => (it.productTitle.trim() !== '' || it.productId !== '') && it.quantity > 0);
    if (rawValidItems.length === 0) {
      setFormError('حداقل یک سطر کالا با تعداد معتبر در فاکتور الزامی است.');
      setMobileTab('items');
      return;
    }

    // Settlement Total Validation
    if (isOverpaid) {
      setFormError(
        `خطای تراز تسویه فاکتور: مجموع مبالغ تسویه شده (${formatCurrency(totalPaid, settings.currency)}) مبلغ ${formatCurrency(overpaidAmount, settings.currency)} بیشتر از جمع کل فاکتور (${formatCurrency(grandTotal, settings.currency)}) است. لطفاً مبالغ را اصلاح کنید یا از دکمه «تراز خودکار تسویه» استفاده فرمایید.`
      );
      setMobileTab('settlement');
      return;
    }

    // Enforce strict fabric sales workflow unless explicitly allowed in Settings
    if (!invoiceToEdit && invoiceType === 'sales' && !allowSalesWithoutDispatch) {
      const fabricItems = rawValidItems.filter((it) => {
        const existingPrd =
          products.find((p) => p.id === it.productId) ||
          products.find((p) => p.title.trim() === it.productTitle.trim());
        return isFabricProduct(existingPrd || { title: it.productTitle, unit: it.unit });
      });

      if (fabricItems.length > 0 && (!linkedDispatch || linkedDispatch.status !== 'warehouse_finalized')) {
        const names = fabricItems.map((b) => b.productTitle || 'پارچه').join('، ');
        setFormError(
          `فروش پارچه («${names}») بدون حواله خروج و نهایی‌سازی رسید خروج انبار امکان‌پذیر نیست. ابتدا در بخش «انبارداری ← حواله خروج / بیجک» حواله صادر و رسید خروج را نهایی کنید، سپس فاکتور فروش را از روی همان حواله ثبت نمایید.`
        );
        setMobileTab('items');
        return;
      }
    }

    // Enforce Warehouse Receipt Before Purchase policy:
    // - Fabric (پارچه): ALWAYS requires a Warehouse Receipt (رسید انبار و باسکول) first.
    // - Yarn (نخ): Exempt ONLY when settings.warehouseWorkflow.exemptYarnFromReceipt is enabled.
    // - Other items: Follow settings.warehouseWorkflow.requireReceiptBeforePurchase.
    const requireReceiptBeforePurchase =
      settings.warehouseWorkflow?.requireReceiptBeforePurchase ?? true;
    const exemptYarnFromReceipt = settings.warehouseWorkflow?.exemptYarnFromReceipt ?? true;

    if (!invoiceToEdit && invoiceType === 'purchase' && !linkedReceipt) {
      const fabricWithoutReceipt = rawValidItems.filter((it) => {
        const existingPrd =
          products.find((p) => p.id === it.productId) ||
          products.find((p) => p.title.trim() === it.productTitle.trim());
        return isFabricProduct(existingPrd || { title: it.productTitle, unit: it.unit });
      });

      if (fabricWithoutReceipt.length > 0) {
        const names = fabricWithoutReceipt.map((b) => b.productTitle || 'پارچه').join('، ');
        setFormError(
          `ثبت فاکتور خرید برای پارچه («${names}») بدون رسید انبار (توزین روی باسکول) مجاز نیست. ابتدا در بخش «انبارداری ← رسید انبار و باسکول» رسید ثبت کنید و سپس فاکتور خرید را از روی همان رسید صادر نمایید.`
        );
        setMobileTab('items');
        return;
      }

      const otherBlockedItems = rawValidItems.filter((it) => {
        const existingPrd =
          products.find((p) => p.id === it.productId) ||
          products.find((p) => p.title.trim() === it.productTitle.trim());
        const isYarn = isYarnProduct(existingPrd || { title: it.productTitle, unit: it.unit });
        if (isYarn) {
          return !exemptYarnFromReceipt;
        }
        return requireReceiptBeforePurchase;
      });

      if (otherBlockedItems.length > 0) {
        const names = otherBlockedItems.map((b) => b.productTitle || 'کالا').join('، ');
        setFormError(
          `طبق تنظیمات گردش‌کار انبار، ثبت فاکتور خرید برای «${names}» بدون رسید انبار مجاز نیست. ابتدا در بخش «انبارداری ← رسید انبار و باسکول» رسید ثبت کنید${
            exemptYarnFromReceipt ? ' (در حال حاضر خرید نخ بدون نیاز به رسید مجاز است)' : ''
          }. این قانون برای نخ و سایر کالاها در «تنظیمات شرکت» قابل تغییر است.`
        );
        setMobileTab('items');
        return;
      }
    }

    // Ensure any custom typed product without productId is registered in inventory so stock & cardex work
    const defaultCat = productCategories[0];
    const validItems: InvoiceItem[] = rawValidItems.map((it) => {
      if (!it.productId && it.productTitle.trim()) {
        const existingPrd = products.find((p) => p.title.trim() === it.productTitle.trim());
        if (existingPrd) {
          return { ...it, productId: existingPrd.id };
        }
        const createdPrd = addProduct({
          title: it.productTitle.trim(),
          categoryId: defaultCat?.id || 'cat-1',
          categoryTitle: defaultCat?.title || 'کالاهای عمومی',
          unit: it.unit || 'کیلوگرم',
          buyPrice: isPurchaseMode ? it.unitPrice : Math.round(it.unitPrice * 0.85),
          salePrice: !isPurchaseMode ? it.unitPrice : Math.round(it.unitPrice * 1.2),
          stockQuantity: 0,
          reorderPoint: 5,
        });
        return { ...it, productId: createdPrd.id };
      }
      return it;
    });

    const contact = contacts.find((c) => c.id === selectedContactId);

    const settlement: MultiSettlement = {
      cashPayments: cashList.filter((c) => (c.amount || 0) > 0),
      bankPayments: bankList.filter((b) => (b.amount || 0) > 0),
      chequePayments: chequeList.filter((ch) => (ch.amount || 0) > 0),
      creditAmount: remainingCredit,
      discountAmount: discountSettlement,
    };

    const resolvedWarehouseId = linkedReceipt?.warehouseId || selectedWarehouseId;

    let savedInvoice: Invoice;
    if (invoiceToEdit) {
      const updatedPayload = {
        type: invoiceType,
        invoiceNumber,
        date,
        dueDate,
        contactId: selectedContactId,
        contactName: contact?.name || 'مشتری',
        contactPhone: contact?.phone || contact?.mobile,
        contactAddress: contact?.address,
        contactEconomicCode: contact?.economicCode || contact?.nationalCode,
        items: validItems,
        totalItemsDiscount,
        totalInvoiceDiscount: invoiceDiscount,
        totalTax,
        subTotal,
        grandTotal,
        settlement,
        notes,
        warehouseId: resolvedWarehouseId,
      };
      updateInvoice(invoiceToEdit.id, updatedPayload);
      savedInvoice = { ...invoiceToEdit, ...updatedPayload };
    } else {
      savedInvoice = addInvoice({
        type: invoiceType,
        invoiceNumber,
        date,
        dueDate,
        contactId: selectedContactId,
        contactName: contact?.name || 'مشتری',
        contactPhone: contact?.phone || contact?.mobile,
        contactAddress: contact?.address,
        contactEconomicCode: contact?.economicCode || contact?.nationalCode,
        items: validItems,
        totalItemsDiscount,
        totalInvoiceDiscount: invoiceDiscount,
        totalTax,
        subTotal,
        grandTotal,
        settlement,
        notes,
        dispatchOrderId: linkedDispatch?.id,
        dispatchNumber: linkedDispatch?.dispatchNumber,
        warehouseReceiptId: linkedReceipt?.id,
        warehouseReceiptNumber: linkedReceipt?.receiptNumber,
        warehouseId: resolvedWarehouseId,
      });

      if (linkedDispatch) {
        void completeDispatchWithInvoice(linkedDispatch.id, savedInvoice);
        onDispatchInvoiceSaved?.(savedInvoice);
      }

      // If direct purchase invoice auto-generated 1 QR label per fabric roll row, pass them for immediate printing
      if (savedInvoice.type === 'purchase' && !linkedReceipt && onPurchaseLabelsGenerated) {
        const generatedLabels: FabricLabel[] = [];
        savedInvoice.items.forEach((it, idx) => {
          const rolls = it.fabricDetails?.rolls || [];
          rolls.forEach((r, rIdx) => {
            generatedLabels.push({
              id: `fl-inv-${savedInvoice.id}-${idx}-${rIdx}`,
              qrCode: r.qrCode,
              productId: it.productId,
              productCode: it.productCode,
              productTitle: it.productTitle,
              packageType: r.packageType,
              colorName: r.colorName,
              weightKg: r.weightKg,
              warehouseId: resolvedWarehouseId,
              warehousePath: r.warehousePath,
              entryDate: savedInvoice.date,
              entryType: 'purchase',
              status: 'in_stock',
              purchaseInvoiceId: savedInvoice.id,
              supplierId: savedInvoice.contactId,
              supplierName: savedInvoice.contactName,
              createdAt: savedInvoice.createdAt,
            });
          });
        });
        if (generatedLabels.length > 0) {
          onPurchaseLabelsGenerated(generatedLabels, savedInvoice);
        }
      }
    }

    onClose();
    if (shouldPrint && onSavedAndPrint) {
      onSavedAndPrint(savedInvoice);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    saveInvoiceProcess(false);
  };

  return (
    <div className="fixed inset-0 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-0 sm:p-3 md:p-4 z-50 overflow-y-auto">
      <div className="bg-white sm:rounded-2xl shadow-2xl w-full max-w-5xl h-[100dvh] sm:h-auto sm:max-h-[94vh] flex flex-col border border-slate-200 animate-in fade-in zoom-in-95 duration-150 overflow-hidden">
        {/* Modal Header */}
        <div className="px-4 py-3 border-b border-[#EFEFEA] flex items-center justify-between bg-[#FBFBF9] shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-[#0F5C52] text-white flex items-center justify-center">
              <Receipt className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="font-bold text-[#171717] text-xs sm:text-sm leading-none">
                  {invoiceToEdit
                    ? `ویرایش فاکتور شماره ${invoiceToEdit.invoiceNumber}`
                    : showTypeSelector
                    ? 'انتخاب نوع فاکتور'
                    : prefillFromDispatch
                    ? `ثبت فاکتور فروش از حواله خروج #${prefillFromDispatch.dispatchNumber}`
                    : linkedReceipt
                    ? `ثبت فاکتور خرید از رسید انبار #${linkedReceipt.receiptNumber}`
                    : invoiceType === 'purchase'
                    ? 'ثبت فاکتور خرید جدید'
                    : invoiceType === 'sales'
                    ? 'ثبت فاکتور فروش جدید'
                    : invoiceType === 'sales_return'
                    ? 'ثبت مرجوعی از فروش'
                    : 'ثبت مرجوعی از خرید'}
                </h3>
                {!invoiceToEdit && !prefillFromDispatch && !prefillFromReceipt && !showTypeSelector && (
                  <button
                    type="button"
                    onClick={() => {
                      setFormError(null);
                      setShowTypeSelector(true);
                    }}
                    className="text-[11px] font-semibold text-[#0F5C52] hover:text-[#0B463E] bg-[#ECF5F3] hover:bg-[#DDF0EC] px-2 py-0.5 rounded-md border border-[#C6E2DC] transition"
                  >
                    تغییر نوع فاکتور
                  </button>
                )}
                {prefillFromDispatch ? (
                  <span className="bg-[#ECF5F3] text-[#0F5C52] text-[10px] font-semibold px-2 py-0.5 rounded-md border border-[#C6E2DC] tabular-nums">
                    {prefillFromDispatch.scannedRolls.length} بارکد/طاقه —{' '}
                    {prefillFromDispatch.scannedRolls
                      .reduce((s, r) => s + (Number(r.weightKg) || 0), 0)
                      .toFixed(2)}{' '}
                    کیلوگرم
                  </span>
                ) : linkedReceipt ? (
                  <span className="bg-[#ECF5F3] text-[#0F5C52] text-[10px] font-semibold px-2 py-0.5 rounded-md border border-[#C6E2DC] tabular-nums">
                    {linkedReceipt.warehousePath} • {linkedReceipt.items.length} قلم /{' '}
                    {linkedReceipt.items
                      .reduce((s, i) => s + (Number(i.weightKg) || 0), 0)
                      .toFixed(2)}{' '}
                    کیلوگرم (بدون تکرار در موجودی)
                  </span>
                ) : !showTypeSelector ? (
                  <span className="bg-[#ECF5F3] text-[#0F5C52] text-[10px] font-semibold px-1.5 py-0.5 rounded border border-[#C6E2DC] hidden md:inline-flex items-center gap-1">
                    <CornerDownLeft className="w-3 h-3" />
                    ورود سریع با Enter
                  </span>
                ) : null}
              </div>
              <span className="text-[10px] sm:text-[11px] text-[#5C5C57] hidden sm:inline-block mt-0.5">
                {showTypeSelector
                  ? 'ابتدا مشخص کنید فاکتور خرید ثبت می‌کنید یا فاکتور فروش'
                  : prefillFromDispatch
                  ? 'وزن‌های دقیق بارکدهای انتخاب‌شده قرار داده شده است؛ فی، تخفیف و تسویه را بررسی و ثبت کنید'
                  : linkedReceipt
                  ? 'موجودی انبار قبلاً در رسید ثبت شده است؛ این فاکتور فقط قیمت خرید، سند حسابداری و تسویه را ثبت می‌کند'
                  : 'تسویه چندگانه نقدی، بانکی، چک و نسیه با صدور خودکار سند حسابداری'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowKeyboardHelp(!showKeyboardHelp)}
              title="راهنمای کلیدهای میانبر سریع"
              className="p-1.5 text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition"
            >
              <HelpCircle className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 hover:bg-slate-200 text-slate-500 hover:text-slate-800 rounded-lg transition"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Keyboard navigation quick help strip */}
        {showKeyboardHelp && (
          <div className="bg-indigo-900 text-indigo-100 px-4 py-2 text-xs flex flex-wrap items-center justify-between gap-2 border-b border-indigo-800 animate-in slide-in-from-top-1">
            <div className="flex flex-wrap items-center gap-4 text-[11px]">
              <span className="flex items-center gap-1">
                <kbd className="bg-indigo-800 border border-indigo-700 px-1.5 py-0.5 rounded font-mono text-[10px] text-white">Enter</kbd>
                انتقال به فیلد بعدی / ایجاد خودکار ردیف جدید
              </span>
              <span className="flex items-center gap-1">
                <kbd className="bg-indigo-800 border border-indigo-700 px-1.5 py-0.5 rounded font-mono text-[10px] text-white">Ctrl + Enter</kbd>
                ثبت قطعی و نهایی فاکتور
              </span>
              <span className="flex items-center gap-1">
                <kbd className="bg-indigo-800 border border-indigo-700 px-1.5 py-0.5 rounded font-mono text-[10px] text-white">Esc</kbd>
                بستن پنجره
              </span>
            </div>
            <button
              type="button"
              onClick={() => setShowKeyboardHelp(false)}
              className="text-[11px] text-indigo-300 hover:text-white"
            >
              بستن راهنما ✕
            </button>
          </div>
        )}

        {showTypeSelector ? (
          <div className="flex-1 overflow-y-auto p-5 sm:p-8 flex flex-col justify-center bg-[#FBFBF9]">
            <div className="max-w-2xl mx-auto w-full space-y-6">
              <div className="text-center space-y-1.5">
                <h4 className="text-base sm:text-lg font-bold text-[#171717]">
                  چه نوع فاکتوری می‌خواهید ثبت کنید؟
                </h4>
                <p className="text-xs text-[#5C5C57]">
                  ابتدا خرید یا فروش را انتخاب کنید تا فرم و قوانین گردش‌کار انبار متناسب با آن باز شود.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <button
                  type="button"
                  id="btn-choose-invoice-purchase"
                  onClick={() => {
                    setInvoiceType('purchase');
                    setInvoiceNumber(computeNextInvoiceNo('purchase'));
                    setLinkedDispatch(null);
                    setSelectedContactId('');
                    setFormError(null);
                    setShowTypeSelector(false);
                  }}
                  className="group text-right p-5 bg-white border-2 border-[#E5E5DF] hover:border-[#B45309] rounded-2xl transition shadow-xs hover:shadow-md flex flex-col gap-3"
                >
                  <div className="w-11 h-11 rounded-xl bg-amber-50 text-[#B45309] group-hover:bg-[#B45309] group-hover:text-white flex items-center justify-center transition border border-amber-200">
                    <Scale className="w-5 h-5" />
                  </div>
                  <div className="space-y-1">
                    <div className="text-base font-bold text-[#171717]">فاکتور خرید</div>
                    <p className="text-xs text-[#5C5C57] leading-relaxed">
                      ثبت خرید از تامین‌کننده. خرید <strong>پارچه</strong> همیشه نیازمند رسید انبار و باسکول است؛ خرید <strong>نخ</strong> طبق تنظیمات می‌تواند بدون رسید ثبت شود.
                    </p>
                  </div>
                  <div className="text-[11px] font-bold text-[#B45309] mt-auto pt-1">
                    ورود به فرم فاکتور خرید ←
                  </div>
                </button>

                <button
                  type="button"
                  id="btn-choose-invoice-sales"
                  onClick={() => {
                    setInvoiceType('sales');
                    setInvoiceNumber(computeNextInvoiceNo('sales'));
                    setLinkedReceipt(null);
                    setSelectedContactId('');
                    setFormError(null);
                    setShowTypeSelector(false);
                  }}
                  className="group text-right p-5 bg-white border-2 border-[#E5E5DF] hover:border-[#0F5C52] rounded-2xl transition shadow-xs hover:shadow-md flex flex-col gap-3"
                >
                  <div className="w-11 h-11 rounded-xl bg-[#ECF5F3] text-[#0F5C52] group-hover:bg-[#0F5C52] group-hover:text-white flex items-center justify-center transition border border-[#C6E2DC]">
                    <ShoppingCart className="w-5 h-5" />
                  </div>
                  <div className="space-y-1">
                    <div className="text-base font-bold text-[#171717]">فاکتور فروش</div>
                    <p className="text-xs text-[#5C5C57] leading-relaxed">
                      ثبت فروش به مشتری. فروش <strong>پارچه</strong> تنها بر مبنای <strong>حواله خروج و رسید خروج نهایی‌شده</strong> انجام می‌شود.
                    </p>
                  </div>
                  <div className="text-[11px] font-bold text-[#0F5C52] mt-auto pt-1">
                    ورود به فرم فاکتور فروش ←
                  </div>
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-2 pt-2 border-t border-[#EFEFEA]">
                <span className="text-[11px] text-[#8A8A82]">سایر موارد:</span>
                <button
                  type="button"
                  onClick={() => {
                    setInvoiceType('sales_return');
                    setInvoiceNumber(computeNextInvoiceNo('sales_return'));
                    setLinkedReceipt(null);
                    setLinkedDispatch(null);
                    setSelectedContactId('');
                    setFormError(null);
                    setShowTypeSelector(false);
                  }}
                  className="px-3 py-1.5 text-xs font-semibold text-[#B91C1C] bg-white hover:bg-[#FEF2F2] border border-[#E5E5DF] rounded-lg transition"
                >
                  مرجوعی از فروش
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setInvoiceType('purchase_return');
                    setInvoiceNumber(computeNextInvoiceNo('purchase_return'));
                    setLinkedReceipt(null);
                    setLinkedDispatch(null);
                    setSelectedContactId('');
                    setFormError(null);
                    setShowTypeSelector(false);
                  }}
                  className="px-3 py-1.5 text-xs font-semibold text-[#5C5C57] bg-white hover:bg-[#F2F2EE] border border-[#E5E5DF] rounded-lg transition"
                >
                  مرجوعی از خرید
                </button>
              </div>
            </div>
          </div>
        ) : (
        <>
        {/* Mobile Navigation Tabs (Shown on small screens for easy mobile touch) */}
        <div className="sm:hidden flex border-b border-slate-200 bg-slate-100 shrink-0 text-xs font-bold">
          <button
            type="button"
            onClick={() => setMobileTab('info')}
            className={`flex-1 py-2 text-center border-b-2 transition ${
              mobileTab === 'info'
                ? 'border-indigo-600 text-indigo-600 bg-white'
                : 'border-transparent text-slate-600'
            }`}
          >
            مشخصات طرف‌حساب
          </button>
          <button
            type="button"
            onClick={() => setMobileTab('items')}
            className={`flex-1 py-2 text-center border-b-2 transition ${
              mobileTab === 'items'
                ? 'border-indigo-600 text-indigo-600 bg-white'
                : 'border-transparent text-slate-600'
            }`}
          >
            اقلام کالا ({items.length})
          </button>
          <button
            type="button"
            onClick={() => setMobileTab('settlement')}
            className={`flex-1 py-2 text-center border-b-2 transition ${
              mobileTab === 'settlement'
                ? 'border-indigo-600 text-indigo-600 bg-white'
                : 'border-transparent text-slate-600'
            }`}
          >
            تسویه و چندبانک
            {bankList.length > 0 && ` (${bankList.length})`}
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-4">
          {formError && (
            <div className="p-3 bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] rounded-xl text-xs font-semibold flex items-center justify-between gap-2">
              <span>{formError}</span>
              <button
                type="button"
                onClick={() => setFormError(null)}
                className="p-1 hover:bg-red-100 rounded-md"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Finalized Dispatch Order Picker (MANDATORY for fabric sales) */}
          {!invoiceToEdit && !prefillFromDispatch && invoiceType === 'sales' && (() => {
            const finalizedDispatches = dispatchOrders.filter(
              (d) => d.status === 'warehouse_finalized' && d.scannedRolls.length > 0
            );
            const pendingDispatchesCount = dispatchOrders.filter(
              (d) => d.status === 'pending_warehouse' || d.status === 'scanning'
            ).length;
            return (
              <div className="p-3 bg-[#ECF5F3] border border-[#C6E2DC] rounded-xl space-y-2 text-xs">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="text-[#0F5C52] font-bold">
                    مبنا قراردادن حواله خروج نهایی‌شده (برای فروش پارچه الزامی):
                  </div>
                  <select
                    value={linkedDispatch?.id || ''}
                    onChange={(e) => handleAttachDispatchOrder(e.target.value)}
                    className="bg-white border border-[#C6E2DC] rounded-lg px-2.5 py-1.5 text-xs font-semibold text-[#171717] outline-hidden focus:border-[#0F5C52] sm:min-w-[290px]"
                  >
                    <option value="">-- بدون حواله خروج (فقط غیرپارچه) --</option>
                    {finalizedDispatches.map((d) => {
                      const wt = d.scannedRolls
                        .reduce((s, r) => s + (Number(r.weightKg) || 0), 0)
                        .toFixed(2);
                      return (
                        <option key={d.id} value={d.id}>
                          حواله #{d.dispatchNumber} — {d.contactName} ({d.scannedRolls.length} طاقه / {wt}kg)
                        </option>
                      );
                    })}
                  </select>
                </div>
                {!linkedDispatch && (
                  <div className="text-[11px] text-[#0F5C52]/90">
                    فروش <strong>پارچه</strong> فقط بر مبنای حواله خروج با رسید خروج نهایی‌شده مجاز است.
                    {finalizedDispatches.length === 0 && (
                      <span>
                        {' '}در حال حاضر حواله نهایی‌شده‌ای برای صدور فاکتور موجود نیست
                        {pendingDispatchesCount > 0
                          ? ` (${pendingDispatchesCount} حواله در انبار منتظر اسکن و نهایی‌سازی رسید خروج است).`
                          : '؛ ابتدا در بخش «انبارداری ← حواله خروج / بیجک» حواله صادر و رسید خروج را نهایی کنید.'}
                      </span>
                    )}
                  </div>
                )}
              </div>
            );
          })()}

          {/* Purchase Warehouse Receipt Picker + Destination Warehouse Selector */}
          {!invoiceToEdit && invoiceType === 'purchase' && (
            <div className="p-3 bg-[#FBFBF9] border border-[#E5E5DF] rounded-xl space-y-2.5 text-xs">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-[#0F5C52] font-bold">
                  <Scale className="w-4 h-4 shrink-0" />
                  <span>مبنا قراردادن رسید انبار (برای خرید پارچه الزامی):</span>
                </div>
                <select
                  value={linkedReceipt?.id || ''}
                  onChange={(e) => handleAttachWarehouseReceipt(e.target.value)}
                  disabled={Boolean(prefillFromReceipt)}
                  className="bg-white border border-[#C6E2DC] rounded-lg px-2.5 py-1.5 text-xs font-semibold text-[#171717] outline-hidden focus:border-[#0F5C52] sm:min-w-[290px]"
                >
                  <option value="">-- بدون رسید انبار (فقط نخ طبق تنظیمات) --</option>
                  {warehouseReceipts
                    .filter((r) => r.status === 'open' && r.items.length > 0)
                    .map((r) => {
                      const wt = r.items.reduce((s, i) => s + (Number(i.weightKg) || 0), 0);
                      return (
                        <option key={r.id} value={r.id}>
                          رسید #{r.receiptNumber} — {r.warehousePath} ({r.items.length} قلم /{' '}
                          {wt.toFixed(2)} کیلوگرم)
                        </option>
                      );
                    })}
                </select>
              </div>

              {!linkedReceipt && (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2 border-t border-[#EFEFEA]">
                  <div className="flex items-center gap-1.5 text-[11px] text-[#5C5C57]">
                    <WarehouseIcon className="w-3.5 h-3.5 text-[#0F5C52] shrink-0" />
                    <span>
                      خرید <strong>پارچه</strong> همیشه نیازمند رسید انبار و باسکول است.{' '}
                      {(settings.warehouseWorkflow?.exemptYarnFromReceipt ?? true)
                        ? 'خرید «نخ» بدون نیاز به رسید انبار مجاز است (قابل تغییر در تنظیمات شرکت).'
                        : 'طبق تنظیمات شرکت، خرید «نخ» نیز نیازمند رسید انبار است.'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-[11px] font-bold text-[#171717]">انبار مقصد:</span>
                    <select
                      value={selectedWarehouseId}
                      onChange={(e) => setSelectedWarehouseId(e.target.value)}
                      className="bg-white border border-[#D4D4CC] rounded-lg px-2.5 py-1 text-xs font-semibold text-[#171717] outline-hidden focus:border-[#0F5C52]"
                    >
                      {flatWarehouses.map((n) => (
                        <option key={n.warehouse.id} value={n.warehouse.id}>
                          {'— '.repeat(n.depth)}
                          {n.warehouse.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* SECTION 1: Top Header Info (Type, Number, Date, Customer) */}
          <div className={`${mobileTab === 'info' ? 'block' : 'hidden sm:block'}`}>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2.5 bg-slate-50 p-3 rounded-xl border border-slate-200">
              {/* Invoice Type */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">نوع فاکتور</label>
                <select
                  id="input-invoice-type"
                  value={invoiceType}
                  onChange={(e) => {
                    const nextType = e.target.value as InvoiceType;
                    setInvoiceType(nextType);
                    if (!invoiceToEdit) {
                      setInvoiceNumber(computeNextInvoiceNo(nextType));
                    }
                    if (nextType !== 'sales') setLinkedDispatch(null);
                    if (nextType !== 'purchase') setLinkedReceipt(null);
                    setFormError(null);
                  }}
                  onKeyDown={(e) => handleKeyDown(e, 'input-invoice-number')}
                  className="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs font-bold focus:border-indigo-500 outline-hidden"
                >
                  <option value="sales">فاکتور فروش کالا</option>
                  <option value="purchase">فاکتور خرید کالا</option>
                  <option value="sales_return">مرجوعی از فروش</option>
                  <option value="purchase_return">مرجوعی از خرید</option>
                </select>
              </div>

              {/* Invoice Number */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">شماره فاکتور</label>
                <input
                  type="number"
                  id="input-invoice-number"
                  value={invoiceNumber}
                  onFocus={handleInputFocus}
                  onChange={(e) => setInvoiceNumber(parseInt(e.target.value) || 0)}
                  onKeyDown={(e) => handleKeyDown(e, 'input-invoice-date')}
                  className="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs font-mono font-bold focus:border-indigo-500 outline-hidden text-left"
                  required
                />
              </div>

              {/* Date */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">تاریخ فاکتور (شمسی)</label>
                <ShamsiDateInput
                  id="input-invoice-date"
                  value={date}
                  onChange={setDate}
                  onKeyDown={(e) => handleKeyDown(e, 'select-invoice-contact')}
                  placeholder="1405/01/01"
                  className="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs font-mono font-bold focus:border-indigo-500 outline-hidden text-center tabular-nums"
                  required
                />
              </div>

              {/* Contact Selector */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-bold text-slate-700">
                    {isPurchaseMode ? 'تامین‌کننده' : 'مشتری / طرف حساب'}
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowQuickContact(!showQuickContact)}
                    className="text-[10px] text-indigo-600 hover:underline flex items-center gap-0.5 font-bold"
                  >
                    <UserPlus className="w-3 h-3" />
                    <span>شخص جدید</span>
                  </button>
                </div>
                <select
                  id="select-invoice-contact"
                  value={selectedContactId}
                  onChange={(e) => setSelectedContactId(e.target.value)}
                  onKeyDown={(e) => handleKeyDown(e, 'input-item-0-product')}
                  className="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs font-bold text-indigo-900 focus:border-indigo-500 outline-hidden"
                  required
                >
                  <option value="">انتخاب طرف حساب...</option>
                  {availableContacts.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} {c.companyName ? `(${c.companyName})` : ''} {c.mobile ? `- ${c.mobile}` : ''}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Quick Contact Inline Drawer */}
            {showQuickContact && (
              <div className="mt-2 bg-indigo-50/80 p-3 rounded-xl border border-indigo-200 flex flex-wrap items-center gap-2.5 text-xs">
                <span className="font-bold text-indigo-900">تعریف سریع شخص:</span>
                <input
                  type="text"
                  placeholder="نام شخص یا شرکت..."
                  value={quickContactName}
                  onChange={(e) => setQuickContactName(e.target.value)}
                  className="bg-white border border-[#D4D4CC] focus:border-[#0F5C52] rounded-lg px-2.5 py-1 text-xs outline-hidden"
                />
                <input
                  type="text"
                  placeholder="شماره تماس..."
                  value={quickContactPhone}
                  onChange={(e) => setQuickContactPhone(e.target.value)}
                  className="bg-white border border-[#D4D4CC] focus:border-[#0F5C52] rounded-lg px-2.5 py-1 text-xs outline-hidden"
                />
                <button
                  type="button"
                  onClick={handleAddQuickContact}
                  className="bg-[#0F5C52] text-white px-3 py-1 rounded-lg text-xs font-semibold hover:bg-[#0B463E] transition"
                >
                  ثبت و انتخاب
                </button>
              </div>
            )}
          </div>

          {/* SECTION 2: Items Table / Rapid Keyboard Entry */}
          <div className={`${mobileTab === 'items' ? 'block' : 'hidden sm:block'} space-y-2`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="font-bold text-[#171717] text-xs flex items-center gap-1.5">
                <ShoppingCart className="w-4 h-4 text-[#0F5C52]" />
                <span>اقلام و کالاهای فاکتور</span>
                <span className="text-[10px] text-slate-500 font-normal hidden sm:inline">
                  (می‌توانید کالای جدید تعریف کنید یا مستقیماً نام کالا را تایپ نمایید)
                </span>
              </h4>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowQuickProduct(!showQuickProduct)}
                  className="flex items-center gap-1 px-3 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 rounded-lg text-xs font-bold transition shadow-xs"
                >
                  <PackagePlus className="w-3.5 h-3.5 text-amber-600" />
                  <span>+ تعریف کالای جدید در انبار</span>
                </button>
                <button
                  type="button"
                  onClick={() => addItemRow(true)}
                  id="btn-add-item-row"
                  data-kb-add-row="true"
                  className="flex items-center gap-1 px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-lg text-xs font-bold transition shadow-xs"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>افزودن ردیف کالا</span>
                </button>
              </div>
            </div>

            {/* Quick Product Inline Drawer (Selectable Units — No Free-Text Unit Typing) */}
            {showQuickProduct && (
              <div className="bg-amber-50/90 p-3 rounded-xl border border-amber-300 space-y-2.5 text-xs animate-in fade-in">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] font-bold text-amber-900 ml-1">نوع کالا:</span>
                  {(
                    [
                      { id: 'fabric', label: 'پارچه (کیلوگرم + طاقه/کامپکت)' },
                      { id: 'yarn', label: 'نخ (کیلوگرم + کارتن)' },
                      { id: 'other', label: 'سایر کالاها' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        setQuickProductKind(opt.id);
                        if (opt.id === 'fabric') {
                          setQuickProductUnit('کیلوگرم');
                          setQuickProductSecondaryUnit('طاقه');
                        } else if (opt.id === 'yarn') {
                          setQuickProductUnit(YARN_PRIMARY_UNIT);
                          setQuickProductSecondaryUnit(YARN_SECONDARY_UNIT);
                        } else {
                          setQuickProductUnit('عدد');
                          setQuickProductSecondaryUnit('');
                        }
                      }}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition ${
                        quickProductKind === opt.id
                          ? 'bg-[#0F5C52] text-white border-[#0F5C52]'
                          : 'bg-white text-amber-900 border-amber-300 hover:bg-amber-100'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-end gap-2.5">
                  <div className="flex-1 min-w-[180px]">
                    <label className="block text-[10px] font-bold text-amber-900 mb-1">نام کالای جدید:</label>
                    <input
                      type="text"
                      placeholder={
                        quickProductKind === 'fabric'
                          ? 'مثال: پارچه دورس سه‌نخ ملانژ...'
                          : quickProductKind === 'yarn'
                          ? 'مثال: نخ پنبه ۳۰/۱ شانه...'
                          : 'نام کالا...'
                      }
                      value={quickProductTitle}
                      onChange={(e) => setQuickProductTitle(e.target.value)}
                      className="w-full bg-white border border-amber-300 rounded-lg px-2.5 py-1.5 text-xs outline-hidden focus:border-amber-600"
                    />
                  </div>

                  {quickProductKind === 'fabric' && (
                    <div className="w-36">
                      <label className="block text-[10px] font-bold text-amber-900 mb-1">
                        بسته‌بندی (کیلوگرم +):
                      </label>
                      <div className="grid grid-cols-2 gap-1 bg-white p-0.5 rounded-lg border border-amber-300">
                        {FABRIC_SECONDARY_UNITS.map((u) => (
                          <button
                            key={u}
                            type="button"
                            onClick={() => setQuickProductSecondaryUnit(u)}
                            className={`py-1 rounded text-[11px] font-bold transition ${
                              quickProductSecondaryUnit === u
                                ? 'bg-[#0F5C52] text-white'
                                : 'text-amber-900 hover:bg-amber-50'
                            }`}
                          >
                            {u}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {quickProductKind === 'yarn' && (
                    <div className="px-2.5 py-1.5 bg-white border border-amber-300 rounded-lg text-[11px] font-bold text-[#0F5C52]">
                      واحد: کیلوگرم / کارتن
                    </div>
                  )}

                  {quickProductKind === 'other' && (
                    <div className="w-28">
                      <label className="block text-[10px] font-bold text-amber-900 mb-1">واحد:</label>
                      <select
                        value={quickProductUnit}
                        onChange={(e) => setQuickProductUnit(e.target.value)}
                        className="w-full bg-white border border-amber-300 rounded-lg px-2 py-1.5 text-xs font-bold outline-hidden"
                      >
                        {GENERAL_SELECTABLE_UNITS.map((u) => (
                          <option key={u} value={u}>
                            {u}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div className="w-28">
                    <label className="block text-[10px] font-bold text-amber-900 mb-1">قیمت خرید ({settings.currency}):</label>
                    <input
                      type="text"
                      inputMode="numeric"
                      dir="ltr"
                      value={formatNumberWithCommas(quickProductBuyPrice, true)}
                      placeholder="0"
                      onChange={(e) => setQuickProductBuyPrice(parseNumberFromInput(e.target.value))}
                      className="w-full bg-white border border-amber-300 rounded-lg px-2 py-1.5 text-xs font-mono font-bold text-left outline-hidden"
                    />
                  </div>
                  <div className="w-28">
                    <label className="block text-[10px] font-bold text-amber-900 mb-1">قیمت فروش ({settings.currency}):</label>
                    <input
                      type="text"
                      inputMode="numeric"
                      dir="ltr"
                      value={formatNumberWithCommas(quickProductSalePrice, true)}
                      placeholder="0"
                      onChange={(e) => setQuickProductSalePrice(parseNumberFromInput(e.target.value))}
                      className="w-full bg-white border border-amber-300 rounded-lg px-2 py-1.5 text-xs font-mono font-bold text-left outline-hidden"
                    />
                  </div>
                  <div className="w-24">
                    <label className="block text-[10px] font-bold text-amber-900 mb-1">اول دوره:</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      dir="ltr"
                      value={quickProductInitialStock || ''}
                      placeholder="0"
                      onChange={(e) => setQuickProductInitialStock(parseFloat(e.target.value) || 0)}
                      className="w-full bg-white border border-amber-300 rounded-lg px-2 py-1.5 text-xs font-mono text-center font-bold outline-hidden"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleAddQuickProduct}
                    className="bg-amber-600 hover:bg-amber-700 text-white px-3.5 py-1.5 rounded-lg text-xs font-bold transition shadow-xs"
                  >
                    ثبت در انبار و افزودن به فاکتور
                  </button>
                </div>
              </div>
            )}

            {hideFabricInSalesPicker && (
              <div className="mb-2.5 flex items-center gap-2 text-[11px] font-medium text-[#0F5C52] bg-[#ECF5F3] border border-[#C6E2DC] rounded-lg px-3 py-2">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>
                  کالاهای پارچه تا زمان صدور و نهایی‌سازی حواله خروج (بیجک) در لیست فروش نمایش داده نمی‌شوند (قابل تغییر در تنظیمات شرکت).
                </span>
              </div>
            )}

            {/* Desktop Table View */}
            <div className="border border-slate-200 rounded-xl overflow-x-auto shadow-xs hidden md:block min-h-[180px]">
              <table className="w-full text-right text-xs">
                <thead className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200">
                  <tr>
                    <th className="py-2 px-2 w-8 text-center">#</th>
                    <th className="py-2 px-2 min-w-[220px]">انتخاب یا نام کالا</th>
                    <th className="py-2 px-2 w-20 text-center">واحد</th>
                    <th className="py-2 px-2 w-20 text-center">تعداد</th>
                    <th className="py-2 px-2 w-32 text-left">قیمت واحد ({settings.currency})</th>
                    <th className="py-2 px-2 w-20 text-center">تخفیف %</th>
                    <th className="py-2 px-2 w-20 text-center">مالیات %</th>
                    <th className="py-2 px-3 w-32 text-left">مبلغ کل ({settings.currency})</th>
                    <th className="py-2 px-2 w-8 text-center"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {items.map((row, idx) => {
                    const matchedProduct = products.find((p) => p.id === row.productId);
                    const hasRowProduct = Boolean(row.productId || row.productTitle.trim());
                    const rowIsFabric =
                      hasRowProduct &&
                      isFabricProduct(matchedProduct || { title: row.productTitle, unit: row.unit });
                    const warnPurchaseFabricNoReceipt =
                      !invoiceToEdit && invoiceType === 'purchase' && !linkedReceipt && rowIsFabric;
                    const warnSalesFabricNoDispatch =
                      !invoiceToEdit &&
                      invoiceType === 'sales' &&
                      !allowSalesWithoutDispatch &&
                      (!linkedDispatch || linkedDispatch.status !== 'warehouse_finalized') &&
                      rowIsFabric;

                    return (
                    <tr key={row.id} className="hover:bg-slate-50/80 transition">
                      <td className="py-2 px-2 text-center text-slate-400 font-mono font-bold">{idx + 1}</td>
                      <td className="py-2 px-2">
                        <SearchableProductSelect
                          id={`input-item-${idx}-product`}
                          products={selectableProducts}
                          selectedProductId={row.productId}
                          value={row.productTitle}
                          currency={settings.currency}
                          isPurchaseMode={isPurchaseMode}
                          placeholder="نام کالا یا جستجو در انبار..."
                          onChange={(pId, pObj, customTitle) => {
                            if (pObj) {
                              updateItemField(idx, 'productId', pObj.id);
                            } else {
                              updateItemField(idx, 'productId', pId || '');
                              updateItemField(idx, 'productTitle', customTitle !== undefined ? customTitle : '');
                            }
                          }}
                          onEnterNext={() => {
                            setTimeout(() => {
                              const qEl = document.getElementById(`input-item-${idx}-qty`);
                              if (qEl) {
                                qEl.focus();
                                (qEl as HTMLInputElement).select();
                              }
                            }, 50);
                          }}
                          onKeyDown={(e) => handleKeyDown(e, `input-item-${idx}-qty`)}
                        />
                        {warnPurchaseFabricNoReceipt && (
                          <div className="mt-1.5 flex items-center gap-1 text-[10px] font-semibold text-[#B45309] bg-amber-50 border border-amber-200 rounded px-1.5 py-0.5">
                            <AlertCircle className="w-3 h-3 shrink-0" />
                            <span>خرید پارچه بدون رسید انبار (باسکول) مجاز نیست</span>
                          </div>
                        )}
                        {warnSalesFabricNoDispatch && (
                          <div className="mt-1.5 flex items-center gap-1 text-[10px] font-semibold text-[#B91C1C] bg-red-50 border border-red-200 rounded px-1.5 py-0.5">
                            <AlertCircle className="w-3 h-3 shrink-0" />
                            <span>فروش پارچه نیازمند حواله خروج نهایی‌شده است</span>
                          </div>
                        )}
                        {row.description && linkedReceipt && (
                          <div className="mt-1 text-[10px] text-[#0F5C52] font-medium">
                            {row.description}
                          </div>
                        )}
                      </td>
                      <td className="py-2 px-2">
                        {matchedProduct && getProductKind(matchedProduct) !== 'other' ? (
                          <div className="text-center text-[11px] font-bold text-[#0F5C52] bg-[#ECF5F3] border border-[#C6E2DC] rounded px-1.5 py-1">
                            {row.unit || 'کیلوگرم'}
                          </div>
                        ) : (
                          <select
                            id={`input-item-${idx}-unit`}
                            value={row.unit || 'کیلوگرم'}
                            onChange={(e) => updateItemField(idx, 'unit', e.target.value)}
                            onKeyDown={(e) => handleKeyDown(e, `input-item-${idx}-qty`)}
                            className="w-full text-center border border-slate-200 rounded px-1 py-1 text-xs outline-hidden bg-white"
                          >
                            {Array.from(new Set([...GENERAL_SELECTABLE_UNITS, row.unit || 'کیلوگرم'])).map(
                              (u) => (
                                <option key={u} value={u}>
                                  {u}
                                </option>
                              )
                            )}
                          </select>
                        )}
                      </td>
                      <td className="py-2 px-2">
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          dir="ltr"
                          id={`input-item-${idx}-qty`}
                          value={row.quantity}
                          onFocus={handleInputFocus}
                          onChange={(e) => updateItemField(idx, 'quantity', parseFloat(e.target.value) || 0)}
                          onKeyDown={(e) => handleKeyDown(e, `input-item-${idx}-price`)}
                          className="w-full text-center border border-slate-300 focus:border-indigo-500 rounded px-1 py-1 text-xs font-mono font-bold outline-hidden bg-white"
                          required
                        />
                      </td>
                      <td className="py-2 px-2">
                        <input
                          type="text"
                          inputMode="numeric"
                          dir="ltr"
                          id={`input-item-${idx}-price`}
                          value={formatNumberWithCommas(row.unitPrice)}
                          onFocus={handleInputFocus}
                          onChange={(e) => updateItemField(idx, 'unitPrice', parseNumberFromInput(e.target.value))}
                          onKeyDown={(e) => handleKeyDown(e, `input-item-${idx}-discount`)}
                          className="w-full text-left font-mono font-bold border border-slate-300 focus:border-indigo-500 rounded px-2 py-1 text-xs outline-hidden bg-white"
                          required
                        />
                      </td>
                      <td className="py-2 px-2">
                        <input
                          type="number"
                          id={`input-item-${idx}-discount`}
                          min="0"
                          max="100"
                          value={row.discountPercent}
                          onFocus={handleInputFocus}
                          onChange={(e) => updateItemField(idx, 'discountPercent', parseFloat(e.target.value) || 0)}
                          onKeyDown={(e) => handleKeyDown(e, `input-item-${idx}-tax`)}
                          className="w-full text-center border border-slate-200 rounded px-1 py-1 text-xs font-mono outline-hidden"
                        />
                      </td>
                      <td className="py-2 px-2">
                        <input
                          type="number"
                          id={`input-item-${idx}-tax`}
                          min="0"
                          max="100"
                          value={row.taxPercent}
                          onFocus={handleInputFocus}
                          onChange={(e) => updateItemField(idx, 'taxPercent', parseFloat(e.target.value) || 0)}
                          onKeyDown={(e) => handleKeyDown(e, undefined, true, idx)}
                          className="w-full text-center border border-slate-200 rounded px-1 py-1 text-xs font-mono outline-hidden"
                        />
                      </td>
                      <td className="py-2 px-3 text-left font-mono font-bold text-slate-900">
                        {row.totalPrice.toLocaleString()}
                      </td>
                      <td className="py-2 px-2 text-center">
                        <button
                          type="button"
                          onClick={() => removeItemRow(idx)}
                          className="text-slate-400 hover:text-rose-600 transition p-1"
                          title="حذف سطر"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Touch Cards View */}
            <div className="md:hidden space-y-2.5">
              {items.map((row, idx) => {
                const matchedProduct = products.find((p) => p.id === row.productId);
                const hasRowProduct = Boolean(row.productId || row.productTitle.trim());
                const rowIsFabric =
                  hasRowProduct &&
                  isFabricProduct(matchedProduct || { title: row.productTitle, unit: row.unit });
                const warnPurchaseFabricNoReceipt =
                  !invoiceToEdit && invoiceType === 'purchase' && !linkedReceipt && rowIsFabric;
                const warnSalesFabricNoDispatch =
                  !invoiceToEdit &&
                  invoiceType === 'sales' &&
                  (!linkedDispatch || linkedDispatch.status !== 'warehouse_finalized') &&
                  rowIsFabric;

                return (
                <div key={row.id} className="bg-slate-50 p-3 rounded-xl border border-slate-200 space-y-2 text-xs">
                  <div className="flex items-center justify-between font-bold text-slate-800">
                    <span className="flex items-center gap-1.5">
                      <span className="w-5 h-5 rounded-full bg-[#0F5C52] text-white text-[11px] flex items-center justify-center font-mono">
                        {idx + 1}
                      </span>
                      <span>سطر کالا</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => removeItemRow(idx)}
                      className="text-rose-500 hover:text-rose-700 p-1 flex items-center gap-1 text-[11px]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>حذف</span>
                    </button>
                  </div>

                  <div>
                    <label className="text-[11px] text-slate-700 font-bold block mb-1">نام و جستجوی کالا از انبار:</label>
                    <SearchableProductSelect
                      id={`input-item-mobile-${idx}-product`}
                      products={selectableProducts}
                      selectedProductId={row.productId}
                      value={row.productTitle}
                      currency={settings.currency}
                      isPurchaseMode={isPurchaseMode}
                      placeholder="نام کالا یا انتخاب از لیست..."
                      onChange={(pId, pObj, customTitle) => {
                        if (pObj) {
                          updateItemField(idx, 'productId', pObj.id);
                        } else {
                          updateItemField(idx, 'productId', pId || '');
                          updateItemField(idx, 'productTitle', customTitle !== undefined ? customTitle : '');
                        }
                      }}
                      onEnterNext={() => {
                        setTimeout(() => {
                          const qEl = document.getElementById(`input-item-mobile-${idx}-qty`);
                          if (qEl) {
                            qEl.focus();
                            (qEl as HTMLInputElement).select();
                          }
                        }, 50);
                      }}
                      onKeyDown={(e) => handleKeyDown(e, `input-item-mobile-${idx}-qty`)}
                    />
                    {warnPurchaseFabricNoReceipt && (
                      <div className="mt-2 flex items-center gap-1.5 text-[11px] font-semibold text-[#B45309] bg-amber-50 border border-amber-200 rounded-lg px-2 py-1">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        <span>خرید پارچه بدون رسید انبار (باسکول) مجاز نیست</span>
                      </div>
                    )}
                    {warnSalesFabricNoDispatch && (
                      <div className="mt-2 flex items-center gap-1.5 text-[11px] font-semibold text-[#B91C1C] bg-red-50 border border-red-200 rounded-lg px-2 py-1">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        <span>فروش پارچه نیازمند حواله خروج نهایی‌شده است</span>
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-[11px] text-slate-600 font-bold block mb-0.5">وزن / تعداد ({row.unit}):</label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        dir="ltr"
                        id={`input-item-mobile-${idx}-qty`}
                        value={row.quantity}
                        onFocus={handleInputFocus}
                        onChange={(e) => updateItemField(idx, 'quantity', parseFloat(e.target.value) || 0)}
                        onKeyDown={(e) => handleKeyDown(e, `input-item-mobile-${idx}-price`)}
                        className="w-full bg-white border border-slate-300 rounded-lg p-2 text-xs font-mono font-bold text-center"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] text-slate-600 font-bold block mb-0.5">قیمت واحد ({settings.currency}):</label>
                      <input
                        type="text"
                        inputMode="numeric"
                        dir="ltr"
                        id={`input-item-mobile-${idx}-price`}
                        value={formatNumberWithCommas(row.unitPrice)}
                        onFocus={handleInputFocus}
                        onChange={(e) => updateItemField(idx, 'unitPrice', parseNumberFromInput(e.target.value))}
                        onKeyDown={(e) => handleKeyDown(e, undefined, true, idx)}
                        className="w-full bg-white border border-slate-300 rounded-lg p-2 text-xs font-mono font-bold text-left"
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between bg-indigo-50/50 p-2 rounded-lg text-[11px]">
                    <div className="flex gap-3">
                      <span>تخفیف: {row.discountPercent}%</span>
                      <span>مالیات: {row.taxPercent}%</span>
                    </div>
                    <span className="font-bold text-indigo-900 font-mono">
                      مبلغ: {row.totalPrice.toLocaleString()} {settings.currency}
                    </span>
                  </div>
                </div>
              );
              })}
            </div>
          </div>

          {/* Totals & Notes Section */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700">توضیحات و شرایط فاکتور</label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="توضیحات، شماره سفارش، شرایط تحویل یا گارانتی..."
                className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs outline-hidden focus:bg-white focus:border-indigo-500"
              />
            </div>

            <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 space-y-1.5 text-xs text-slate-700">
              <div className="flex justify-between">
                <span>جمع ناخالص اقلام:</span>
                <span className="font-mono font-semibold">{formatCurrency(subTotal, settings.currency)}</span>
              </div>
              <div className="flex justify-between text-rose-600">
                <span>تخفیف ردیف‌ها:</span>
                <span className="font-mono">-{formatCurrency(totalItemsDiscount, settings.currency)}</span>
              </div>
              <div className="flex justify-between items-center text-rose-600">
                <span>تخفیف کلی پای فاکتور:</span>
                <input
                  type="text"
                  inputMode="numeric"
                  dir="ltr"
                  value={formatNumberWithCommas(invoiceDiscount)}
                  onFocus={handleInputFocus}
                  onChange={(e) => setInvoiceDiscount(parseNumberFromInput(e.target.value))}
                  className="w-28 text-left bg-white border border-slate-200 rounded px-2 py-0.5 font-mono text-xs outline-hidden font-bold"
                />
              </div>
              <div className="flex justify-between text-slate-600">
                <span>مالیات ارزش افزوده:</span>
                <span className="font-mono">{formatCurrency(totalTax, settings.currency)}</span>
              </div>
              <div className="border-t border-slate-300 pt-1.5 flex justify-between font-bold text-xs sm:text-sm text-slate-900">
                <span>مبلغ قابل پرداخت:</span>
                <span className="font-mono text-sm sm:text-base text-indigo-700">
                  {formatCurrency(grandTotal, settings.currency)}
                </span>
              </div>
            </div>
          </div>

          {/* SECTION 3: MULTI-BANK & MULTI-PAYMENT SETTLEMENT ENGINE */}
          <div className={`${mobileTab === 'settlement' ? 'block' : 'hidden sm:block'}`}>
            <div className="border-2 border-indigo-200 bg-indigo-50/40 rounded-2xl p-3 sm:p-4 space-y-3.5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-indigo-100 pb-2.5">
                <div className="flex items-center gap-2">
                  <CreditCard className="w-4 h-4 sm:w-5 sm:h-5 text-indigo-600" />
                  <div>
                    <h4 className="font-bold text-slate-900 text-xs sm:text-sm">
                      تسویه و دریافت/پرداخت چندگانه (امکان واریز به چند بانک، پوز و چک)
                    </h4>
                    <span className="text-[10px] text-slate-500">
                      می‌توانید مبالغ مختلف را به صورت همزمان به ۲ یا چند حساب بانکی مختلف، صندوق و چک ثبت نمایید.
                    </span>
                  </div>
                </div>

                {/* Quick distribution buttons */}
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <button
                    type="button"
                    onClick={splitRemainingAcrossBanks}
                    title="تقسیم مساوی مبلغ بین بانک‌ها"
                    className="flex items-center gap-1 px-2.5 py-1 bg-white hover:bg-[#ECF5F3] text-[#0F5C52] border border-[#C6E2DC] rounded-lg text-[11px] font-semibold transition"
                  >
                    <Split className="w-3 h-3" />
                    <span>توزیع مساوی بین بانک‌ها</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleQuickSettleAll('pos')}
                    className="px-2.5 py-1 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-lg font-semibold text-[11px] transition"
                  >
                    تسویه کارتخوان/بانک
                  </button>
                  <button
                    type="button"
                    onClick={() => handleQuickSettleAll('cash')}
                    className="px-2.5 py-1 bg-[#F2F2EE] hover:bg-[#E5E5DF] text-[#171717] border border-[#E5E5DF] rounded-lg font-semibold text-[11px] transition"
                  >
                    تسویه نقدی
                  </button>
                  <button
                    type="button"
                    onClick={() => handleQuickSettleAll('clear')}
                    className="px-2 py-1 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-lg font-bold text-[11px] transition"
                  >
                    نسیه کامل
                  </button>
                </div>
              </div>

              {/* Add Payment Type Trigger Buttons */}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => addBankItem()}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-indigo-50 border border-indigo-300 text-indigo-700 rounded-xl text-xs font-bold shadow-xs transition transform hover:-translate-y-0.5"
                >
                  <Landmark className="w-3.5 h-3.5 text-indigo-600" />
                  <span>+ افزودن واریزی بانکی / پوز (POS)</span>
                </button>
                <button
                  type="button"
                  onClick={() => addCashItem()}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-emerald-50 border border-emerald-300 text-emerald-700 rounded-xl text-xs font-bold shadow-xs transition transform hover:-translate-y-0.5"
                >
                  <DollarSign className="w-3.5 h-3.5 text-emerald-600" />
                  <span>+ افزودن دریافت/پرداخت نقد (صندوق)</span>
                </button>
                <button
                  type="button"
                  onClick={addChequeItem}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-amber-50 border border-amber-300 text-amber-800 rounded-xl text-xs font-bold shadow-xs transition transform hover:-translate-y-0.5"
                >
                  <FileCheck className="w-3.5 h-3.5 text-amber-600" />
                  <span>+ ثبت چک صیادی</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (discountSettlement === 0 && remainingCredit > 0) {
                      setDiscountSettlement(remainingCredit);
                    } else if (discountSettlement === 0) {
                      setDiscountSettlement(1000);
                    }
                  }}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-rose-50 border border-rose-300 text-rose-700 rounded-xl text-xs font-bold shadow-xs transition transform hover:-translate-y-0.5"
                >
                  <Tag className="w-3.5 h-3.5 text-rose-600" />
                  <span>+ تخفیف تسویه پایانی</span>
                </button>
              </div>

              {/* Settlement Discount Row */}
              {discountSettlement > 0 && (
                <div className="flex flex-col sm:flex-row items-center justify-between gap-3 bg-rose-50/70 p-2.5 rounded-xl border border-rose-200 text-xs">
                  <div className="flex items-center gap-2">
                    <Tag className="w-4 h-4 text-rose-600 shrink-0" />
                    <div>
                      <span className="font-bold text-rose-950">تخفیف تسویه پایانی فاکتور:</span>
                      <span className="text-[10px] text-rose-700 block">
                        تخفیف اعطایی هنگام تسویه (به عنوان تخفیف نقدی در سند حسابداری ثبت می‌شود)
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      inputMode="numeric"
                      dir="ltr"
                      value={formatNumberWithCommas(discountSettlement)}
                      onFocus={handleInputFocus}
                      onChange={(e) => setDiscountSettlement(Math.max(0, parseNumberFromInput(e.target.value)))}
                      className="w-36 font-mono font-bold text-left bg-white border border-rose-300 focus:border-rose-500 rounded-lg px-2.5 py-1 text-xs outline-hidden text-rose-800"
                    />
                    <span className="text-slate-500 text-xs">{settings.currency}</span>
                    <button
                      type="button"
                      onClick={() => setDiscountSettlement(0)}
                      className="p-1 text-rose-400 hover:text-rose-700 rounded transition"
                      title="حذف تخفیف تسویه"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}

              {/* 1. Multi-Bank Payments List */}
              {bankList.length > 0 && (
                <div className="space-y-2">
                  <div className="text-[11px] font-bold text-indigo-900 flex items-center justify-between">
                    <span className="flex items-center gap-1.5">
                      <Landmark className="w-3.5 h-3.5 text-indigo-600" />
                      <span>واریزی‌های بانکی و دستگاه‌های کارتخوان ({bankList.length} ردیف):</span>
                    </span>
                    <span className="font-mono text-indigo-700">
                      مجموع بانک‌ها: {formatCurrency(totalBankPaid, settings.currency)}
                    </span>
                  </div>

                  {bankList.map((b, idx) => (
                    <div
                      key={idx}
                      className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center bg-white p-2.5 rounded-xl border border-indigo-100 shadow-xs text-xs"
                    >
                      {/* Select Bank */}
                      <div className="sm:col-span-4">
                        <label className="text-[10px] text-slate-500 font-bold block sm:hidden">حساب بانکی:</label>
                        <select
                          value={b.bankId}
                          onChange={(e) => {
                            const bank = bankAccounts.find((bk) => bk.id === e.target.value);
                            setBankList((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, bankId: e.target.value, bankTitle: bank?.title || '' } : item
                              )
                            );
                          }}
                          className="w-full bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs font-bold text-slate-800 focus:bg-white focus:border-indigo-500 outline-hidden"
                        >
                          {bankAccounts
                            .filter((bk) => bk.type === 'bank' || bk.type === 'pos')
                            .map((bk) => (
                              <option key={bk.id} value={bk.id}>
                                {bk.title} ({bk.bankName} - {bk.accountNumber})
                              </option>
                            ))}
                        </select>
                      </div>

                      {/* Bank Amount */}
                      <div className="sm:col-span-4">
                        <label className="text-[10px] text-slate-500 font-bold block sm:hidden">مبلغ واریزی:</label>
                        <div className="relative">
                          <input
                            type="text"
                            inputMode="numeric"
                            dir="ltr"
                            placeholder="مبلغ واریزی..."
                            value={formatNumberWithCommas(b.amount)}
                            onFocus={handleInputFocus}
                            onChange={(e) => {
                              const val = parseNumberFromInput(e.target.value);
                              setBankList((prev) =>
                                prev.map((item, i) => (i === idx ? { ...item, amount: val } : item))
                              );
                            }}
                            className="w-full font-mono font-bold text-left bg-slate-50 border border-slate-300 focus:bg-white focus:border-indigo-500 rounded-lg pl-2 pr-2 py-1.5 text-xs outline-hidden"
                          />
                        </div>
                      </div>

                      {/* Tracking / Reference Code */}
                      <div className="sm:col-span-3">
                        <label className="text-[10px] text-slate-500 font-bold block sm:hidden">شماره پیگیری/ارجاع:</label>
                        <input
                          type="text"
                          placeholder="کد پیگیری / شماره ارجاع..."
                          value={b.trackingCode || ''}
                          onChange={(e) => {
                            const val = e.target.value;
                            setBankList((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, trackingCode: val } : item))
                            );
                          }}
                          className="w-full bg-slate-50 border border-slate-300 focus:bg-white focus:border-indigo-500 rounded-lg px-2 py-1.5 text-xs font-mono outline-hidden"
                        />
                      </div>

                      {/* Actions (Assign remainder or Delete) */}
                      <div className="sm:col-span-1 flex items-center justify-end gap-1">
                        {remainingCredit > 0 && (
                          <button
                            type="button"
                            onClick={() => assignRemainingToBank(idx)}
                            title={`افزودن مانده (${formatCurrency(remainingCredit, settings.currency)}) به این بانک`}
                            className="p-1 text-emerald-600 hover:bg-emerald-50 rounded transition font-mono text-[10px] font-bold"
                          >
                            +مانده
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setBankList((prev) => prev.filter((_, i) => i !== idx))}
                          className="p-1 text-slate-400 hover:text-rose-600 rounded transition"
                          title="حذف این واریزی"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* 2. Cash Payments List */}
              {cashList.length > 0 && (
                <div className="space-y-2">
                  <div className="text-[11px] font-bold text-emerald-900 flex items-center justify-between">
                    <span className="flex items-center gap-1.5">
                      <DollarSign className="w-3.5 h-3.5 text-emerald-600" />
                      <span>دریافت و پرداخت‌های نقدی (صندوق‌ها):</span>
                    </span>
                    <span className="font-mono text-emerald-700">
                      مجموع نقد: {formatCurrency(totalCashPaid, settings.currency)}
                    </span>
                  </div>

                  {cashList.map((c, idx) => (
                    <div
                      key={idx}
                      className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center bg-white p-2.5 rounded-xl border border-emerald-100 shadow-xs text-xs"
                    >
                      <div className="sm:col-span-6">
                        <select
                          value={c.cashId}
                          onChange={(e) => {
                            const cash = bankAccounts.find((bk) => bk.id === e.target.value);
                            setCashList((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, cashId: e.target.value, cashTitle: cash?.title || '' } : item
                              )
                            );
                          }}
                          className="w-full bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs font-bold text-slate-800 focus:bg-white outline-hidden"
                        >
                          {bankAccounts
                            .filter((bk) => bk.type === 'cash')
                            .map((bk) => (
                              <option key={bk.id} value={bk.id}>
                                {bk.title}
                              </option>
                            ))}
                        </select>
                      </div>
                      <div className="sm:col-span-5">
                        <input
                          type="text"
                          inputMode="numeric"
                          dir="ltr"
                          placeholder="مبلغ نقد..."
                          value={formatNumberWithCommas(c.amount)}
                          onFocus={handleInputFocus}
                          onChange={(e) => {
                            const val = parseNumberFromInput(e.target.value);
                            setCashList((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, amount: val } : item))
                            );
                          }}
                          className="w-full font-mono font-bold text-left bg-slate-50 border border-slate-300 focus:bg-white rounded-lg px-2.5 py-1.5 text-xs outline-hidden"
                        />
                      </div>
                      <div className="sm:col-span-1 flex items-center justify-end gap-1">
                        {remainingCredit > 0 && (
                          <button
                            type="button"
                            onClick={() => assignRemainingToCash(idx)}
                            title="افزودن مانده به این صندوق"
                            className="p-1 text-emerald-600 hover:bg-emerald-50 rounded transition font-mono text-[10px] font-bold"
                          >
                            +مانده
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setCashList((prev) => prev.filter((_, i) => i !== idx))}
                          className="p-1 text-slate-400 hover:text-rose-600 rounded transition"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* 3. Cheques List */}
              {chequeList.length > 0 && (
                <div className="space-y-2">
                  <div className="text-[11px] font-bold text-amber-900 flex items-center justify-between">
                    <span className="flex items-center gap-1.5">
                      <FileCheck className="w-3.5 h-3.5 text-amber-600" />
                      <span>اسناد دریافتنی / پرداختنی (چک‌های صیادی):</span>
                    </span>
                    <span className="font-mono text-amber-700">
                      مجموع چک‌ها: {formatCurrency(totalCheques, settings.currency)}
                    </span>
                  </div>

                  {chequeList.map((ch, idx) => (
                    <div
                      key={ch.id}
                      className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center bg-white p-2.5 rounded-xl border border-amber-100 shadow-xs text-xs"
                    >
                      <div className="sm:col-span-3">
                        <input
                          type="text"
                          placeholder="نام بانک صادرکننده..."
                          value={ch.bankName}
                          onChange={(e) => {
                            const val = e.target.value;
                            setChequeList((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, bankName: val } : item))
                            );
                          }}
                          className="w-full bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs outline-hidden"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <input
                          type="text"
                          placeholder="شماره چک..."
                          value={ch.chequeNumber}
                          onChange={(e) => {
                            const val = e.target.value;
                            setChequeList((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, chequeNumber: val } : item))
                            );
                          }}
                          className="w-full font-mono bg-slate-50 border border-slate-300 rounded-lg px-2 py-1.5 text-xs outline-hidden"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <input
                          type="text"
                          placeholder="سررسید (۱۴۰۳/۰۶/۳۰)..."
                          value={ch.dueDate}
                          onChange={(e) => {
                            const val = e.target.value;
                            setChequeList((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, dueDate: val } : item))
                            );
                          }}
                          className="w-full font-mono text-center bg-slate-50 border border-slate-300 rounded-lg px-2 py-1.5 text-xs outline-hidden"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <input
                          type="text"
                          placeholder="شناسه صیاد..."
                          value={ch.sayadNumber || ''}
                          onChange={(e) => {
                            const val = e.target.value;
                            setChequeList((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, sayadNumber: val } : item))
                            );
                          }}
                          className="w-full font-mono text-xs bg-slate-50 border border-slate-300 rounded-lg px-2 py-1.5 outline-hidden"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <input
                          type="text"
                          inputMode="numeric"
                          dir="ltr"
                          placeholder="مبلغ چک..."
                          value={formatNumberWithCommas(ch.amount)}
                          onFocus={handleInputFocus}
                          onChange={(e) => {
                            const val = parseNumberFromInput(e.target.value);
                            setChequeList((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, amount: val } : item))
                            );
                          }}
                          className="w-full font-mono font-bold text-left bg-slate-50 border border-slate-300 rounded-lg px-2 py-1.5 text-xs outline-hidden"
                        />
                      </div>
                      <div className="sm:col-span-1 text-center">
                        <button
                          type="button"
                          onClick={() => setChequeList((prev) => prev.filter((_, i) => i !== idx))}
                          className="p-1 text-slate-400 hover:text-rose-600 rounded transition"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Settlement Summary Real-time Breakdown & Equation */}
              <div className="pt-2.5 text-xs border-t border-indigo-100 bg-white/90 p-3.5 rounded-xl space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-slate-800 text-xs">خلاصه اقلام تسویه و حساب نسیه:</span>
                  
                  {isOverpaid ? (
                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-rose-100 text-rose-800 rounded-full font-bold text-[11px] border border-rose-200">
                        <AlertCircle className="w-3.5 h-3.5 text-rose-600 animate-pulse" />
                        <span>مبالغ تسویه {formatCurrency(overpaidAmount, settings.currency)} بیشتر از فاکتور است!</span>
                      </span>
                      <button
                        type="button"
                        onClick={handleAutoBalanceSettlement}
                        className="px-2.5 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-lg font-bold text-[11px] shadow-xs transition"
                      >
                        ⚡ تراز خودکار تسویه
                      </button>
                    </div>
                  ) : remainingCredit === 0 ? (
                    <span className="inline-flex items-center gap-1 px-3 py-1 bg-emerald-100 text-emerald-800 rounded-full font-bold text-[11px] border border-emerald-200">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                      <span>تراز تسویه ۱۰۰٪ منطبق است (فاکتور کاملاً تسویه شده)</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-3 py-1 bg-amber-100 text-amber-800 rounded-full font-bold text-[11px] border border-amber-200">
                      <CheckCircle2 className="w-3.5 h-3.5 text-amber-600" />
                      <span>تراز تسویه صحیح است (مانده در حساب نسیه طرف حساب)</span>
                    </span>
                  )}
                </div>

                {/* Mathematical Visual Equation */}
                <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="bg-indigo-100 text-indigo-900 font-bold px-2 py-0.5 rounded">
                      جمع فاکتور: {formatCurrency(grandTotal, settings.currency)}
                    </span>
                    <span className="font-bold text-slate-400">=</span>
                    <span className={`px-2 py-0.5 rounded font-bold ${remainingCredit > 0 ? 'bg-amber-100 text-amber-900' : 'bg-slate-100 text-slate-600'}`}>
                      نسیه: {formatCurrency(remainingCredit, settings.currency)}
                    </span>
                    <span className="font-bold text-slate-400">+</span>
                    <span className={`px-2 py-0.5 rounded font-bold ${totalBankPaid > 0 ? 'bg-indigo-50 text-indigo-800 border border-indigo-200' : 'bg-slate-100 text-slate-600'}`}>
                      بانک: {formatCurrency(totalBankPaid, settings.currency)}
                    </span>
                    <span className="font-bold text-slate-400">+</span>
                    <span className={`px-2 py-0.5 rounded font-bold ${totalCashPaid > 0 ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-slate-100 text-slate-600'}`}>
                      نقد: {formatCurrency(totalCashPaid, settings.currency)}
                    </span>
                    <span className="font-bold text-slate-400">+</span>
                    <span className={`px-2 py-0.5 rounded font-bold ${totalCheques > 0 ? 'bg-amber-50 text-amber-800 border border-amber-200' : 'bg-slate-100 text-slate-600'}`}>
                      چک: {formatCurrency(totalCheques, settings.currency)}
                    </span>
                    {discountSettlement > 0 && (
                      <>
                        <span className="font-bold text-slate-400">+</span>
                        <span className="bg-rose-100 text-rose-900 font-bold px-2 py-0.5 rounded">
                          تخفیف تسویه: {formatCurrency(discountSettlement, settings.currency)}
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Modal Footer / Action Buttons */}
          <div className="flex items-center justify-between gap-3 pt-3 border-t border-slate-200 bg-slate-50 -mx-3 -mb-3 sm:-mx-4 sm:-mb-4 p-3 sm:p-4 rounded-b-2xl sticky bottom-0 z-20">
            <div className="text-xs">
              <span className="text-slate-500 hidden sm:inline">جمع نهایی فاکتور: </span>
              <span className="font-mono font-bold text-sm sm:text-base text-indigo-700">
                {formatCurrency(grandTotal, settings.currency)}
              </span>
              {isOverpaid && (
                <span className="mr-2 text-rose-600 font-bold text-xs">
                  (عدم تراز تسویه: +{formatCurrency(overpaidAmount, settings.currency)})
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3 sm:px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-200 rounded-xl transition"
              >
                انصراف (Esc)
              </button>
              {onSavedAndPrint && (
                <button
                  type="button"
                  id="btn-submit-and-print-invoice"
                  disabled={isOverpaid}
                  onClick={() => saveInvoiceProcess(true)}
                  className={`flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-xl transition ${
                    isOverpaid
                      ? 'bg-[#D4D4CC] text-white cursor-not-allowed opacity-70'
                      : 'bg-white hover:bg-[#F7F7F5] text-[#171717] border border-[#D4D4CC]'
                  }`}
                >
                  <Printer className="w-4 h-4 text-[#0F5C52]" />
                  <span>ثبت و چاپ فوری فاکتور</span>
                </button>
              )}
              <button
                type="submit"
                id="btn-submit-invoice"
                disabled={isOverpaid}
                className={`flex items-center gap-1.5 px-4 sm:px-5 py-2 text-xs font-semibold text-white rounded-xl transition ${
                  isOverpaid
                    ? 'bg-[#D4D4CC] cursor-not-allowed opacity-70'
                    : 'bg-[#0F5C52] hover:bg-[#0B463E]'
                }`}
              >
                <Receipt className="w-4 h-4" />
                <span>{invoiceToEdit ? 'ذخیره فاکتور' : 'ثبت قطعی فاکتور (Ctrl+Enter)'}</span>
              </button>
            </div>
          </div>
        </form>
        </>
        )}
      </div>
    </div>
  );
};
