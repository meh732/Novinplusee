import React, { createContext, useContext, useState, useEffect, useMemo, useRef } from 'react';
import {
  AccountCategory,
  JournalVoucher,
  Invoice,
  Contact,
  BankAccount,
  ProductCategory,
  Product,
  Expense,
  CompanySettings,
  VoucherItem,
  BackupSnapshot,
  FinancialYearInfo,
  ChequeRecord,
  FinancialTransaction,
  Warehouse,
  FabricLabel,
  DispatchOrder,
  DispatchOrderLine,
  ScannedFabricRollSummary,
  MultiSettlement,
  PaymentApprovalRequest,
  AppNotificationItem,
  AppNotificationCategory,
  ConsumedBarcodeRecord,
  FinancialYearClosingSummary,
  FabricPackageType,
  FabricCoreType,
  WarehouseReceipt,
  WarehouseReceiptItem,
  WarehouseTransfer,
  WarehouseTransferItem,
} from '../types/accounting';
import {
  loadLocalWarehouseOps,
  saveLocalWarehouseOps,
  fetchServerWarehouseOps,
  pushServerWarehouseOps,
} from '../utils/warehouseOpsStorage';
import {
  getDefaultFabricPackageType,
  getProductSecondaryUnit,
  isYarnProduct,
} from '../utils/productUnits';
import {
  dispatchNativeOsNotification,
  playCartableNotificationChime,
  updateAppBadgeCount,
} from '../utils/notificationService';
import {
  defaultCompanySettings,
  defaultChartOfAccounts,
  defaultContacts,
  defaultBankAccounts,
  defaultProductCategories,
  defaultProducts,
  defaultInvoices,
  defaultJournalVouchers,
  defaultExpenses,
  defaultFinancialYears,
  defaultCheques,
  defaultFinancialTransactions
} from '../utils/defaultData';
import { getCurrentShamsiDate } from '../utils/dateUtils';
import { calculateTrialBalance } from '../utils/financialCalculations';
import {
  dispatchBackupToAllAdmins,
  dispatchBijakToWarehouseBots,
  dispatchFinalizedExitToFactoryBots,
  dispatchFinalInvoiceToCustomerBots,
  dispatchChequeDueAlertToBots,
  BotSendResult,
} from '../utils/botBackupService';
import {
  evaluateChequeDueAlerts,
  getChequeDueAlertInfo,
  getNextChequeBackNumber,
  normalizeChequeAlertStages,
} from '../utils/chequeUtils';
import {
  collectArchivedCheques,
  getNextInvoiceNumber,
  getNextSequenceNumber,
} from '../utils/sequenceUtils';
import {
  generateFabricQrCode,
  generateStructuredFabricCode,
  getDescendantWarehouseIds,
  getWarehouseFullPath,
  wouldCreateWarehouseCycle,
  getLabelReferenceCode,
} from '../utils/warehouseUtils';
import { getApiUrl } from '../utils/apiConfig';
import {
  buildConsumedBarcodeRecord,
  executeYearEndClosing,
  mergeStandardIranianAccounts,
  normalizeBarcode,
  validateAddAccount,
  validateBarcodeForSale,
  validateDeleteAccount,
  validateNewBarcode,
  validateUpdateAccount,
} from '../utils/yearEndClosing';
import {
  generatePostgresSqlDump,
  parsePostgresSqlDumpToState,
} from '../utils/postgresSqlBackup';
import {
  checkInMemoryPermission,
  getAuthHeaders,
  getInMemoryAuthToken,
  recordUserAuditEvent,
} from '../utils/authSessionStore';

export interface DbEngineInfo {
  dbEngine: string;
  pgDataDir?: string;
  version: number;
  seqId: number;
  connectedClients?: number;
  lanUrls?: string[];
  lastUpdated?: string;
}

export interface BotBackupLogItem {
  id: number;
  platform: string;
  target_chat_id: string;
  status: string;
  trigger_source: string;
  message: string;
  file_size_kb: number;
  db_version: number;
  created_at: string;
}

export interface SyncMutationItem {
  seq_id: number;
  version: number;
  client_id: string;
  operation: string;
  entity_type: string;
  entity_id?: string | null;
  client_timestamp?: string | null;
  server_timestamp: string;
  summary?: string | null;
}

interface SyncSnapshotState {
  settingsJson: string;
  financialYearsJson: string;
  collections: Record<string, Map<string, string>>;
}

const SYNC_COLLECTION_KEYS = [
  'accounts',
  'contacts',
  'bankAccounts',
  'categories',
  'products',
  'invoices',
  'vouchers',
  'expenses',
  'cheques',
  'financialTransactions',
  'warehouses',
  'fabricLabels',
  'dispatchOrders',
  'paymentApprovals',
  'backups',
] as const;

function buildSyncSnapshot(db: {
  settings: any;
  financialYears: any[];
  [key: string]: any;
}): SyncSnapshotState {
  const collections: Record<string, Map<string, string>> = {};
  for (const key of SYNC_COLLECTION_KEYS) {
    const map = new Map<string, string>();
    const arr = Array.isArray(db[key]) ? db[key] : [];
    for (const item of arr) {
      if (item && typeof item === 'object' && item.id) {
        map.set(String(item.id), JSON.stringify(item));
      }
    }
    collections[key] = map;
  }
  return {
    settingsJson: JSON.stringify(db.settings || {}),
    financialYearsJson: JSON.stringify(Array.isArray(db.financialYears) ? db.financialYears : []),
    collections,
  };
}

interface AccountingContextType {
  settings: CompanySettings;
  updateSettings: (newSettings: Partial<CompanySettings>) => void;

  chartOfAccounts: AccountCategory[];
  addAccountCategory: (account: Omit<AccountCategory, 'id'>) => { success: boolean; message?: string };
  updateAccountCategory: (id: string, account: Partial<AccountCategory>) => { success: boolean; message?: string };
  deleteAccountCategory: (id: string) => { success: boolean; message?: string };
  restoreStandardIranianAccounts: () => { addedCount: number };

  contacts: Contact[];
  addContact: (contact: Omit<Contact, 'id' | 'code' | 'createdAt'> & { code?: string }) => Contact;
  updateContact: (id: string, contact: Partial<Contact>) => void;
  deleteContact: (id: string) => boolean;

  bankAccounts: BankAccount[];
  addBankAccount: (bank: Omit<BankAccount, 'id' | 'code'> & { code?: string }) => BankAccount;
  updateBankAccount: (id: string, bank: Partial<BankAccount>) => void;
  deleteBankAccount: (id: string) => boolean;

  productCategories: ProductCategory[];
  addProductCategory: (cat: Omit<ProductCategory, 'id' | 'code'> & { code?: string }) => ProductCategory;
  updateProductCategory: (id: string, cat: Partial<ProductCategory>) => void;
  deleteProductCategory: (id: string) => boolean;

  products: Product[];
  addProduct: (prd: Omit<Product, 'id' | 'code'> & { code?: string }) => Product;
  updateProduct: (id: string, prd: Partial<Product>) => void;
  deleteProduct: (id: string) => boolean;
  performStocktaking: (
    adjustments: {
      productId: string;
      countedQty: number;
      reason?: string;
      warehouseId?: string;
      warehousePath?: string;
      qrCodes?: string[];
    }[],
    date?: string,
    notes?: string
  ) => JournalVoucher | null;
  performLabelStocktaking: (input: {
    warehouseId: string; // 'all' or specific warehouseId
    date?: string;
    notes?: string;
    operatorName?: string;
    missingLabelIdsToWriteOff: string[];
    misplacedLabelIdsToMove: string[];
    dispatchedLabelIdsToRestore: string[];
  }) => {
    success: boolean;
    message: string;
    voucherNumber?: number;
    transferredCount: number;
    writtenOffCount: number;
    restoredCount: number;
    transferNumbers: number[];
  };

  vouchers: JournalVoucher[];
  addVoucher: (vch: Omit<JournalVoucher, 'id' | 'voucherNumber' | 'createdAt'> & { voucherNumber?: number }) => JournalVoucher;
  updateVoucher: (id: string, vch: Partial<JournalVoucher>) => void;
  deleteVoucher: (id: string) => boolean;

  invoices: Invoice[];
  addInvoice: (inv: Omit<Invoice, 'id' | 'invoiceNumber' | 'createdAt'> & { invoiceNumber?: number }) => Invoice;
  updateInvoice: (id: string, inv: Partial<Invoice>) => void;
  deleteInvoice: (id: string) => boolean;

  expenses: Expense[];
  addExpense: (exp: Omit<Expense, 'id' | 'expenseNumber' | 'createdAt'> & { expenseNumber?: number }) => Expense;
  updateExpense: (id: string, exp: Partial<Expense>) => void;
  deleteExpense: (id: string) => boolean;

  // Cheque & Treasury Management
  cheques: ChequeRecord[];
  addCheque: (chq: Omit<ChequeRecord, 'id' | 'createdAt'>) => ChequeRecord;
  updateCheque: (id: string, chq: Partial<ChequeRecord>) => void;
  deleteCheque: (id: string) => boolean;
  depositCheque: (id: string, bankAccountId: string, date?: string) => boolean;
  endorseCheque: (id: string, targetContactId: string, date?: string, notes?: string) => boolean;
  passCheque: (id: string, bankAccountId: string, date?: string) => boolean;
  bounceCheque: (id: string, date?: string, reason?: string) => boolean;
  returnCheque: (id: string, date?: string) => boolean;
  batchOperateCheques: (input: {
    chequeIds: string[];
    action: 'deposit' | 'pass' | 'endorse' | 'bounce' | 'return';
    date?: string;
    bankAccountId?: string;
    targetContactId?: string;
    reason?: string;
  }) => {
    successCount: number;
    skippedCount: number;
    processedNumbers: string[];
    skippedReasons: string[];
    totalProcessedAmount: number;
  };
  checkAndDispatchChequeAlerts: (options?: {
    forceSendToBot?: boolean;
    specificChequeId?: string;
    manualTrigger?: boolean;
  }) => Promise<{
    checkedCount: number;
    triggeredCount: number;
    botSentCount: number;
    message: string;
  }>;

  // Ready Financial Transactions (Receipts, Payments, Transfers)
  financialTransactions: FinancialTransaction[];
  addFinancialTransaction: (
    tx: Omit<FinancialTransaction, 'id' | 'transactionNumber' | 'createdAt'> & { transactionNumber?: number }
  ) => FinancialTransaction;
  deleteFinancialTransaction: (id: string) => boolean;

  // Management Payment Approval Cartable (کارتابل تایید مدیریت برای پرداخت‌ها)
  paymentApprovals: PaymentApprovalRequest[];
  submitPaymentForApproval: (input: {
    date: string;
    amount: number;
    title: string;
    description?: string;
    contactId?: string;
    contactName?: string;
    sourceAccountId?: string;
    sourceAccountTitle?: string;
    paymentMethod?: 'bank' | 'cash' | 'pos';
    trackingNumber?: string;
    requestedBy?: string;
  }) => PaymentApprovalRequest;
  approvePaymentRequest: (
    id: string,
    options?: {
      reviewedBy?: string;
      reviewNotes?: string;
      sourceAccountId?: string;
      trackingNumber?: string;
    }
  ) => { success: boolean; message: string; transaction?: FinancialTransaction };
  rejectPaymentRequest: (
    id: string,
    reason?: string,
    reviewedBy?: string
  ) => { success: boolean; message: string };
  deletePaymentApproval: (id: string) => boolean;

  // Cartable Notifications (In-app + Phone & Desktop OS)
  notifications: AppNotificationItem[];
  unreadNotificationCount: number;
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;
  clearNotifications: () => void;
  sendTestOsNotification: () => Promise<boolean>;

  // Financial Year Management
  financialYears: FinancialYearInfo[];
  createNewFinancialYear: (year: string, title?: string, startDate?: string, endDate?: string) => FinancialYearInfo;
  closeFinancialYear: (
    yearToClose: string,
    newYear: string
  ) => { success: boolean; message: string; summary?: FinancialYearClosingSummary };
  switchFinancialYear: (year: string) => void;

  // Partners Management
  recordPartnerTransaction: (
    partnerId: string,
    type: 'deposit' | 'withdrawal',
    amount: number,
    bankAccountId: string,
    description: string,
    date?: string
  ) => JournalVoucher;

  resetToDefaultData: () => void;
  runSampleAccountingScenario: () => Promise<void>;
  clearAllDataToZero: () => Promise<void>;
  exportDatabaseSQL: () => Promise<void>;
  importDatabaseSQL: (sqlContent: string) => Promise<{ ok: boolean; error?: string }>;
  exportDatabaseJSON: () => void;
  importDatabaseJSON: (jsonData: string) => boolean;

  // Smart Backup & Snapshot Archive
  autoBackupSnapshots: BackupSnapshot[];
  createBackupSnapshot: (reason?: string) => BackupSnapshot;
  restoreSnapshot: (snapshotId: string) => boolean;
  deleteSnapshot: (snapshotId: string) => void;
  clearAllSnapshots: () => void;
  exportSnapshotSQL: (snapshot: BackupSnapshot) => void;
  exportSnapshotJSON: (snapshot: BackupSnapshot) => void;
  lastBackupTime: string | null;
  triggerBotBackupNow: () => Promise<BotSendResult[]>;

  // Warehouses (Unlimited Root & Nested Sub-warehouses)
  warehouses: Warehouse[];
  addWarehouse: (wh: Omit<Warehouse, 'id' | 'code' | 'createdAt'> & { code?: string }) => Warehouse;
  updateWarehouse: (id: string, wh: Partial<Warehouse>) => { success: boolean; message?: string };
  deleteWarehouse: (id: string) => { success: boolean; message?: string };

  // Fabric Labels (طاقه / کامپکت با وزن و رنگ و کد QR یک‌بارمصرف)
  fabricLabels: FabricLabel[];
  consumedBarcodes: ConsumedBarcodeRecord[];
  addFabricLabel: (
    lbl: Omit<FabricLabel, 'id' | 'qrCode' | 'createdAt' | 'status'> & { qrCode?: string; status?: FabricLabel['status'] },
    syncProductStock?: boolean
  ) => FabricLabel;
  addFabricLabelsBatch: (
    items: (Omit<FabricLabel, 'id' | 'qrCode' | 'createdAt' | 'status'> & { qrCode?: string })[],
    syncProductStock?: boolean
  ) => FabricLabel[];
  addFabricLabelsBatchValidated: (
    items: (Omit<FabricLabel, 'id' | 'qrCode' | 'createdAt' | 'status'> & { qrCode?: string })[],
    syncProductStock?: boolean
  ) => { created: FabricLabel[]; rejected: { qrCode: string; reason: string }[] };
  updateFabricLabel: (id: string, lbl: Partial<FabricLabel>) => { success: boolean; message?: string };
  deleteFabricLabel: (id: string, syncProductStock?: boolean) => boolean;
  transferFabricLabelsWarehouse: (labelIds: string[], targetWarehouseId: string, notes?: string) => number;

  // Warehouse Inbound Receipts (رسید انبار و باسکول) & Inter-Warehouse Transfers (حواله بین انبارها)
  warehouseReceipts: WarehouseReceipt[];
  warehouseTransfers: WarehouseTransfer[];
  createWarehouseReceipt: (input: {
    warehouseId: string;
    date?: string;
    supplierId?: string;
    supplierName?: string;
    entryType?: 'purchase' | 'production' | 'opening';
    notes?: string;
    operatorName?: string;
  }) => WarehouseReceipt;
  addRollToWarehouseReceipt: (
    receiptId: string,
    itemInput: {
      productId: string;
      packageType: FabricPackageType | 'carton' | 'unit';
      packageCount?: number;
      weightKg: number;
      grossWeightKg?: number;
      coreWeightKg?: number;
      nylonWeightKg?: number;
      otherTareWeightKg?: number;
      tareWeightKg?: number;
      coreType?: FabricCoreType;
      colorName?: string;
      colorCode?: string;
      lotNumber?: string;
      customQr?: string;
      notes?: string;
    }
  ) => { success: boolean; message?: string; item?: WarehouseReceiptItem; label?: FabricLabel };
  removeItemFromWarehouseReceipt: (receiptId: string, itemId: string) => boolean;
  updateWarehouseReceiptMeta: (
    receiptId: string,
    updates: Partial<Pick<WarehouseReceipt, 'warehouseId' | 'supplierId' | 'supplierName' | 'date' | 'notes' | 'entryType'>>
  ) => void;
  deleteWarehouseReceipt: (receiptId: string) => { success: boolean; message?: string };
  createWarehouseTransfer: (input: {
    fromWarehouseId: string;
    toWarehouseId: string;
    date?: string;
    labelIds?: string[];
    bulkItems?: {
      productId: string;
      packageCount: number;
      quantity: number;
      packageType?: FabricPackageType | 'carton' | 'unit';
      colorName?: string;
    }[];
    driverName?: string;
    notes?: string;
    operatorName?: string;
  }) => { success: boolean; message?: string; transfer?: WarehouseTransfer };

  // Dispatch Orders (حواله خروج کارفرما -> بیجک بدون فی -> اسکن QR انبار -> فاکتور نهایی و ارسال به مشتری)
  dispatchOrders: DispatchOrder[];
  createDispatchOrder: (input: {
    contactId: string;
    date?: string;
    lines: Omit<DispatchOrderLine, 'id' | 'scannedLabelIds' | 'actualCount' | 'actualWeightKg'>[];
    notes?: string;
    autoIssueInvoiceOnFinalize?: boolean;
    sendToWarehouseBot?: boolean;
  }) => Promise<{ order: DispatchOrder; botResults: BotSendResult[] }>;
  updateDispatchOrder: (id: string, updates: Partial<DispatchOrder>) => void;
  deleteDispatchOrder: (id: string) => boolean;
  scanLabelForDispatch: (
    dispatchId: string,
    qrOrLabelId: string,
    targetLineId?: string
  ) => { success: boolean; message: string; label?: FabricLabel };
  unscanLabelFromDispatch: (dispatchId: string, labelId: string) => void;
  finalizeWarehouseDispatch: (
    dispatchId: string,
    clerkName: string,
    warehouseNotes?: string
  ) => Promise<{
    success: boolean;
    message: string;
    finalInvoice?: Invoice;
    botResults?: BotSendResult[];
  }>;
  issueFinalInvoiceFromDispatch: (
    dispatchId: string,
    options?: {
      settlement?: MultiSettlement;
      invoiceNotes?: string;
      sendToCustomerBot?: boolean;
    }
  ) => Promise<{
    success: boolean;
    message: string;
    invoice?: Invoice;
    botResults?: BotSendResult[];
  }>;
  completeDispatchWithInvoice: (
    dispatchId: string,
    invoice: Invoice,
    clerkName?: string
  ) => Promise<{ botResults: BotSendResult[] }>;
  resendBijakToWarehouseBot: (dispatchId: string) => Promise<BotSendResult[]>;
  resendFinalizedExitToFactoryBot: (dispatchId: string) => Promise<BotSendResult[]>;
  resendInvoiceToCustomerBot: (invoiceId: string) => Promise<BotSendResult[]>;

  // Server & Multi-Computer Sync
  serverSyncStatus: 'synced' | 'syncing' | 'offline' | 'error';
  lastServerSyncTime: string | null;
  syncWithServer: () => Promise<void>;
  dbEngineInfo: DbEngineInfo;
  botBackupLogs: BotBackupLogItem[];
  syncMutations: SyncMutationItem[];
  refreshServerDiagnostics: () => Promise<void>;
}

const STORAGE_KEYS = {
  SETTINGS: 'acc_settings_v3',
  ACCOUNTS: 'acc_accounts_v3',
  CONTACTS: 'acc_contacts_v3',
  BANKS: 'acc_banks_v3',
  CATEGORIES: 'acc_categories_v3',
  PRODUCTS: 'acc_products_v3',
  VOUCHERS: 'acc_vouchers_v3',
  INVOICES: 'acc_invoices_v3',
  EXPENSES: 'acc_expenses_v3',
  YEARS: 'acc_financial_years_v3',
  BACKUPS: 'acc_backup_snapshots_v3',
  LAST_BACKUP: 'acc_last_backup_time_v3',
  CHEQUES: 'acc_cheques_v3',
  FIN_TX: 'acc_fin_tx_v3',
  WAREHOUSES: 'acc_warehouses_v3',
  FABRIC_LABELS: 'acc_fabric_labels_v3',
  DISPATCH_ORDERS: 'acc_dispatch_orders_v3',
  PAYMENT_APPROVALS: 'meh_acc_payment_approvals_v1',
  NOTIFICATIONS: 'meh_acc_notifications_v1',
  CONSUMED_BARCODES: 'acc_consumed_barcodes_v1',
};

const AccountingContext = createContext<AccountingContextType | undefined>(undefined);

const normalizeLegacyMehSettings = (raw: CompanySettings): CompanySettings => {
  if (!raw || typeof raw !== 'object') return raw;
  const legacyName = typeof raw.companyName === 'string' ? raw.companyName : '';
  if (!legacyName) return raw;
  const fixed = legacyName.split('م\u064eه').join('م\u0650ه');
  if (fixed === legacyName) return raw;
  return { ...raw, companyName: fixed };
};

export const AccountingProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // 1. Settings
  const [settings, setSettings] = useState<CompanySettings>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.SETTINGS);
      return saved ? normalizeLegacyMehSettings(JSON.parse(saved)) : defaultCompanySettings;
    } catch {
      return defaultCompanySettings;
    }
  });

  // 2. Chart of Accounts
  const [chartOfAccounts, setChartOfAccounts] = useState<AccountCategory[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.ACCOUNTS);
      return saved ? JSON.parse(saved) : defaultChartOfAccounts;
    } catch {
      return defaultChartOfAccounts;
    }
  });

  // 3. Contacts (100% raw startup — zero demo data)
  const [contacts, setContacts] = useState<Contact[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.CONTACTS);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // 4. Banks & Cash (100% raw startup — zero demo data)
  const [bankAccounts, setBankAccounts] = useState<BankAccount[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.BANKS);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // 5. Product Categories (100% raw startup — zero demo data)
  const [productCategories, setProductCategories] = useState<ProductCategory[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.CATEGORIES);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // 6. Products (100% raw startup — zero demo data)
  const [products, setProducts] = useState<Product[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.PRODUCTS);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // 7. Invoices (100% raw startup — zero demo data)
  const [invoices, setInvoices] = useState<Invoice[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.INVOICES);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // 8. Journal Vouchers (100% raw startup — zero demo data)
  const [vouchers, setVouchers] = useState<JournalVoucher[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.VOUCHERS);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // 9. Expenses (100% raw startup — zero demo data)
  const [expenses, setExpenses] = useState<Expense[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.EXPENSES);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // 10. Financial Years
  const [financialYears, setFinancialYears] = useState<FinancialYearInfo[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.YEARS);
      return saved ? JSON.parse(saved) : defaultFinancialYears;
    } catch {
      return defaultFinancialYears;
    }
  });

  // 11. Cheques (Treasury — 100% raw startup, zero demo cheques)
  const [cheques, setCheques] = useState<ChequeRecord[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.CHEQUES);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // 12. Financial Transactions (100% raw startup — zero demo data)
  const [financialTransactions, setFinancialTransactions] = useState<FinancialTransaction[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.FIN_TX);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // 12.5 Warehouses (Unlimited Root & Nested Sub-warehouses)
  const [warehouses, setWarehouses] = useState<Warehouse[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.WAREHOUSES);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // ignore
    }
    return [
      {
        id: 'wh-main',
        code: 'WH-01',
        name: 'انبار مرکزی',
        parentId: null,
        isActive: true,
        description: 'انبار اصلی نگهداری طاقه و کامپکت پارچه',
        createdAt: getCurrentShamsiDate(),
      },
    ];
  });

  // 12.6 Fabric Labels (طاقه و کامپکت بر اساس وزن و رنگ و کد QR)
  const [fabricLabels, setFabricLabels] = useState<FabricLabel[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.FABRIC_LABELS);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // 12.6.5 Permanent Single-Use Sold Barcodes Registry (کدهای بارکد مصرف‌شده / غیرقابل فروش مجدد)
  const [consumedBarcodes, setConsumedBarcodes] = useState<ConsumedBarcodeRecord[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.CONSUMED_BARCODES);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // 12.7 Dispatch Orders (حواله خروج و بیجک انبار)
  const [dispatchOrders, setDispatchOrders] = useState<DispatchOrder[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.DISPATCH_ORDERS);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // 12.7.5 Warehouse Inbound Receipts (Scale) & Inter-Warehouse Transfers
  const [warehouseReceipts, setWarehouseReceipts] = useState<WarehouseReceipt[]>(
    () => loadLocalWarehouseOps().receipts
  );
  const [warehouseTransfers, setWarehouseTransfers] = useState<WarehouseTransfer[]>(
    () => loadLocalWarehouseOps().transfers
  );
  const warehouseOpsHydratedRef = useRef(false);

  // 12.8 Management Payment Approval Cartable
  const [paymentApprovals, setPaymentApprovals] = useState<PaymentApprovalRequest[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.PAYMENT_APPROVALS);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // 12.9 Cartable Notifications (prune orphan cheque_due alerts referencing non-existent cheques)
  const [notifications, setNotifications] = useState<AppNotificationItem[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.NOTIFICATIONS);
      if (!saved) return [];
      const parsed: AppNotificationItem[] = JSON.parse(saved);
      if (!Array.isArray(parsed)) return [];
      const validIds = new Set(cheques.map((c) => c.id));
      return parsed.filter((n) => {
        if (n.category !== 'cheque_due') return true;
        return Boolean(n.targetEntityId && validIds.has(n.targetEntityId));
      });
    } catch {
      return [];
    }
  });

  // 13. Auto-Backup Snapshots & Archive
  const [autoBackupSnapshots, setAutoBackupSnapshots] = useState<BackupSnapshot[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.BACKUPS);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [lastBackupTime, setLastBackupTime] = useState<string | null>(() => {
    try {
      return localStorage.getItem(STORAGE_KEYS.LAST_BACKUP);
    } catch {
      return null;
    }
  });

  // Server Synchronization State
  const [serverSyncStatus, setServerSyncStatus] = useState<'synced' | 'syncing' | 'offline' | 'error'>('synced');
  const [lastServerSyncTime, setLastServerSyncTime] = useState<string | null>(() =>
    new Date().toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  );
  const [dbEngineInfo, setDbEngineInfo] = useState<DbEngineInfo>({
    dbEngine: 'postgresql-embedded',
    version: 1,
    seqId: 0,
    connectedClients: 1,
    lanUrls: [],
  });
  const [botBackupLogs, setBotBackupLogs] = useState<BotBackupLogItem[]>([]);
  const [syncMutations, setSyncMutations] = useState<SyncMutationItem[]>([]);

  const clientIdRef = useRef<string>(
    typeof window !== 'undefined'
      ? 'client_' + Math.random().toString(36).substring(2, 9) + '_' + Date.now()
      : 'server_client'
  );
  const serverVersionRef = useRef<number>(1);
  const isInitialLoadedRef = useRef<boolean>(false);
  const isSavingToServerRef = useRef<boolean>(false);
  const isApplyingRemoteUpdateRef = useRef<boolean>(false);
  const consecutiveFailuresRef = useRef<number>(0);
  const forceReplaceRef = useRef<boolean>(false);
  const lastSyncedSnapshotRef = useRef<SyncSnapshotState | null>(null);
  const knownCartableSignaturesRef = useRef<{
    initialized: boolean;
    dispatchStatuses: Map<string, string>;
    approvalStatuses: Map<string, string>;
  }>({
    initialized: false,
    dispatchStatuses: new Map(),
    approvalStatuses: new Map(),
  });

  // Sync to local storage as offline cache
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(settings));
    } catch (e) { console.error('Error saving settings', e); }
  }, [settings]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.ACCOUNTS, JSON.stringify(chartOfAccounts));
    } catch (e) { console.error('Error saving accounts', e); }
  }, [chartOfAccounts]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.CONTACTS, JSON.stringify(contacts));
    } catch (e) { console.error('Error saving contacts', e); }
  }, [contacts]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.BANKS, JSON.stringify(bankAccounts));
    } catch (e) { console.error('Error saving bankAccounts', e); }
  }, [bankAccounts]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.CATEGORIES, JSON.stringify(productCategories));
    } catch (e) { console.error('Error saving categories', e); }
  }, [productCategories]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.PRODUCTS, JSON.stringify(products));
    } catch (e) { console.error('Error saving products', e); }
  }, [products]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.INVOICES, JSON.stringify(invoices));
    } catch (e) { console.error('Error saving invoices', e); }
  }, [invoices]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.VOUCHERS, JSON.stringify(vouchers));
    } catch (e) { console.error('Error saving vouchers', e); }
  }, [vouchers]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.EXPENSES, JSON.stringify(expenses));
    } catch (e) { console.error('Error saving expenses', e); }
  }, [expenses]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.YEARS, JSON.stringify(financialYears));
    } catch (e) { console.error('Error saving financialYears', e); }
  }, [financialYears]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.CHEQUES, JSON.stringify(cheques));
    } catch (e) { console.error('Error saving cheques', e); }
  }, [cheques]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.FIN_TX, JSON.stringify(financialTransactions));
    } catch (e) { console.error('Error saving financialTransactions', e); }
  }, [financialTransactions]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.WAREHOUSES, JSON.stringify(warehouses));
    } catch (e) { console.error('Error saving warehouses', e); }
  }, [warehouses]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.FABRIC_LABELS, JSON.stringify(fabricLabels));
    } catch (e) { console.error('Error saving fabricLabels', e); }
  }, [fabricLabels]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.CONSUMED_BARCODES, JSON.stringify(consumedBarcodes));
    } catch (e) { console.error('Error saving consumedBarcodes', e); }
    if (warehouseOpsHydratedRef.current) {
      const payload = {
        receipts: warehouseReceipts,
        transfers: warehouseTransfers,
        consumedBarcodes,
        updatedAt: new Date().toISOString(),
      };
      saveLocalWarehouseOps(payload);
      void pushServerWarehouseOps(payload);
    }
  }, [consumedBarcodes]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.DISPATCH_ORDERS, JSON.stringify(dispatchOrders));
    } catch (e) { console.error('Error saving dispatchOrders', e); }
  }, [dispatchOrders]);

  // Hydrate warehouse receipts, transfers & single-use consumed barcodes from central server on startup
  useEffect(() => {
    let active = true;
    const hydrate = async () => {
      const serverOps = await fetchServerWarehouseOps();
      if (!active) return;
      if (serverOps) {
        if (serverOps.receipts.length > 0 || serverOps.transfers.length > 0) {
          setWarehouseReceipts(serverOps.receipts);
          setWarehouseTransfers(serverOps.transfers);
        }
        if (Array.isArray(serverOps.consumedBarcodes) && serverOps.consumedBarcodes.length > 0) {
          setConsumedBarcodes((prev) => {
            const merged = new Map<string, ConsumedBarcodeRecord>();
            prev.forEach((rec) => {
              if (rec?.normalizedCode) merged.set(rec.normalizedCode, rec);
            });
            serverOps.consumedBarcodes!.forEach((rec) => {
              if (rec?.normalizedCode) merged.set(rec.normalizedCode, rec);
            });
            return Array.from(merged.values());
          });
        }
        saveLocalWarehouseOps(serverOps);
      }
      warehouseOpsHydratedRef.current = true;
    };
    void hydrate();
    return () => {
      active = false;
    };
  }, []);

  const persistWarehouseOps = (
    nextReceipts: WarehouseReceipt[],
    nextTransfers: WarehouseTransfer[],
    nextConsumed?: ConsumedBarcodeRecord[],
    replaceConsumedBarcodes = false
  ) => {
    const payload = {
      receipts: nextReceipts,
      transfers: nextTransfers,
      consumedBarcodes: nextConsumed ?? consumedBarcodes,
      replaceConsumedBarcodes,
      updatedAt: new Date().toISOString(),
    };
    saveLocalWarehouseOps(payload);
    void pushServerWarehouseOps(payload);
  };

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.PAYMENT_APPROVALS, JSON.stringify(paymentApprovals));
    } catch (e) { console.error('Error saving paymentApprovals', e); }
  }, [paymentApprovals]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.NOTIFICATIONS, JSON.stringify(notifications));
    } catch (e) { console.error('Error saving notifications', e); }
    const unread = notifications.filter((n) => !n.read).length;
    updateAppBadgeCount(unread);
  }, [notifications]);

  const unreadNotificationCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const pushCartableNotification = (input: {
    category: AppNotificationCategory;
    title: string;
    body: string;
    targetTab: 'finance' | 'warehouses' | 'dashboard';
    targetEntityId?: string;
    playSound?: boolean;
  }) => {
    const newItem: AppNotificationItem = {
      id: `notif-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      category: input.category,
      title: input.title,
      body: input.body,
      targetTab: input.targetTab,
      targetEntityId: input.targetEntityId,
      createdAt: `${getCurrentShamsiDate()} • ${new Date().toLocaleTimeString('fa-IR', {
        hour: '2-digit',
        minute: '2-digit',
      })}`,
      timestamp: Date.now(),
      read: false,
    };

    setNotifications((prev) => [newItem, ...prev.slice(0, 49)]);

    if (input.playSound !== false) {
      playCartableNotificationChime();
    }

    void dispatchNativeOsNotification({
      title: input.title,
      body: input.body,
      tag: `${input.category}-${input.targetEntityId || newItem.id}`,
      targetTab: input.targetTab,
      targetEntityId: input.targetEntityId,
    });
  };

  const markNotificationRead = (id: string) => {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
  };

  const markAllNotificationsRead = () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  };

  const clearNotifications = () => {
    setNotifications([]);
  };

  const sendTestOsNotification = async (): Promise<boolean> => {
    playCartableNotificationChime();
    const sent = await dispatchNativeOsNotification({
      title: 'اعلان کارتابل حسابداری مِه',
      body: 'سیستم نوتیفیکیشن کارتابل انبار و تایید پرداخت مدیریت با موفقیت فعال است.',
      tag: 'meh-test-notification',
      targetTab: 'finance',
      requireInteraction: false,
    });
    return sent;
  };

  // Fetch server PostgreSQL health, chronological mutation log, and bot backup logs
  const refreshServerDiagnostics = async () => {
    try {
      const hasToken = Boolean(getInMemoryAuthToken());
      const [healthRes, logsRes, syncLogRes] = await Promise.all([
        fetch(getApiUrl('/api/health'), { cache: 'no-store' }).catch(() => null),
        hasToken
          ? fetch(getApiUrl('/api/bot-backup/logs?limit=25'), {
              cache: 'no-store',
              headers: getAuthHeaders(),
            }).catch(() => null)
          : Promise.resolve(null),
        hasToken
          ? fetch(getApiUrl('/api/sync-log?limit=25'), {
              cache: 'no-store',
              headers: getAuthHeaders(),
            }).catch(() => null)
          : Promise.resolve(null),
      ]);

      if (healthRes && healthRes.ok) {
        const health = await healthRes.json();
        setDbEngineInfo({
          dbEngine: health.dbEngine || 'postgresql-embedded',
          pgDataDir: health.pgDataDir,
          version: Number(health.version || serverVersionRef.current || 1),
          seqId: Number(health.seqId || 0),
          connectedClients: Number(health.connectedClients || 1),
          lanUrls: Array.isArray(health.lanUrls) ? health.lanUrls : [],
          lastUpdated: health.lastUpdated,
        });
      }
      if (logsRes && logsRes.ok) {
        const data = await logsRes.json();
        if (Array.isArray(data.logs)) setBotBackupLogs(data.logs);
      }
      if (syncLogRes && syncLogRes.ok) {
        const data = await syncLogRes.json();
        if (Array.isArray(data.logs)) setSyncMutations(data.logs);
      }
    } catch {
      // ignore background diagnostics errors
    }
  };

  // Apply server-provided state without triggering save loop
  const applyServerDatabase = (serverDb: any) => {
    if (!serverDb || typeof serverDb !== 'object') return;
    isApplyingRemoteUpdateRef.current = true;

    if (serverDb.settings) setSettings(normalizeLegacyMehSettings(serverDb.settings));
    if (serverDb.accounts && Array.isArray(serverDb.accounts) && serverDb.accounts.length > 0) {
      setChartOfAccounts(serverDb.accounts);
    }
    if (Array.isArray(serverDb.contacts)) setContacts(serverDb.contacts);
    if (Array.isArray(serverDb.bankAccounts)) setBankAccounts(serverDb.bankAccounts);
    if (Array.isArray(serverDb.categories)) setProductCategories(serverDb.categories);
    if (Array.isArray(serverDb.products)) setProducts(serverDb.products);
    if (Array.isArray(serverDb.invoices)) setInvoices(serverDb.invoices);
    if (Array.isArray(serverDb.vouchers)) setVouchers(serverDb.vouchers);
    if (Array.isArray(serverDb.expenses)) setExpenses(serverDb.expenses);
    if (Array.isArray(serverDb.financialYears)) setFinancialYears(serverDb.financialYears);
    if (Array.isArray(serverDb.cheques)) {
      setCheques(serverDb.cheques);
      // Prune any orphan/stale cheque_due notifications referencing cheques that do not exist in the real database
      const validChequeIds = new Set(serverDb.cheques.map((c: any) => c?.id).filter(Boolean));
      setNotifications((prev) =>
        prev.filter((n) => {
          if (n.category !== 'cheque_due') return true;
          if (!n.targetEntityId) return validChequeIds.size > 0;
          return validChequeIds.has(n.targetEntityId);
        })
      );
    }
    if (Array.isArray(serverDb.financialTransactions)) setFinancialTransactions(serverDb.financialTransactions);
    if (Array.isArray(serverDb.warehouses)) {
      setWarehouses(
        serverDb.warehouses.length > 0
          ? serverDb.warehouses
          : [
              {
                id: 'wh-main',
                code: 'WH-01',
                name: 'انبار مرکزی',
                parentId: null,
                isActive: true,
                description: 'انبار اصلی نگهداری طاقه و کامپکت پارچه',
                createdAt: getCurrentShamsiDate(),
              },
            ]
      );
    }
    if (Array.isArray(serverDb.fabricLabels)) setFabricLabels(serverDb.fabricLabels);
    if (Array.isArray(serverDb.dispatchOrders)) setDispatchOrders(serverDb.dispatchOrders);
    if (Array.isArray(serverDb.paymentApprovals)) setPaymentApprovals(serverDb.paymentApprovals);
    if (Array.isArray(serverDb.backups)) setAutoBackupSnapshots(serverDb.backups);

    // Detect remote cartable additions/status updates over multi-device SSE & dispatch phone/desktop OS notifications
    const incomingDispatches: DispatchOrder[] = Array.isArray(serverDb.dispatchOrders) ? serverDb.dispatchOrders : [];
    const incomingApprovals: PaymentApprovalRequest[] = Array.isArray(serverDb.paymentApprovals) ? serverDb.paymentApprovals : [];
    const tracker = knownCartableSignaturesRef.current;

    if (!tracker.initialized) {
      tracker.dispatchStatuses = new Map(incomingDispatches.map((d) => [d.id, d.status]));
      tracker.approvalStatuses = new Map(incomingApprovals.map((a) => [a.id, a.status]));
      tracker.initialized = true;
    } else {
      const currencyLabel = serverDb.settings?.currency || settings.currency || 'تومان';
      for (const d of incomingDispatches) {
        const prevStatus = tracker.dispatchStatuses.get(d.id);
        if (!prevStatus && d.status === 'pending_warehouse') {
          const totalCount = (d.lines || []).reduce((s, l) => s + (Number(l.requestedCount) || 0), 0);
          pushCartableNotification({
            category: 'warehouse_dispatch',
            title: `بیجک و حواله خروج جدید #${d.dispatchNumber}`,
            body: `مشتری: ${d.contactName} • ${totalCount} طاقه/واحد آماده اسکن انبار`,
            targetTab: 'warehouses',
            targetEntityId: d.id,
          });
        } else if (prevStatus && prevStatus !== d.status && d.status === 'warehouse_finalized') {
          pushCartableNotification({
            category: 'warehouse_dispatch',
            title: `خروج انبار نهایی شد (#${d.dispatchNumber})`,
            body: `توسط ${d.warehouseClerkName || 'انباردار'} برای ${d.contactName}`,
            targetTab: 'warehouses',
            targetEntityId: d.id,
          });
        }
        tracker.dispatchStatuses.set(d.id, d.status);
      }

      for (const a of incomingApprovals) {
        const prevStatus = tracker.approvalStatuses.get(a.id);
        if (!prevStatus && a.status === 'pending_manager') {
          pushCartableNotification({
            category: 'payment_approval',
            title: `درخواست تایید پرداخت #${a.requestNumber}`,
            body: `پرداخت به ${a.contactName || 'طرف‌حساب'} • مبلغ ${Number(a.amount).toLocaleString('fa-IR')} ${currencyLabel}`,
            targetTab: 'finance',
            targetEntityId: a.id,
          });
        } else if (prevStatus === 'pending_manager' && a.status === 'approved') {
          pushCartableNotification({
            category: 'payment_approval',
            title: `پرداخت #${a.requestNumber} تایید نهایی شد`,
            body: `مبلغ ${Number(a.amount).toLocaleString('fa-IR')} ${currencyLabel} به ${a.contactName || 'طرف‌حساب'} در سند دوبل ثبت گردید.`,
            targetTab: 'finance',
            targetEntityId: a.id,
          });
        } else if (prevStatus === 'pending_manager' && a.status === 'rejected') {
          pushCartableNotification({
            category: 'payment_approval',
            title: `درخواست پرداخت #${a.requestNumber} رد شد`,
            body: `پرداخت به ${a.contactName || 'طرف‌حساب'}${a.reviewNotes ? ' • علت: ' + a.reviewNotes : ''}`,
            targetTab: 'finance',
            targetEntityId: a.id,
          });
        }
        tracker.approvalStatuses.set(a.id, a.status);
      }
    }

    if (serverDb.version) {
      serverVersionRef.current = Number(serverDb.version);
    }
    lastSyncedSnapshotRef.current = buildSyncSnapshot(serverDb);
    forceReplaceRef.current = false;

    setDbEngineInfo((prev) => ({
      ...prev,
      dbEngine: serverDb.dbEngine || prev.dbEngine,
      version: Number(serverDb.version || prev.version || 1),
      seqId: Number(serverDb.seqId ?? prev.seqId ?? 0),
      lastUpdated: serverDb.lastUpdated || prev.lastUpdated,
    }));

    consecutiveFailuresRef.current = 0;
    setLastServerSyncTime(new Date().toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
    setServerSyncStatus('synced');

    setTimeout(() => {
      isApplyingRemoteUpdateRef.current = false;
      isInitialLoadedRef.current = true;
    }, 550);
  };

  // Load from Central PostgreSQL Server on initial mount or manual click (Server is Single Source of Truth)
  const syncWithServer = async () => {
    if (!getInMemoryAuthToken()) {
      return;
    }
    try {
      setServerSyncStatus('syncing');
      const res = await fetch(getApiUrl('/api/data'), {
        cache: 'no-store',
        headers: getAuthHeaders(),
      });
      if (res.ok) {
        const serverDb = await res.json();
        if (serverDb && typeof serverDb === 'object') {
          applyServerDatabase(serverDb);
        } else {
          isInitialLoadedRef.current = true;
        }
        consecutiveFailuresRef.current = 0;
        setServerSyncStatus('synced');
        void refreshServerDiagnostics();
      } else if (res.status === 401) {
        isInitialLoadedRef.current = false;
        setServerSyncStatus('offline');
      } else {
        isInitialLoadedRef.current = true;
        consecutiveFailuresRef.current += 1;
        if (consecutiveFailuresRef.current > 2) {
          setServerSyncStatus('offline');
        }
      }
    } catch (err) {
      console.warn('Central server sync connection attempt:', err);
      isInitialLoadedRef.current = true;
      consecutiveFailuresRef.current += 1;
      if (consecutiveFailuresRef.current > 2) {
        setServerSyncStatus('offline');
      }
    }
  };

  // 1. Authenticated Initial Load & Single-Use Ticketed SSE across all computers
  useEffect(() => {
    let disposed = false;
    let eventSource: EventSource | null = null;
    let reconnectTimeout: ReturnType<typeof setTimeout> | null = null;

    const closeStream = () => {
      if (reconnectTimeout) {
        clearTimeout(reconnectTimeout);
        reconnectTimeout = null;
      }
      if (eventSource) {
        eventSource.close();
        eventSource = null;
      }
    };

    const connectSSE = async () => {
      if (disposed || !getInMemoryAuthToken()) return;
      closeStream();
      try {
        // Mint a single-use, short-lived SSE ticket so Bearer tokens never appear in URLs or server logs
        const ticketRes = await fetch(getApiUrl('/api/events/ticket'), {
          method: 'POST',
          headers: getAuthHeaders(),
        });
        if (!ticketRes.ok || disposed) {
          if (ticketRes.status !== 401 && !disposed && getInMemoryAuthToken()) {
            reconnectTimeout = setTimeout(() => {
              void connectSSE();
            }, 5000);
          }
          return;
        }
        const ticketJson = await ticketRes.json().catch(() => null);
        const ticket = ticketJson?.ticket;
        if (!ticket || disposed) return;

        eventSource = new EventSource(getApiUrl(`/api/events?ticket=${encodeURIComponent(ticket)}`));

        eventSource.addEventListener('connected', (e: MessageEvent) => {
          consecutiveFailuresRef.current = 0;
          setServerSyncStatus('synced');
          try {
            const info = JSON.parse(e.data);
            if (info) {
              setDbEngineInfo((prev) => ({
                ...prev,
                dbEngine: info.dbEngine || prev.dbEngine,
                version: Number(info.version || prev.version),
                seqId: Number(info.seqId ?? prev.seqId ?? 0),
                lastUpdated: info.lastUpdated || prev.lastUpdated,
              }));
            }
          } catch {}
        });

        eventSource.addEventListener('sync', (e: MessageEvent) => {
          try {
            const payload = JSON.parse(e.data);
            if (payload && payload.data && payload.version) {
              setDbEngineInfo((prev) => ({
                ...prev,
                version: Number(payload.version || prev.version),
                seqId: Number(payload.seqId ?? prev.seqId ?? 0),
                lastUpdated: payload.lastUpdated || prev.lastUpdated,
              }));

              // If this client sent it (and server did NOT merge concurrent changes), skip re-applying state
              if (payload.senderClientId === clientIdRef.current && !payload.mergedConcurrent) {
                serverVersionRef.current = Number(payload.version);
                setLastServerSyncTime(new Date().toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
                setServerSyncStatus('synced');
                return;
              }

              // Apply live ordered update from other clients/computers immediately
              if (payload.version >= serverVersionRef.current) {
                applyServerDatabase(payload.data);
                void refreshServerDiagnostics();
              }
            }
          } catch (err) {
            console.error('Error parsing SSE sync data:', err);
          }
        });

        eventSource.addEventListener('chat', (e: MessageEvent) => {
          try {
            const payload = JSON.parse(e.data);
            window.dispatchEvent(new CustomEvent('meh:chat-event', { detail: payload }));
          } catch {
            // ignore malformed chat event
          }
        });

        eventSource.onopen = () => {
          consecutiveFailuresRef.current = 0;
          setServerSyncStatus('synced');
        };

        eventSource.onerror = () => {
          // Ticket is single-use; re-mint a fresh ticket on disconnect while signed in
          closeStream();
          if (!disposed && getInMemoryAuthToken()) {
            reconnectTimeout = setTimeout(() => {
              void connectSSE();
            }, 4000);
          }
        };
      } catch (err) {
        console.warn('EventSource setup notice:', err);
      }
    };

    if (getInMemoryAuthToken()) {
      void syncWithServer();
      void connectSSE();
    }

    const handleAuthChanged = (evt: Event) => {
      const hasToken = Boolean((evt as CustomEvent<{ hasToken?: boolean }>)?.detail?.hasToken || getInMemoryAuthToken());
      if (hasToken) {
        isInitialLoadedRef.current = false;
        void syncWithServer();
        void connectSSE();
      } else {
        closeStream();
        isInitialLoadedRef.current = false;
        serverVersionRef.current = 0;
      }
    };

    window.addEventListener('meh-auth-changed', handleAuthChanged);

    return () => {
      disposed = true;
      window.removeEventListener('meh-auth-changed', handleAuthChanged);
      closeStream();
    };
  }, []);

  // 2. Save to Central PostgreSQL Server with chronological diffing ("با تقدم و تأخر")
  useEffect(() => {
    if (!isInitialLoadedRef.current || isApplyingRemoteUpdateRef.current || !getInMemoryAuthToken()) return;

    const timer = setTimeout(async () => {
      if (isSavingToServerRef.current || isApplyingRemoteUpdateRef.current) return;
      isSavingToServerRef.current = true;

      try {
        const currentStateSnapshotObj = {
          settings,
          accounts: chartOfAccounts,
          contacts,
          bankAccounts,
          categories: productCategories,
          products,
          invoices,
          vouchers,
          expenses,
          financialYears,
          cheques,
          financialTransactions,
          warehouses,
          fabricLabels,
          dispatchOrders,
          paymentApprovals,
          backups: autoBackupSnapshots,
        };

        const prevSnap = lastSyncedSnapshotRef.current;
        const dirtyIds: Record<string, string[]> = {};
        const deletedIds: Record<string, string[]> = {};
        let dirtySettings = true;
        let dirtyFinancialYears = true;

        if (prevSnap) {
          dirtySettings = JSON.stringify(settings || {}) !== prevSnap.settingsJson;
          dirtyFinancialYears = JSON.stringify(financialYears || []) !== prevSnap.financialYearsJson;

          for (const key of SYNC_COLLECTION_KEYS) {
            const prevMap = prevSnap.collections[key] || new Map<string, string>();
            const currArr = Array.isArray((currentStateSnapshotObj as any)[key])
              ? (currentStateSnapshotObj as any)[key]
              : [];
            const currIds = new Set<string>();
            const colDirty: string[] = [];
            const colDeleted: string[] = [];

            for (const item of currArr) {
              if (!item || typeof item !== 'object' || !item.id) continue;
              const id = String(item.id);
              currIds.add(id);
              const serialized = JSON.stringify(item);
              const prevSerialized = prevMap.get(id);
              if (prevSerialized === undefined || prevSerialized !== serialized) {
                colDirty.push(id);
              }
            }

            for (const oldId of prevMap.keys()) {
              if (!currIds.has(oldId)) {
                colDeleted.push(oldId);
              }
            }

            if (colDirty.length > 0) dirtyIds[key] = colDirty;
            if (colDeleted.length > 0) deletedIds[key] = colDeleted;
          }
        }

        const shouldForceReplace = forceReplaceRef.current;

        const payload = {
          ...currentStateSnapshotObj,
          baseVersion: serverVersionRef.current,
          clientTimestamp: new Date().toISOString(),
          dirtyIds,
          deletedIds,
          dirtySettings,
          dirtyFinancialYears,
          forceReplace: shouldForceReplace,
          senderClientId: clientIdRef.current,
        };

        const res = await fetch(getApiUrl('/api/data'), {
          method: 'POST',
          headers: getAuthHeaders({
            'Content-Type': 'application/json',
            'X-Client-Id': clientIdRef.current,
          }),
          body: JSON.stringify(payload),
        });

        if (res.ok) {
          const resData = await res.json();
          serverVersionRef.current = Number(resData.version || serverVersionRef.current);
          forceReplaceRef.current = false;
          setDbEngineInfo((prev) => ({
            ...prev,
            dbEngine: resData.dbEngine || prev.dbEngine,
            version: Number(resData.version || prev.version),
            seqId: Number(resData.seqId ?? prev.seqId ?? 0),
            lastUpdated: resData.lastUpdated || prev.lastUpdated,
          }));

          if (resData.mergedConcurrent && resData.data) {
            // Another client wrote concurrently: apply merged PostgreSQL snapshot so we get their new records immediately
            applyServerDatabase(resData.data);
          } else {
            lastSyncedSnapshotRef.current = buildSyncSnapshot(resData.data || currentStateSnapshotObj);
          }

          consecutiveFailuresRef.current = 0;
          setLastServerSyncTime(new Date().toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
          setServerSyncStatus('synced');
          void refreshServerDiagnostics();
        } else {
          consecutiveFailuresRef.current += 1;
          if (consecutiveFailuresRef.current > 2) {
            setServerSyncStatus('error');
          }
        }
      } catch (err) {
        consecutiveFailuresRef.current += 1;
        if (consecutiveFailuresRef.current > 2) {
          setServerSyncStatus('offline');
        }
      } finally {
        isSavingToServerRef.current = false;
      }
    }, 450);

    return () => clearTimeout(timer);
  }, [
    settings,
    chartOfAccounts,
    contacts,
    bankAccounts,
    productCategories,
    products,
    invoices,
    vouchers,
    expenses,
    financialYears,
    cheques,
    financialTransactions,
    warehouses,
    fabricLabels,
    dispatchOrders,
    paymentApprovals,
    autoBackupSnapshots,
  ]);

  // 3. Fallback polling for backup & window focus check
  useEffect(() => {
    const checkServerVersion = async () => {
      if (!getInMemoryAuthToken() || !isInitialLoadedRef.current || isSavingToServerRef.current || isApplyingRemoteUpdateRef.current) return;
      try {
        const res = await fetch(getApiUrl('/api/version'), {
          cache: 'no-store',
          headers: getAuthHeaders(),
        });
        if (res.ok) {
          const verInfo = await res.json();
          if (verInfo.version && Number(verInfo.version) > serverVersionRef.current) {
            await syncWithServer();
          } else {
            consecutiveFailuresRef.current = 0;
            setServerSyncStatus('synced');
          }
        }
      } catch {
        // silent
      }
    };

    const interval = setInterval(checkServerVersion, 4000);
    window.addEventListener('focus', checkServerVersion);

    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', checkServerVersion);
    };
  }, []);

  // Methods
  const updateSettings = (newSettings: Partial<CompanySettings>) => {
    setSettings((prev) => ({ ...prev, ...newSettings }));
  };

  const addAccountCategory = (account: Omit<AccountCategory, 'id'>) => {
    const check = validateAddAccount(account, chartOfAccounts);
    if (!check.valid) {
      return { success: false, message: check.message };
    }
    const newAccount: AccountCategory = {
      ...account,
      code: account.code.trim(),
      title: account.title.trim(),
      parentCode: account.parentCode?.trim() || undefined,
      id: `acc-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
    };
    setChartOfAccounts((prev) => [...prev, newAccount].sort((a, b) => a.code.localeCompare(b.code)));
    return { success: true };
  };

  const updateAccountCategory = (id: string, account: Partial<AccountCategory>) => {
    const check = validateUpdateAccount(id, account, chartOfAccounts);
    if (!check.valid) {
      return { success: false, message: check.message };
    }
    const existing = chartOfAccounts.find((a) => a.id === id);
    if (!existing) return { success: false, message: 'سرفصل یافت نشد.' };

    const nextCode = account.code !== undefined ? account.code.trim() : existing.code;
    const nextTitle = account.title !== undefined ? account.title.trim() : existing.title;
    const codeChanged = nextCode !== existing.code;
    const titleChanged = nextTitle !== existing.title;

    setChartOfAccounts((prev) =>
      prev
        .map((a) => {
          if (a.id === id) {
            return {
              ...a,
              ...account,
              code: nextCode,
              title: nextTitle,
              parentCode: account.parentCode !== undefined ? account.parentCode?.trim() || undefined : a.parentCode,
            };
          }
          if (codeChanged && a.parentCode === existing.code) {
            return { ...a, parentCode: nextCode };
          }
          return a;
        })
        .sort((a, b) => a.code.localeCompare(b.code))
    );

    if (codeChanged || titleChanged) {
      setVouchers((prev) =>
        prev.map((v) => {
          const hasMatch = v.items.some((it) => it.accountCode === existing.code);
          if (!hasMatch) return v;
          return {
            ...v,
            items: v.items.map((it) =>
              it.accountCode === existing.code
                ? { ...it, accountCode: nextCode, accountTitle: nextTitle }
                : it
            ),
          };
        })
      );
    }

    return { success: true };
  };

  const deleteAccountCategory = (id: string) => {
    const check = validateDeleteAccount(id, chartOfAccounts, vouchers);
    if (!check.valid) {
      return { success: false, message: check.message };
    }
    setChartOfAccounts((prev) => prev.filter((a) => a.id !== id));
    return { success: true };
  };

  const restoreStandardIranianAccounts = () => {
    const { merged, addedCount } = mergeStandardIranianAccounts(chartOfAccounts, defaultChartOfAccounts);
    if (addedCount > 0) {
      setChartOfAccounts(merged);
    }
    return { addedCount };
  };

  const addContact = (contactData: Omit<Contact, 'id' | 'code' | 'createdAt'> & { code?: string }) => {
    const nextCode = contactData.code || `${1000 + contacts.length + 1}`;
    const newContact: Contact = {
      ...contactData,
      id: `cnt-${Date.now()}`,
      code: nextCode,
      createdAt: getCurrentShamsiDate(),
    };
    setContacts((prev) => [...prev, newContact]);
    return newContact;
  };

  const updateContact = (id: string, contactData: Partial<Contact>) => {
    setContacts((prev) => prev.map((c) => (c.id === id ? { ...c, ...contactData } : c)));
  };

  const deleteContact = (id: string) => {
    setContacts((prev) => prev.filter((c) => c.id !== id));
    return true;
  };

  const addBankAccount = (bankData: Omit<BankAccount, 'id' | 'code'> & { code?: string }) => {
    const nextCode = bankData.code || `B-${bankAccounts.length + 1 < 10 ? '0' : ''}${bankAccounts.length + 1}`;
    const newBank: BankAccount = {
      ...bankData,
      id: `bank-${Date.now()}`,
      code: nextCode,
    };
    setBankAccounts((prev) => [...prev, newBank]);
    return newBank;
  };

  const updateBankAccount = (id: string, bankData: Partial<BankAccount>) => {
    setBankAccounts((prev) => prev.map((b) => (b.id === id ? { ...b, ...bankData } : b)));
  };

  const deleteBankAccount = (id: string) => {
    setBankAccounts((prev) => prev.filter((b) => b.id !== id));
    return true;
  };

  const addProductCategory = (catData: Omit<ProductCategory, 'id' | 'code'> & { code?: string }) => {
    const nextCode = catData.code || `CAT-${productCategories.length + 1 < 10 ? '0' : ''}${productCategories.length + 1}`;
    const newCat: ProductCategory = {
      ...catData,
      id: `cat-${Date.now()}`,
      code: nextCode,
    };
    setProductCategories((prev) => [...prev, newCat]);
    return newCat;
  };

  const updateProductCategory = (id: string, catData: Partial<ProductCategory>) => {
    setProductCategories((prev) => prev.map((c) => (c.id === id ? { ...c, ...catData } : c)));
  };

  const deleteProductCategory = (id: string) => {
    setProductCategories((prev) => prev.filter((c) => c.id !== id));
    return true;
  };

  const addProduct = (prdData: Omit<Product, 'id' | 'code'> & { code?: string }) => {
    const nextCode = prdData.code || `PRD-${100 + products.length + 1}`;
    const initialQty = prdData.initialStock ?? prdData.stockQuantity ?? 0;
    const stockQty = prdData.stockQuantity ?? prdData.initialStock ?? 0;
    const cat = productCategories.find((c) => c.id === prdData.categoryId);
    const newProduct: Product = {
      ...prdData,
      id: `prd-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      code: nextCode,
      categoryTitle: prdData.categoryTitle || cat?.title || 'کالای عمومی',
      initialStock: initialQty,
      stockQuantity: stockQty,
      stockAdjustments: prdData.stockAdjustments || [],
    };
    setProducts((prev) => [...prev, newProduct]);
    return newProduct;
  };

  const updateProduct = (id: string, prdData: Partial<Product>) => {
    setProducts((prev) =>
      prev.map((p) => {
        if (p.id !== id) return p;
        const cat = prdData.categoryId
          ? productCategories.find((c) => c.id === prdData.categoryId)
          : undefined;

        // Calculate net movements from ALL matching invoice rows, stocktaking, open receipts, and un-invoiced dispatches
        let netMovement = 0;
        invoices.forEach((inv) => {
          inv.items.forEach((item) => {
            if (item.productId !== p.id) return;
            if (inv.type === 'purchase' || inv.type === 'sales_return') netMovement += item.quantity;
            else if (inv.type === 'sales' || inv.type === 'purchase_return') netMovement -= item.quantity;
          });
        });
        warehouseReceipts.forEach((rcp) => {
          if (rcp.status !== 'open' || rcp.entryType === 'opening') return;
          (rcp.items || []).forEach((item) => {
            if (item.productId === p.id) netMovement += Number(item.weightKg) || 0;
          });
        });
        dispatchOrders.forEach((ord) => {
          if (ord.status !== 'warehouse_finalized' || ord.finalInvoiceId) return;
          (ord.lines || []).forEach((line) => {
            if (line.productId === p.id) {
              netMovement -= Number(line.actualWeightKg || line.requestedWeightKg) || 0;
            }
          });
        });
        (prdData.stockAdjustments || p.stockAdjustments || []).forEach((adj) => {
          netMovement += adj.diffQty;
        });

        let nextInitialStock = p.initialStock ?? 0;
        let nextStockQuantity = p.stockQuantity;

        if (prdData.initialStock !== undefined) {
          nextInitialStock = Math.max(0, Number(prdData.initialStock) || 0);
          nextStockQuantity =
            prdData.stockQuantity !== undefined
              ? Math.max(0, Number(prdData.stockQuantity) || 0)
              : Math.max(0, Number((nextInitialStock + netMovement).toFixed(3)));
        } else if (prdData.stockQuantity !== undefined) {
          nextStockQuantity = Math.max(0, Number(prdData.stockQuantity) || 0);
          nextInitialStock = Math.max(0, Number((nextStockQuantity - netMovement).toFixed(3)));
        }

        return {
          ...p,
          ...prdData,
          initialStock: nextInitialStock,
          stockQuantity: nextStockQuantity,
          categoryTitle: prdData.categoryTitle || cat?.title || p.categoryTitle,
        };
      })
    );
  };

  // Auto-heal products with buyPrice=0 if purchase invoices exist, and auto-sync System Opening Balance Voucher
  useEffect(() => {
    if (!isInitialLoadedRef.current || isApplyingRemoteUpdateRef.current) return;

    // 1. Heal product buyPrice if 0 but purchased in an invoice (never invent bogus initialStock over explicit 0)
    let needsProductHeal = false;
    const healedProducts = products.map((p) => {
      let latestPurPrice = 0;
      invoices.forEach((inv) => {
        if (inv.type !== 'purchase') return;
        inv.items.forEach((it) => {
          if (it.productId !== p.id) return;
          if (it.unitPrice > 0) {
            latestPurPrice = it.unitPrice;
          }
        });
      });

      const shouldHealBuyPrice = (!p.buyPrice || p.buyPrice <= 0) && latestPurPrice > 0;
      const shouldNormalizeInitStock = p.initialStock === undefined || p.initialStock === null;

      if (shouldHealBuyPrice || shouldNormalizeInitStock) {
        needsProductHeal = true;
        return {
          ...p,
          buyPrice: shouldHealBuyPrice ? latestPurPrice : p.buyPrice,
          initialStock: shouldNormalizeInitStock ? 0 : p.initialStock,
        };
      }
      return p;
    });

    if (needsProductHeal) {
      setProducts(healedProducts);
      return;
    }

    // 2. Sync Opening Balance Voucher (سند افتتاحیه اول دوره) for all non-zero initial balances in Banks, Products, and Contacts
    if (settings.autoGenerateVouchers === false) return;
    // Do NOT override or duplicate an official year-end carry-over OPENING-<year> voucher
    if (vouchers.some((v) => v.type === 'opening' && v.referenceNumber?.startsWith('OPENING-'))) return;

    const openingItems: VoucherItem[] = [];

    bankAccounts.forEach((b) => {
      const initBal = Number(b.initialBalance) || 0;
      if (initBal > 0) {
        const accCode = b.type === 'cash' ? '10101' : b.type === 'pos' ? '10104' : '10102';
        const accTitle =
          b.type === 'cash'
            ? 'صندوق‌ها'
            : b.type === 'pos'
            ? 'دستگاه‌های کارتخوان (POS)'
            : 'حساب‌های بانکی ریالی';
        openingItems.push({
          id: `vi-open-bank-${b.id}`,
          accountCode: accCode,
          accountTitle: accTitle,
          tafsiliId: b.id,
          tafsiliTitle: b.title,
          description: `موجودی اول دوره ${b.title}`,
          debit: initBal,
          credit: 0,
        });
      }
    });

    products.forEach((p) => {
      const initStock = Math.max(0, Number(p.initialStock) || 0);
      const unitCost = Number(p.buyPrice) || 0;
      const totalVal = Math.round(initStock * unitCost);
      if (totalVal > 0) {
        openingItems.push({
          id: `vi-open-prd-${p.id}`,
          accountCode: '10401',
          accountTitle: 'موجودی کالای انبار مرکزی',
          tafsiliId: p.id,
          tafsiliTitle: p.title,
          description: `موجودی اول دوره انبار: ${p.title} (${initStock} ${p.unit})`,
          debit: totalVal,
          credit: 0,
        });
      }
    });

    contacts.forEach((c) => {
      const initBal = Number(c.initialBalance) || 0;
      if (initBal > 0) {
        const isCredit = c.initialBalanceType === 'credit';
        openingItems.push({
          id: `vi-open-cnt-${c.id}`,
          accountCode: isCredit ? '30101' : '10301',
          accountTitle: isCredit
            ? 'حساب‌های پرداختنی تجاری (تامین‌کنندگان)'
            : 'حساب‌های دریافتنی تجاری (مشتریان)',
          tafsiliId: c.id,
          contactId: c.id,
          tafsiliTitle: c.name,
          description: `مانده ${isCredit ? 'بستانکار' : 'بدهکار'} اول دوره طرف‌حساب (${c.name})`,
          debit: isCredit ? 0 : initBal,
          credit: isCredit ? initBal : 0,
        });
      }
    });

    const totalOpenDeb = openingItems.reduce((s, i) => s + i.debit, 0);
    const totalOpenCrd = openingItems.reduce((s, i) => s + i.credit, 0);
    const diff = totalOpenDeb - totalOpenCrd;

    if (openingItems.length > 0 && Math.abs(diff) > 0) {
      openingItems.push({
        id: 'vi-open-capital',
        accountCode: '40101',
        accountTitle: 'سرمایه اولیه',
        tafsiliTitle: 'حساب سرمایه و تراز افتتاحیه',
        description: 'تراز سند افتتاحیه و سرمایه اولیه اول دوره',
        debit: diff < 0 ? Math.abs(diff) : 0,
        credit: diff > 0 ? diff : 0,
      });
    }

    const existingOpening = vouchers.find(
      (v) =>
        v.id === 'vch-101' ||
        v.id === 'vch-opening-auto' ||
        (v.type === 'opening' && !v.referenceNumber?.startsWith('OPENING-'))
    );

    const serializeItems = (arr: VoucherItem[]) =>
      arr.map((i) => `${i.accountCode}:${i.tafsiliId || i.tafsiliTitle}:${i.debit}:${i.credit}`).join('|');

    if (openingItems.length === 0) {
      if (existingOpening && existingOpening.isAutoGenerated) {
        setVouchers((prev) => prev.filter((v) => v.id !== existingOpening.id));
      }
      return;
    }

    const currentSig = existingOpening ? serializeItems(existingOpening.items) : '';
    const nextSig = serializeItems(openingItems);

    if (currentSig !== nextSig) {
      const activeYear = settings.financialYear || '1403';
      const openingTotalDebit = openingItems.reduce((s, it) => s + (Number(it.debit) || 0), 0);
      const openingTotalCredit = openingItems.reduce((s, it) => s + (Number(it.credit) || 0), 0);
      const updatedOpeningVoucher: JournalVoucher = {
        id: existingOpening?.id || 'vch-opening-auto',
        voucherNumber: existingOpening?.voucherNumber || 101,
        date: existingOpening?.date || `${activeYear}/01/01`,
        gregorianDate: existingOpening?.gregorianDate || new Date().toISOString().split('T')[0],
        referenceNumber: existingOpening?.referenceNumber || 'OPEN-INIT',
        description: `سند افتتاحیه اتوماتیک اول دوره (بانک‌ها، صندوق، موجودی اول دوره انبار و اشخاص)`,
        type: 'opening',
        status: 'permanent',
        isAutoGenerated: true,
        sourceType: 'manual',
        createdAt: existingOpening?.createdAt || getCurrentShamsiDate(),
        items: openingItems,
        totalDebit: openingTotalDebit,
        totalCredit: openingTotalCredit,
      };

      setVouchers((prev) => {
        const exists = prev.some((v) => v.id === updatedOpeningVoucher.id);
        if (exists) {
          return prev.map((v) => (v.id === updatedOpeningVoucher.id ? updatedOpeningVoucher : v));
        }
        return [...prev, updatedOpeningVoucher];
      });
    }
  }, [bankAccounts, products, contacts, invoices, settings.autoGenerateVouchers]);

  const deleteProduct = (id: string) => {
    setProducts((prev) => prev.filter((p) => p.id !== id));
    return true;
  };

  const performStocktaking = (
    adjustments: {
      productId: string;
      countedQty: number;
      reason?: string;
      warehouseId?: string;
      warehousePath?: string;
      qrCodes?: string[];
    }[],
    date?: string,
    notes?: string
  ): JournalVoucher | null => {
    const opDate = date || getCurrentShamsiDate();
    const nextVoucherNo = getNextSequenceNumber(vouchers, {
      getNumber: (v) => v.voucherNumber,
      getDate: (v) => v.date,
      activeFiscalYear: settings.financialYear,
      continueAcrossYears: false,
    });
    const voucherId = `vch-stk-${Date.now()}`;

    let netValueDiff = 0; // positive = surplus (اضافه انبار), negative = deficit (کسری انبار)
    const changedItemsSummary: string[] = [];

    const validAdjustments = adjustments.filter((adj) => {
      const p = products.find((prd) => prd.id === adj.productId);
      return p && adj.countedQty !== p.stockQuantity && adj.countedQty >= 0;
    });

    if (validAdjustments.length === 0) return null;

    const voucherLines: VoucherItem[] = [];
    let totalSurplus = 0;
    let totalDeficit = 0;
    const validAdjDetails = validAdjustments
      .map((adj) => {
        const p = products.find((prd) => prd.id === adj.productId);
        if (!p) return null;
        const diffQty = Number((adj.countedQty - p.stockQuantity).toFixed(3));
        const unitCost = p.buyPrice || 0;
        const valueDiff = Math.round(diffQty * unitCost);
        if (valueDiff > 0) totalSurplus += valueDiff;
        else if (valueDiff < 0) totalDeficit += Math.abs(valueDiff);
        changedItemsSummary.push(
          `${p.title} (${diffQty > 0 ? '+' + diffQty + ' اضافه' : diffQty + ' کسری'})`
        );
        return { adj, p, diffQty, unitCost, valueDiff };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    const willCreateVoucher = Boolean(settings.autoGenerateVouchers && (totalSurplus > 0 || totalDeficit > 0));

    setProducts((prevProducts) =>
      prevProducts.map((p) => {
        const detail = validAdjDetails.find((d) => d.p.id === p.id);
        if (!detail) return p;

        const newAdjRecord = {
          id: `stk-adj-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
          date: opDate,
          systemQty: p.stockQuantity,
          countedQty: detail.adj.countedQty,
          diffQty: detail.diffQty,
          unitCost: detail.unitCost,
          reason: detail.adj.reason || notes || 'تعدیل موجودی در انبارگردانی دوره',
          voucherId: willCreateVoucher && Math.abs(detail.valueDiff) > 0 ? voucherId : undefined,
          voucherNumber: willCreateVoucher && Math.abs(detail.valueDiff) > 0 ? nextVoucherNo : undefined,
          warehouseId: detail.adj.warehouseId,
          warehousePath: detail.adj.warehousePath,
          qrCodes: detail.adj.qrCodes,
        };

        return {
          ...p,
          stockQuantity: detail.adj.countedQty,
          stockAdjustments: [...(p.stockAdjustments || []), newAdjRecord],
        };
      })
    );

    if (willCreateVoucher) {
      validAdjDetails.forEach((d, idx) => {
        if (d.valueDiff === 0) return;
        const absVal = Math.abs(d.valueDiff);
        if (d.valueDiff > 0) {
          voucherLines.push(
            {
              id: `vi-stk-deb-${Date.now()}-${idx}`,
              accountCode: '10401',
              accountTitle: 'موجودی کالای انبار مرکزی',
              tafsiliId: d.p.id,
              tafsiliTitle: d.p.title || d.p.name || 'کالا',
              description: `اضافه انبارگردانی ${d.p.title} (${d.diffQty > 0 ? '+' : ''}${d.diffQty})`,
              debit: absVal,
              credit: 0,
            },
            {
              id: `vi-stk-crd-${Date.now()}-${idx}`,
              accountCode: '60401',
              accountTitle: 'تعدیل کسری و اضافات انبارگردانی',
              tafsiliTitle: 'کسری و اضافات انبارگردانی',
              description: `ثبت مازاد انبارگردانی ${d.p.title}`,
              debit: 0,
              credit: absVal,
            }
          );
        } else {
          voucherLines.push(
            {
              id: `vi-stk-deb-${Date.now()}-${idx}`,
              accountCode: '60401',
              accountTitle: 'تعدیل کسری و اضافات انبارگردانی',
              tafsiliTitle: 'کسری و اضافات انبارگردانی',
              description: `ثبت کسری انبارگردانی ${d.p.title} (${d.diffQty})`,
              debit: absVal,
              credit: 0,
            },
            {
              id: `vi-stk-crd-${Date.now()}-${idx}`,
              accountCode: '10401',
              accountTitle: 'موجودی کالای انبار مرکزی',
              tafsiliId: d.p.id,
              tafsiliTitle: d.p.title || d.p.name || 'کالا',
              description: `کاهش موجودی انبار مرکزی بابت کسری ${d.p.title}`,
              debit: 0,
              credit: absVal,
            }
          );
        }
      });

      const totalDebit = voucherLines.reduce((s, it) => s + (Number(it.debit) || 0), 0);
      const totalCredit = voucherLines.reduce((s, it) => s + (Number(it.credit) || 0), 0);

      const stockVoucher: JournalVoucher = {
        id: voucherId,
        voucherNumber: nextVoucherNo,
        date: opDate,
        gregorianDate: new Date().toISOString().split('T')[0],
        referenceNumber: `STK-${nextVoucherNo}`,
        description: `سند تعدیل موجودی انبارگردانی: ${changedItemsSummary.join('، ')}${notes ? ' - ' + notes : ''}`,
        type: 'stocktaking',
        status: 'permanent',
        isAutoGenerated: true,
        sourceType: 'stocktaking',
        createdAt: getCurrentShamsiDate(),
        items: voucherLines,
        totalDebit,
        totalCredit,
      };

      setVouchers((prev) => [stockVoucher, ...prev]);
      return stockVoucher;
    }

    return null;
  };

  const addVoucher = (vchData: Omit<JournalVoucher, 'id' | 'voucherNumber' | 'createdAt'> & { voucherNumber?: number }) => {
    const newVoucherNumber =
      vchData.voucherNumber ||
      getNextSequenceNumber(vouchers, {
        getNumber: (v) => v.voucherNumber,
        getDate: (v) => v.date,
        activeFiscalYear: settings.financialYear,
        continueAcrossYears: false,
      });
    const totalDebit = (vchData.items || []).reduce((s, it) => s + (Number(it.debit) || 0), 0);
    const totalCredit = (vchData.items || []).reduce((s, it) => s + (Number(it.credit) || 0), 0);
    const newVoucher: JournalVoucher = {
      gregorianDate: new Date().toISOString().split('T')[0],
      status: 'permanent',
      isAutoGenerated: false,
      ...vchData,
      totalDebit: vchData.totalDebit ?? totalDebit,
      totalCredit: vchData.totalCredit ?? totalCredit,
      id: `vch-${Date.now()}`,
      voucherNumber: newVoucherNumber,
      createdAt: getCurrentShamsiDate(),
    };
    setVouchers((prev) => [newVoucher, ...prev]);
    void recordUserAuditEvent({
      actionType: 'create',
      module: 'accounting',
      entityLabel: `سند حسابداری #${newVoucher.voucherNumber}`,
      details: newVoucher.description || 'ثبت سند جدید',
    });
    return newVoucher;
  };

  const updateVoucher = (id: string, vchData: Partial<JournalVoucher>) => {
    if (!checkInMemoryPermission('canEdit')) return;
    setVouchers((prev) =>
      prev.map((v) => {
        if (v.id !== id) return v;
        const merged = { ...v, ...vchData };
        if (vchData.items) {
          merged.totalDebit = vchData.items.reduce((s, it) => s + (Number(it.debit) || 0), 0);
          merged.totalCredit = vchData.items.reduce((s, it) => s + (Number(it.credit) || 0), 0);
        }
        return merged;
      })
    );
    void recordUserAuditEvent({
      actionType: 'update',
      module: 'accounting',
      entityLabel: `ویرایش سند ${id}`,
      details: vchData.description || 'بروزرسانی سند حسابداری',
    });
  };

  const deleteVoucher = (id: string) => {
    if (!checkInMemoryPermission('canDelete')) return false;
    const found = vouchers.find((v) => v.id === id);
    setVouchers((prev) => prev.filter((v) => v.id !== id));
    void recordUserAuditEvent({
      actionType: 'delete',
      module: 'accounting',
      entityLabel: `حذف سند #${found?.voucherNumber || id}`,
      details: found?.description || 'حذف سند حسابداری',
    });
    return true;
  };

  // Automatic voucher builder for Invoice
  const generateVoucherForInvoice = (inv: Invoice): JournalVoucher | null => {
    const items: VoucherItem[] = [];
    const invoiceTypeTitle =
      inv.type === 'sales'
        ? 'فروش'
        : inv.type === 'purchase'
        ? 'خرید'
        : inv.type === 'sales_return'
        ? 'برگشت از فروش'
        : 'برگشت از خرید';

    const nextVoucherNo = getNextSequenceNumber(vouchers, {
      getNumber: (v) => v.voucherNumber,
      getDate: (v) => v.date,
      activeFiscalYear: settings.financialYear,
      continueAcrossYears: false,
    });

    if (inv.type === 'sales') {
      // 1. Debit Cash / Bank / Cheque / Credit Customer
      inv.settlement.cashPayments.forEach((c) => {
        if (c.amount > 0) {
          items.push({
            id: `vi-${Date.now()}-${Math.random()}`,
            accountCode: '10101',
            accountTitle: 'صندوق‌ها',
            tafsiliId: c.cashId,
            tafsiliTitle: c.cashTitle,
            description: `دریافت نقدی فاکتور فروش شماره ${inv.invoiceNumber}`,
            debit: c.amount,
            credit: 0,
          });
        }
      });

      inv.settlement.bankPayments.forEach((b) => {
        if (b.amount > 0) {
          const bank = bankAccounts.find((bk) => bk.id === b.bankId);
          const isPos = bank?.type === 'pos';
          items.push({
            id: `vi-${Date.now()}-${Math.random()}`,
            accountCode: isPos ? '10104' : '10102',
            accountTitle: isPos ? 'دستگاه‌های کارتخوان (POS)' : 'حساب‌های بانکی ریالی',
            tafsiliId: b.bankId,
            tafsiliTitle: b.bankTitle,
            description: `دریافت بانکی فاکتور فروش ${inv.invoiceNumber}${b.trackingCode ? ' (کد پیگیری: ' + b.trackingCode + ')' : ''}`,
            debit: b.amount,
            credit: 0,
          });
        }
      });

      inv.settlement.chequePayments.forEach((ch) => {
        if (ch.amount > 0) {
          items.push({
            id: `vi-${Date.now()}-${Math.random()}`,
            accountCode: '10201',
            accountTitle: 'چک‌های دریافتی نزد صندوق',
            tafsiliTitle: `چک ${ch.bankName} به شماره ${ch.chequeNumber}`,
            description: `دریافت چک سررسید ${ch.dueDate} بابت فاکتور فروش ${inv.invoiceNumber}`,
            debit: ch.amount,
            credit: 0,
          });
        }
      });

      if (inv.settlement.creditAmount > 0) {
        items.push({
          id: `vi-${Date.now()}-${Math.random()}`,
          accountCode: '10301',
          accountTitle: 'مشتریان تجاری داخلی',
          tafsiliId: inv.contactId,
          contactId: inv.contactId,
          tafsiliTitle: inv.contactName,
          description: `مانده نسیه فاکتور فروش شماره ${inv.invoiceNumber}`,
          debit: inv.settlement.creditAmount,
          credit: 0,
        });
      }

      const totalDiscounts =
        inv.totalItemsDiscount + inv.totalInvoiceDiscount + inv.settlement.discountAmount;
      if (totalDiscounts > 0) {
        items.push({
          id: `vi-${Date.now()}-${Math.random()}`,
          accountCode: '50202',
          accountTitle: 'تخفیفات نقدی اعطایی فروش',
          tafsiliTitle: inv.contactName,
          description: `تخفیفات اعطایی فاکتور فروش ${inv.invoiceNumber}`,
          debit: totalDiscounts,
          credit: 0,
        });
      }

      // 2. Credit Sales Revenue
      items.push({
        id: `vi-${Date.now()}-${Math.random()}`,
        accountCode: '50101',
        accountTitle: 'فروش کالای بازرگانی',
        tafsiliTitle: 'فروش تجاری',
        description: `مبلغ ناخالص فروش فاکتور ${inv.invoiceNumber}`,
        debit: 0,
        credit: inv.subTotal,
      });

      // 3. Credit VAT Payable (if any)
      if (inv.totalTax > 0) {
        items.push({
          id: `vi-${Date.now()}-${Math.random()}`,
          accountCode: '30301',
          accountTitle: 'مالیات و عوارض بر ارزش افزوده پرداختنی',
          tafsiliTitle: 'مالیات ارزش افزوده',
          description: `مالیات بر ارزش افزوده فاکتور فروش ${inv.invoiceNumber}`,
          debit: 0,
          credit: inv.totalTax,
        });
      }

      // 4. Perpetual Inventory COGS Entry (بهای تمام شده کالای فروش رفته / خروج از موجودی انبار ۱۰۴۰۱)
      const totalCogs = inv.items.reduce((sum, item) => {
        const prd = products.find((p) => p.id === item.productId);
        let unitCost = Number(prd?.buyPrice) || 0;
        if (unitCost <= 0) {
          const purInv = invoices.find(
            (x) => x.type === 'purchase' && x.items.some((xi) => xi.productId === item.productId && xi.unitPrice > 0)
          );
          const purItem = purInv?.items.find((xi) => xi.productId === item.productId && xi.unitPrice > 0);
          unitCost = purItem?.unitPrice || 0;
        }
        return sum + Math.round((Number(item.quantity) || 0) * unitCost);
      }, 0);

      if (totalCogs > 0) {
        items.push({
          id: `vi-${Date.now()}-${Math.random()}`,
          accountCode: '60101',
          accountTitle: 'بهای تمام شده کالای فروش رفته',
          tafsiliTitle: `فاکتور فروش ${inv.invoiceNumber}`,
          description: `شناسایی بهای تمام شده کالای فروش رفته (سیستم دائمی) فاکتور ${inv.invoiceNumber}`,
          debit: totalCogs,
          credit: 0,
        });
        items.push({
          id: `vi-${Date.now()}-${Math.random()}`,
          accountCode: '10401',
          accountTitle: 'موجودی کالای انبار مرکزی',
          tafsiliTitle: `خروج انبار فاکتور ${inv.invoiceNumber}`,
          description: `کاهش موجودی کالای انبار بابت فروش فاکتور ${inv.invoiceNumber}`,
          debit: 0,
          credit: totalCogs,
        });
      }
    } else if (inv.type === 'purchase') {
      // Perpetual Inventory: Debit Inventory (10401) & Input VAT Receivable (10502)
      items.push({
        id: `vi-${Date.now()}-${Math.random()}`,
        accountCode: '10401',
        accountTitle: 'موجودی کالای انبار مرکزی',
        tafsiliTitle: 'ورود خرید انبار',
        description: `ورود کالا به انبار بابت فاکتور خرید شماره ${inv.invoiceNumber}`,
        debit: inv.subTotal,
        credit: 0,
      });

      if (inv.totalTax > 0) {
        items.push({
          id: `vi-${Date.now()}-${Math.random()}`,
          accountCode: '10502',
          accountTitle: 'مالیات بر ارزش افزوده خرید (قابل کسر)',
          tafsiliTitle: 'اعتبار ارزش افزوده خرید',
          description: `مالیات ارزش افزوده قابل کسر فاکتور خرید ${inv.invoiceNumber}`,
          debit: inv.totalTax,
          credit: 0,
        });
      }

      // Credit Cash / Bank / Cheque / Payable
      inv.settlement.cashPayments.forEach((c) => {
        if (c.amount > 0) {
          items.push({
            id: `vi-${Date.now()}-${Math.random()}`,
            accountCode: '10101',
            accountTitle: 'صندوق‌ها',
            tafsiliId: c.cashId,
            tafsiliTitle: c.cashTitle,
            description: `پرداخت نقدی فاکتور خرید ${inv.invoiceNumber}`,
            debit: 0,
            credit: c.amount,
          });
        }
      });

      inv.settlement.bankPayments.forEach((b) => {
        if (b.amount > 0) {
          const bank = bankAccounts.find((bk) => bk.id === b.bankId);
          const isPos = bank?.type === 'pos';
          items.push({
            id: `vi-${Date.now()}-${Math.random()}`,
            accountCode: isPos ? '10104' : '10102',
            accountTitle: isPos ? 'دستگاه‌های کارتخوان (POS)' : 'حساب‌های بانکی ریالی',
            tafsiliId: b.bankId,
            tafsiliTitle: b.bankTitle,
            description: `پرداخت بانکی فاکتور خرید ${inv.invoiceNumber}${b.trackingCode ? ' (کد پیگیری: ' + b.trackingCode + ')' : ''}`,
            debit: 0,
            credit: b.amount,
          });
        }
      });

      inv.settlement.chequePayments.forEach((ch) => {
        if (ch.amount > 0) {
          items.push({
            id: `vi-${Date.now()}-${Math.random()}`,
            accountCode: '30201',
            accountTitle: 'چک‌های پرداختنی عهده بانک‌ها',
            tafsiliTitle: `چک عهده ${ch.bankName} به شماره ${ch.chequeNumber}`,
            description: `صدور چک سررسید ${ch.dueDate} بابت فاکتور خرید ${inv.invoiceNumber}`,
            debit: 0,
            credit: ch.amount,
          });
        }
      });

      if (inv.settlement.creditAmount > 0) {
        items.push({
          id: `vi-${Date.now()}-${Math.random()}`,
          accountCode: '30101',
          accountTitle: 'تامین‌کنندگان کالا و خدمات',
          tafsiliId: inv.contactId,
          contactId: inv.contactId,
          tafsiliTitle: inv.contactName,
          description: `مانده نسیه فاکتور خرید ${inv.invoiceNumber}`,
          debit: 0,
          credit: inv.settlement.creditAmount,
        });
      }

      const totalDiscounts =
        inv.totalItemsDiscount + inv.totalInvoiceDiscount + inv.settlement.discountAmount;
      if (totalDiscounts > 0) {
        items.push({
          id: `vi-${Date.now()}-${Math.random()}`,
          accountCode: '60302',
          accountTitle: 'تخفیفات نقدی کسب شده خرید',
          tafsiliTitle: inv.contactName,
          description: `تخفیف دریافتی فاکتور خرید ${inv.invoiceNumber}`,
          debit: 0,
          credit: totalDiscounts,
        });
      }
    } else if (inv.type === 'sales_return') {
      items.push({
        id: `vi-${Date.now()}-${Math.random()}`,
        accountCode: '50201',
        accountTitle: 'برگشت از فروش کالا',
        tafsiliTitle: inv.contactName,
        description: `برگشت از فروش فاکتور شماره ${inv.invoiceNumber}`,
        debit: inv.subTotal,
        credit: 0,
      });
      if (inv.totalTax > 0) {
        items.push({
          id: `vi-${Date.now()}-${Math.random()}`,
          accountCode: '30301',
          accountTitle: 'مالیات و عوارض بر ارزش افزوده پرداختنی',
          tafsiliTitle: 'اصلاح ارزش افزوده برگشتی',
          description: `اصلاح ارزش افزوده فاکتور برگشت از فروش ${inv.invoiceNumber}`,
          debit: inv.totalTax,
          credit: 0,
        });
      }
      const totalDiscounts =
        inv.totalItemsDiscount + inv.totalInvoiceDiscount + (inv.settlement?.discountAmount || 0);
      if (totalDiscounts > 0) {
        items.push({
          id: `vi-${Date.now()}-${Math.random()}`,
          accountCode: '50202',
          accountTitle: 'تخفیفات نقدی اعطایی فروش',
          tafsiliTitle: inv.contactName,
          description: `اصلاح تخفیفات فاکتور برگشت از فروش ${inv.invoiceNumber}`,
          debit: 0,
          credit: totalDiscounts,
        });
      }
      inv.settlement.cashPayments.forEach((c) => {
        if (c.amount > 0) {
          items.push({
            id: `vi-${Date.now()}-${Math.random()}`,
            accountCode: '10101',
            accountTitle: 'صندوق‌ها',
            tafsiliId: c.cashId,
            tafsiliTitle: c.cashTitle,
            description: `استرداد نقدی بابت برگشت از فروش ${inv.invoiceNumber}`,
            debit: 0,
            credit: c.amount,
          });
        }
      });
      inv.settlement.bankPayments.forEach((b) => {
        if (b.amount > 0) {
          const bank = bankAccounts.find((bk) => bk.id === b.bankId);
          const isPos = bank?.type === 'pos';
          items.push({
            id: `vi-${Date.now()}-${Math.random()}`,
            accountCode: isPos ? '10104' : '10102',
            accountTitle: isPos ? 'دستگاه‌های کارتخوان (POS)' : 'حساب‌های بانکی ریالی',
            tafsiliId: b.bankId,
            tafsiliTitle: b.bankTitle,
            description: `استرداد بانکی بابت برگشت از فروش ${inv.invoiceNumber}`,
            debit: 0,
            credit: b.amount,
          });
        }
      });
      (inv.settlement.chequePayments || []).forEach((ch) => {
        if (ch.amount > 0) {
          items.push({
            id: `vi-${Date.now()}-${Math.random()}`,
            accountCode: '30201',
            accountTitle: 'چک‌های پرداختنی عهده بانک‌ها',
            tafsiliTitle: `چک عهده ${ch.bankName} به شماره ${ch.chequeNumber}`,
            description: `صدور چک استردادی سررسید ${ch.dueDate} بابت برگشت از فروش ${inv.invoiceNumber}`,
            debit: 0,
            credit: ch.amount,
          });
        }
      });
      const paidOnReturn =
        inv.settlement.cashPayments.reduce((s, c) => s + (c.amount || 0), 0) +
        inv.settlement.bankPayments.reduce((s, b) => s + (b.amount || 0), 0) +
        (inv.settlement.chequePayments || []).reduce((s, ch) => s + (ch.amount || 0), 0) +
        (inv.settlement?.discountAmount || 0);
      const remainingCreditCustomer = Math.max(0, inv.grandTotal - paidOnReturn);
      if (remainingCreditCustomer > 0) {
        items.push({
          id: `vi-${Date.now()}-${Math.random()}`,
          accountCode: '10301',
          accountTitle: 'مشتریان تجاری داخلی',
          tafsiliId: inv.contactId,
          contactId: inv.contactId,
          tafsiliTitle: inv.contactName,
          description: `بستانکار شدن مشتری بابت برگشت از فروش ${inv.invoiceNumber}`,
          debit: 0,
          credit: remainingCreditCustomer,
        });
      }

      // Perpetual Inventory COGS Reversal on Sales Return (with latest purchase price fallback)
      const totalReturnCogs = inv.items.reduce((sum, item) => {
        const prd = products.find((p) => p.id === item.productId);
        let unitCost = Number(prd?.buyPrice) || 0;
        if (unitCost <= 0) {
          const purInv = invoices.find(
            (x) => x.type === 'purchase' && x.items.some((xi) => xi.productId === item.productId && xi.unitPrice > 0)
          );
          const purItem = purInv?.items.find((xi) => xi.productId === item.productId && xi.unitPrice > 0);
          unitCost = purItem?.unitPrice || 0;
        }
        return sum + Math.round((Number(item.quantity) || 0) * unitCost);
      }, 0);
      if (totalReturnCogs > 0) {
        items.push({
          id: `vi-${Date.now()}-${Math.random()}`,
          accountCode: '10401',
          accountTitle: 'موجودی کالای انبار مرکزی',
          tafsiliTitle: `بازگشت کالا فاکتور ${inv.invoiceNumber}`,
          description: `بازگشت کالا به انبار بابت برگشت از فروش ${inv.invoiceNumber}`,
          debit: totalReturnCogs,
          credit: 0,
        });
        items.push({
          id: `vi-${Date.now()}-${Math.random()}`,
          accountCode: '60101',
          accountTitle: 'بهای تمام شده کالای فروش رفته',
          tafsiliTitle: `اصلاح بهای تمام شده ${inv.invoiceNumber}`,
          description: `کاهش بهای تمام شده بابت برگشت از فروش ${inv.invoiceNumber}`,
          debit: 0,
          credit: totalReturnCogs,
        });
      }
    } else if (inv.type === 'purchase_return') {
      inv.settlement.cashPayments.forEach((c) => {
        if (c.amount > 0) {
          items.push({
            id: `vi-${Date.now()}-${Math.random()}`,
            accountCode: '10101',
            accountTitle: 'صندوق‌ها',
            tafsiliId: c.cashId,
            tafsiliTitle: c.cashTitle,
            description: `دریافت نقدی بابت برگشت از خرید ${inv.invoiceNumber}`,
            debit: c.amount,
            credit: 0,
          });
        }
      });
      inv.settlement.bankPayments.forEach((b) => {
        if (b.amount > 0) {
          const bank = bankAccounts.find((bk) => bk.id === b.bankId);
          const isPos = bank?.type === 'pos';
          items.push({
            id: `vi-${Date.now()}-${Math.random()}`,
            accountCode: isPos ? '10104' : '10102',
            accountTitle: isPos ? 'دستگاه‌های کارتخوان (POS)' : 'حساب‌های بانکی ریالی',
            tafsiliId: b.bankId,
            tafsiliTitle: b.bankTitle,
            description: `دریافت بانکی بابت برگشت از خرید ${inv.invoiceNumber}`,
            debit: b.amount,
            credit: 0,
          });
        }
      });
      (inv.settlement.chequePayments || []).forEach((ch) => {
        if (ch.amount > 0) {
          items.push({
            id: `vi-${Date.now()}-${Math.random()}`,
            accountCode: '10201',
            accountTitle: 'چک‌های دریافتی نزد صندوق',
            tafsiliTitle: `چک ${ch.bankName} به شماره ${ch.chequeNumber}`,
            description: `دریافت چک سررسید ${ch.dueDate} بابت برگشت از خرید ${inv.invoiceNumber}`,
            debit: ch.amount,
            credit: 0,
          });
        }
      });
      const receivedOnReturn =
        inv.settlement.cashPayments.reduce((s, c) => s + (c.amount || 0), 0) +
        inv.settlement.bankPayments.reduce((s, b) => s + (b.amount || 0), 0) +
        (inv.settlement.chequePayments || []).reduce((s, ch) => s + (ch.amount || 0), 0) +
        (inv.settlement?.discountAmount || 0);
      const remainingDebitSupplier = Math.max(0, inv.grandTotal - receivedOnReturn);
      if (remainingDebitSupplier > 0) {
        items.push({
          id: `vi-${Date.now()}-${Math.random()}`,
          accountCode: '30101',
          accountTitle: 'تامین‌کنندگان کالا و خدمات',
          tafsiliId: inv.contactId,
          contactId: inv.contactId,
          tafsiliTitle: inv.contactName,
          description: `بدهکار شدن تامین کننده بابت برگشت از خرید ${inv.invoiceNumber}`,
          debit: remainingDebitSupplier,
          credit: 0,
        });
      }
      const totalDiscounts =
        inv.totalItemsDiscount + inv.totalInvoiceDiscount + (inv.settlement?.discountAmount || 0);
      if (totalDiscounts > 0) {
        items.push({
          id: `vi-${Date.now()}-${Math.random()}`,
          accountCode: '60302',
          accountTitle: 'تخفیفات نقدی کسب شده خرید',
          tafsiliTitle: inv.contactName,
          description: `اصلاح تخفیف فاکتور برگشت از خرید ${inv.invoiceNumber}`,
          debit: totalDiscounts,
          credit: 0,
        });
      }
      // Perpetual Inventory: Credit Inventory (10401) directly on purchase return
      items.push({
        id: `vi-${Date.now()}-${Math.random()}`,
        accountCode: '10401',
        accountTitle: 'موجودی کالای انبار مرکزی',
        tafsiliTitle: 'برگشت کالا به تامین‌کننده',
        description: `خروج کالا از انبار بابت برگشت از خرید شماره ${inv.invoiceNumber}`,
        debit: 0,
        credit: inv.subTotal,
      });
      if (inv.totalTax > 0) {
        items.push({
          id: `vi-${Date.now()}-${Math.random()}`,
          accountCode: '10502',
          accountTitle: 'مالیات بر ارزش افزوده خرید (قابل کسر)',
          tafsiliTitle: 'اصلاح اعتبار ارزش افزوده خرید',
          description: `اصلاح مالیات ارزش افزوده فاکتور برگشت از خرید ${inv.invoiceNumber}`,
          debit: 0,
          credit: inv.totalTax,
        });
      }
    }

    const totalDebit = items.reduce((s, it) => s + (Number(it.debit) || 0), 0);
    const totalCredit = items.reduce((s, it) => s + (Number(it.credit) || 0), 0);

    const autoVoucher: JournalVoucher = {
      id: `vch-auto-${Date.now()}`,
      voucherNumber: nextVoucherNo,
      date: inv.date,
      gregorianDate: new Date().toISOString().split('T')[0],
      referenceNumber: `INV-${inv.invoiceNumber}`,
      description: `صدور خودکار سند فاکتور ${invoiceTypeTitle} شماره ${inv.invoiceNumber} - ${inv.contactName}`,
      type: inv.type === 'sales' || inv.type === 'sales_return' ? 'sales' : 'purchase',
      items,
      totalDebit,
      totalCredit,
      status: 'permanent',
      isAutoGenerated: true,
      sourceType: 'invoice',
      sourceId: inv.id,
      createdAt: getCurrentShamsiDate(),
    };

    return autoVoucher;
  };

  const addInvoice = (invData: Omit<Invoice, 'id' | 'invoiceNumber' | 'createdAt'> & { invoiceNumber?: number }) => {
    const newInvoiceNumber =
      invData.invoiceNumber ||
      getNextInvoiceNumber(invoices, {
        type: invData.type,
        activeFiscalYear: settings.financialYear,
        continueAcrossYears: Boolean(settings.numbering?.continueInvoiceNumberAcrossYears),
        financialYears,
      });
    const newInvoiceId = `inv-${Date.now()}`;

    const createdInvoice: Invoice = {
      ...invData,
      id: newInvoiceId,
      invoiceNumber: newInvoiceNumber,
      items: invData.items.map((it) => ({ ...it })),
      createdAt: getCurrentShamsiDate(),
    };

    const isReceiptLinkedPurchase =
      createdInvoice.type === 'purchase' && Boolean(createdInvoice.warehouseReceiptId);

    // 1. Update Product stock quantity and weighted average purchase cost.
    //    - Sum ALL rows matching a productId (supports 1 row = 1 طاقه multi-roll purchases!)
    //    - Skip stock delta for dispatchOrderId (sales already deducted at warehouse exit)
    //      and warehouseReceiptId (purchase already added at warehouse receipt/scale entry),
    //      while STILL updating weighted average buyPrice for receipt-linked purchases.
    if (!createdInvoice.dispatchOrderId) {
      setProducts((prevProducts) =>
        prevProducts.map((p) => {
          const matchedItems = createdInvoice.items.filter((i) => i.productId === p.id);
          if (matchedItems.length === 0) return p;

          const totalQty = matchedItems.reduce((s, it) => s + (Number(it.quantity) || 0), 0);
          const totalWeightedValue = matchedItems.reduce(
            (s, it) => s + (Number(it.quantity) || 0) * (Number(it.unitPrice) || 0),
            0
          );
          const avgRowUnitPrice = totalQty > 0 ? Math.round(totalWeightedValue / totalQty) : 0;

          let delta = 0;
          let updatedBuyPrice = p.buyPrice;
          if (createdInvoice.type === 'sales') {
            delta = -totalQty;
          } else if (createdInvoice.type === 'purchase') {
            delta = isReceiptLinkedPurchase ? 0 : +totalQty;
            if (avgRowUnitPrice > 0) {
              const baseStock = isReceiptLinkedPurchase
                ? Math.max(0, p.stockQuantity - totalQty)
                : Math.max(0, p.stockQuantity);
              if (baseStock <= 0 || !p.buyPrice || p.buyPrice <= 0) {
                updatedBuyPrice = avgRowUnitPrice;
              } else {
                updatedBuyPrice = Math.round(
                  (baseStock * p.buyPrice + totalWeightedValue) / (baseStock + totalQty)
                );
              }
            }
          } else if (createdInvoice.type === 'sales_return') {
            delta = +totalQty;
          } else if (createdInvoice.type === 'purchase_return') {
            delta = -totalQty;
          }
          return {
            ...p,
            buyPrice: updatedBuyPrice,
            stockQuantity: Number(Math.max(0, p.stockQuantity + delta).toFixed(3)),
          };
        })
      );
    }

    // 2. Receipt-linked Purchase Invoice: mark receipt invoiced & bind existing scale labels
    if (isReceiptLinkedPurchase && createdInvoice.warehouseReceiptId) {
      const targetReceiptId = createdInvoice.warehouseReceiptId;
      setFabricLabels((prev) =>
        prev.map((l) =>
          l.receiptId === targetReceiptId
            ? {
                ...l,
                purchaseInvoiceId: createdInvoice.id,
                supplierId: createdInvoice.contactId || l.supplierId,
                supplierName: createdInvoice.contactName || l.supplierName,
              }
            : l
        )
      );
      setWarehouseReceipts((prev) => {
        const next = prev.map((r) =>
          r.id === targetReceiptId
            ? {
                ...r,
                status: 'invoiced' as const,
                purchaseInvoiceId: createdInvoice.id,
                purchaseInvoiceNumber: createdInvoice.invoiceNumber,
                supplierId: createdInvoice.contactId || r.supplierId,
                supplierName: createdInvoice.contactName || r.supplierName,
              }
            : r
        );
        persistWarehouseOps(next, warehouseTransfers);
        return next;
      });
    }

    // 3. Direct Purchase Invoice (NOT from receipt): auto-issue 1 unique QR label per fabric/roll row
    if (createdInvoice.type === 'purchase' && !createdInvoice.warehouseReceiptId) {
      const targetWhId = createdInvoice.warehouseId || warehouses[0]?.id || 'wh-main';
      const targetWhPath = getWarehouseFullPath(targetWhId, warehouses) || 'انبار مرکزی';
      const labelsToCreate: {
        rowIndex: number;
        payload: Omit<FabricLabel, 'id' | 'qrCode' | 'createdAt' | 'status'>;
      }[] = [];

      createdInvoice.items.forEach((item, rowIndex) => {
        if (!item.productId || item.quantity <= 0) return;
        const prod = products.find((p) => p.id === item.productId);
        // Yarn rows do not need per-roll fabric QR labels unless explicitly marked as roll/compact
        if (prod && isYarnProduct(prod)) return;
        if (item.fabricDetails?.rolls && item.fabricDetails.rolls.length > 0) return;

        const pkgType: FabricPackageType =
          item.fabricDetails?.packageType === 'کامپکت'
            ? 'compact'
            : item.fabricDetails?.packageType === 'طاقه'
            ? 'roll'
            : getDefaultFabricPackageType(prod);
        const colorName =
          item.fabricDetails?.colors && item.fabricDetails.colors.length > 0
            ? item.fabricDetails.colors[0]
            : 'خام / بدون رنگ';

        labelsToCreate.push({
          rowIndex,
          payload: {
            productId: item.productId,
            productCode: item.productCode || prod?.code,
            productTitle: item.productTitle || prod?.title || 'پارچه',
            packageType: pkgType,
            colorName,
            weightKg: Number(item.quantity) || 0,
            warehouseId: targetWhId,
            warehousePath: targetWhPath,
            entryDate: createdInvoice.date,
            entryType: 'purchase',
            purchaseInvoiceId: createdInvoice.id,
            supplierId: createdInvoice.contactId,
            supplierName: createdInvoice.contactName,
            notes: item.description || `فاکتور خرید #${createdInvoice.invoiceNumber}`,
          },
        });
      });

      if (labelsToCreate.length > 0) {
        // syncProductStock = false because addInvoice above already added item.quantity to stockQuantity!
        const { created } = addFabricLabelsBatchValidated(
          labelsToCreate.map((x) => x.payload),
          false
        );
        created.forEach((lbl, idx) => {
          const rowIdx = labelsToCreate[idx]?.rowIndex;
          if (rowIdx === undefined) return;
          const row = createdInvoice.items[rowIdx];
          if (!row) return;
          const pkgLabel = lbl.packageType === 'compact' ? 'کامپکت' : 'طاقه';
          row.fabricDetails = {
            rollCount: 1,
            packageType: pkgLabel,
            colors: [lbl.colorName],
            rolls: [
              {
                qrCode: lbl.qrCode,
                colorName: lbl.colorName,
                packageType: lbl.packageType,
                weightKg: lbl.weightKg,
                warehousePath: lbl.warehousePath,
              },
            ],
          };
        });
      }
    }

    // Auto generate voucher if configured
    if (settings.autoGenerateVouchers) {
      const autoVch = generateVoucherForInvoice(createdInvoice);
      if (autoVch) {
        createdInvoice.voucherId = autoVch.id;
        setVouchers((prev) => [autoVch, ...prev]);
      }
    }

    // Auto-sync cheques from invoice into central treasury cheques
    if (createdInvoice.settlement?.chequePayments && createdInvoice.settlement.chequePayments.length > 0) {
      // Receive cheque on sales & purchase_return; issue payment cheque on purchase & sales_return
      const isReceiveCheque = createdInvoice.type === 'sales' || createdInvoice.type === 'purchase_return';
      const newChequeRecords: ChequeRecord[] = createdInvoice.settlement.chequePayments
        .filter((cp) => cp.amount > 0)
        .map((cp, idx) => ({
          id: `chq-inv-${createdInvoice.id}-${idx}`,
          type: isReceiveCheque ? 'receive' : 'payment',
          chequeNumber: cp.chequeNumber,
          sayadId: cp.sayadId || '',
          bankName: cp.bankName || 'بانک',
          branchName: cp.branchName || '',
          amount: cp.amount,
          issueDate: createdInvoice.date,
          dueDate: cp.dueDate,
          contactId: createdInvoice.contactId,
          contactName: createdInvoice.contactName,
          drawerName: cp.drawerName || createdInvoice.contactName,
          status: 'pending',
          voucherId: createdInvoice.voucherId,
          invoiceId: createdInvoice.id,
          createdAt: getCurrentShamsiDate(),
        }));

      if (newChequeRecords.length > 0) {
        setCheques((prev) => {
          let maxBack = prev.reduce((m, c) => {
            const n = parseInt(String(c.backNumber || '').replace(/[^0-9]/g, ''), 10);
            return Number.isFinite(n) && n > m ? n : m;
          }, 1000);
          const numbered = newChequeRecords.map((c) => {
            maxBack += 1;
            return { ...c, backNumber: String(maxBack) };
          });
          return [...numbered, ...prev];
        });
      }
    }

    setInvoices((prev) => [createdInvoice, ...prev]);
    void recordUserAuditEvent({
      actionType: 'create',
      module: 'invoices',
      entityLabel: `ثبت فاکتور #${createdInvoice.invoiceNumber}`,
      details: `${createdInvoice.type === 'sales' ? 'فروش' : createdInvoice.type === 'purchase' ? 'خرید' : 'برگشت'} | ${createdInvoice.contactName} | مبلغ کل: ${createdInvoice.grandTotal.toLocaleString('fa-IR')}`,
    });
    return createdInvoice;
  };

  const updateInvoice = (id: string, invData: Partial<Invoice>) => {
    if (!checkInMemoryPermission('canEdit')) return;
    const oldInv = invoices.find((i) => i.id === id);
    if (!oldInv) return;

    const updatedInv: Invoice = { ...oldInv, ...invData };

    // Sync product stock quantities (revert old, apply new) summing ALL rows per product
    // Skip stock delta when linked to warehouse dispatch or warehouse receipt (stock managed by warehouse docs)
    const skipStockSync = Boolean(oldInv.dispatchOrderId || oldInv.warehouseReceiptId);
    setProducts((prevProducts) =>
      prevProducts.map((p) => {
        let stock = p.stockQuantity;
        let updatedBuyPrice = p.buyPrice;
        const oldRows = oldInv.items.filter((i) => i.productId === p.id);
        const newRows = updatedInv.items.filter((i) => i.productId === p.id);

        if (!skipStockSync && oldRows.length > 0) {
          const oldQty = oldRows.reduce((s, r) => s + (Number(r.quantity) || 0), 0);
          if (oldInv.type === 'sales') stock += oldQty;
          else if (oldInv.type === 'purchase') stock -= oldQty;
          else if (oldInv.type === 'sales_return') stock -= oldQty;
          else if (oldInv.type === 'purchase_return') stock += oldQty;
        }
        if (newRows.length > 0) {
          const newQty = newRows.reduce((s, r) => s + (Number(r.quantity) || 0), 0);
          const avgPrice =
            newQty > 0
              ? Math.round(
                  newRows.reduce((s, r) => s + (Number(r.quantity) || 0) * (Number(r.unitPrice) || 0), 0) /
                    newQty
                )
              : 0;
          if (!skipStockSync) {
            if (updatedInv.type === 'sales') stock -= newQty;
            else if (updatedInv.type === 'purchase') stock += newQty;
            else if (updatedInv.type === 'sales_return') stock += newQty;
            else if (updatedInv.type === 'purchase_return') stock -= newQty;
          }
          if (updatedInv.type === 'purchase' && avgPrice > 0) {
            updatedBuyPrice = avgPrice;
          }
        }
        return { ...p, buyPrice: updatedBuyPrice, stockQuantity: Number(Math.max(0, stock).toFixed(3)) };
      })
    );

    // Regenerate auto voucher if enabled
    if (settings.autoGenerateVouchers) {
      const newVch = generateVoucherForInvoice(updatedInv);
      if (newVch) {
        if (oldInv.voucherId) {
          newVch.id = oldInv.voucherId;
          const existingVch = vouchers.find((v) => v.id === oldInv.voucherId);
          if (existingVch) newVch.voucherNumber = existingVch.voucherNumber;
          setVouchers((prev) => prev.map((v) => (v.id === oldInv.voucherId ? newVch : v)));
        } else {
          updatedInv.voucherId = newVch.id;
          setVouchers((prev) => [newVch, ...prev]);
        }
      }
    }

    // Re-sync connected cheques when invoice is edited (preserving already progressed cheques safely)
    const isReceiveCheque = updatedInv.type === 'sales' || updatedInv.type === 'purchase_return';
    const nextInvChequePayments = (updatedInv.settlement?.chequePayments || []).filter((cp) => cp.amount > 0);
    setCheques((prev) => {
      const unrelated = prev.filter((c) => c.invoiceId !== id);
      const existingForInv = prev.filter((c) => c.invoiceId === id);
      let maxBack = prev.reduce((m, c) => {
        const n = parseInt(String(c.backNumber || '').replace(/[^0-9]/g, ''), 10);
        return Number.isFinite(n) && n > m ? n : m;
      }, 1000);
      const synced = nextInvChequePayments.map((cp, idx) => {
        const prevChq = existingForInv.find(
          (c) => c.chequeNumber === cp.chequeNumber && c.amount === cp.amount
        ) || existingForInv[idx];
        if (prevChq) {
          return {
            ...prevChq,
            type: isReceiveCheque ? ('receive' as const) : ('payment' as const),
            chequeNumber: cp.chequeNumber,
            sayadId: cp.sayadId || prevChq.sayadId || '',
            bankName: cp.bankName || prevChq.bankName || 'بانک',
            branchName: cp.branchName || prevChq.branchName || '',
            amount: cp.amount,
            issueDate: updatedInv.date,
            dueDate: cp.dueDate,
            contactId: updatedInv.contactId,
            contactName: updatedInv.contactName,
            drawerName: cp.drawerName || updatedInv.contactName,
            voucherId: updatedInv.voucherId,
          };
        }
        maxBack += 1;
        return {
          id: `chq-inv-${updatedInv.id}-${idx}-${Date.now()}`,
          type: isReceiveCheque ? ('receive' as const) : ('payment' as const),
          chequeNumber: cp.chequeNumber,
          sayadId: cp.sayadId || '',
          bankName: cp.bankName || 'بانک',
          branchName: cp.branchName || '',
          amount: cp.amount,
          issueDate: updatedInv.date,
          dueDate: cp.dueDate,
          contactId: updatedInv.contactId,
          contactName: updatedInv.contactName,
          drawerName: cp.drawerName || updatedInv.contactName,
          status: 'pending' as const,
          backNumber: String(maxBack),
          voucherId: updatedInv.voucherId,
          invoiceId: updatedInv.id,
          createdAt: getCurrentShamsiDate(),
        };
      });
      return [...synced, ...unrelated];
    });

    setInvoices((prev) => prev.map((i) => (i.id === id ? updatedInv : i)));
    void recordUserAuditEvent({
      actionType: 'update',
      module: 'invoices',
      entityLabel: `ویرایش فاکتور #${updatedInv.invoiceNumber}`,
      details: `طرف‌حساب: ${updatedInv.contactName} | مبلغ کل: ${updatedInv.grandTotal.toLocaleString('fa-IR')}`,
    });
  };

  const deleteInvoice = (id: string) => {
    if (!checkInMemoryPermission('canDelete')) return false;
    const inv = invoices.find((i) => i.id === id);
    if (!inv) return false;

    if (inv.dispatchOrderId) {
      // Revert dispatch order status back to warehouse_finalized so it can be re-invoiced without double-reverting warehouse exit stock
      setDispatchOrders((prev) =>
        prev.map((d) =>
          d.id === inv.dispatchOrderId
            ? { ...d, status: 'warehouse_finalized', finalInvoiceId: undefined, finalInvoiceNumber: undefined }
            : d
        )
      );
      setFabricLabels((prev) =>
        prev.map((l) => (l.finalInvoiceId === inv.id ? { ...l, finalInvoiceId: undefined } : l))
      );
    } else if (inv.warehouseReceiptId) {
      // Revert warehouse receipt back to open (goods remain physically in warehouse)
      setWarehouseReceipts((prev) => {
        const next = prev.map((r) =>
          r.id === inv.warehouseReceiptId
            ? { ...r, status: 'open' as const, purchaseInvoiceId: undefined, purchaseInvoiceNumber: undefined }
            : r
        );
        persistWarehouseOps(next, warehouseTransfers);
        return next;
      });
      setFabricLabels((prev) =>
        prev.map((l) => (l.purchaseInvoiceId === inv.id ? { ...l, purchaseInvoiceId: undefined } : l))
      );
    } else {
      // Guard: prevent deleting a direct purchase invoice if any of its generated rolls are already reserved or sold
      if (inv.type === 'purchase') {
        const hasLockedRoll = fabricLabels.some(
          (l) => l.purchaseInvoiceId === inv.id && !l.receiptId && (l.status === 'reserved' || l.status === 'dispatched')
        );
        if (hasLockedRoll) {
          return false;
        }
      }
      // Revert product quantities (sum ALL rows per product)
      setProducts((prev) =>
        prev.map((p) => {
          const matchedRows = inv.items.filter((i) => i.productId === p.id);
          if (matchedRows.length === 0) return p;
          const totalQty = matchedRows.reduce((s, r) => s + (Number(r.quantity) || 0), 0);
          let delta = 0;
          if (inv.type === 'sales') delta = +totalQty;
          else if (inv.type === 'purchase') delta = -totalQty;
          else if (inv.type === 'sales_return') delta = -totalQty;
          else if (inv.type === 'purchase_return') delta = +totalQty;
          return {
            ...p,
            stockQuantity: Number(Math.max(0, p.stockQuantity + delta).toFixed(3)),
          };
        })
      );
      // Remove auto-generated purchase labels that are still in_stock and not attached to a receipt
      if (inv.type === 'purchase') {
        setFabricLabels((prev) =>
          prev.filter((l) => !(l.purchaseInvoiceId === inv.id && !l.receiptId && l.status === 'in_stock'))
        );
      }
    }

    // Remove connected auto voucher if any
    if (inv.voucherId) {
      setVouchers((prev) => prev.filter((v) => v.id !== inv.voucherId));
    }

    // Remove connected cheques if any
    setCheques((prev) => prev.filter((c) => c.invoiceId !== id));

    setInvoices((prev) => prev.filter((i) => i.id !== id));
    void recordUserAuditEvent({
      actionType: 'delete',
      module: 'invoices',
      entityLabel: `حذف فاکتور #${inv.invoiceNumber}`,
      details: `طرف‌حساب: ${inv.contactName} | مبلغ: ${inv.grandTotal.toLocaleString('fa-IR')}`,
    });
    return true;
  };

  const addExpense = (expData: Omit<Expense, 'id' | 'expenseNumber' | 'createdAt'> & { expenseNumber?: number }) => {
    const newExpNumber =
      expData.expenseNumber ||
      getNextSequenceNumber(expenses, {
        getNumber: (e) => e.expenseNumber,
        getDate: (e) => e.date,
        activeFiscalYear: settings.financialYear,
        continueAcrossYears: false,
      });
    const expId = `exp-${Date.now()}`;

    const createdExpense: Expense = {
      ...expData,
      id: expId,
      expenseNumber: newExpNumber,
      createdAt: getCurrentShamsiDate(),
    };

    // Auto generate voucher for expense
    if (settings.autoGenerateVouchers) {
      const nextVoucherNo = getNextSequenceNumber(vouchers, {
        getNumber: (v) => v.voucherNumber,
        getDate: (v) => v.date,
        activeFiscalYear: settings.financialYear,
        continueAcrossYears: false,
      });

      let creditAccountCode = '10101';
      let creditAccountTitle = 'صندوق‌ها';
      if (createdExpense.paymentType === 'bank') {
        const bank = bankAccounts.find((bk) => bk.id === createdExpense.sourceAccountId);
        if (bank?.type === 'pos') {
          creditAccountCode = '10104';
          creditAccountTitle = 'دستگاه‌های کارتخوان (POS)';
        } else {
          creditAccountCode = '10102';
          creditAccountTitle = 'حساب‌های بانکی ریالی';
        }
      } else if (createdExpense.paymentType === 'credit') {
        creditAccountCode = '30101';
        creditAccountTitle = 'حساب‌های پرداختنی تجاری';
      }

      const matchedBeneficiaryContact =
        createdExpense.paymentType === 'credit' && createdExpense.beneficiary
          ? contacts.find((c) => c.name === createdExpense.beneficiary)
          : undefined;

      const autoVch: JournalVoucher = {
        id: `vch-auto-${Date.now()}`,
        voucherNumber: nextVoucherNo,
        date: createdExpense.date,
        gregorianDate: new Date().toISOString().split('T')[0],
        referenceNumber: `EXP-${createdExpense.expenseNumber}`,
        description: `ثبت هزینه شماره ${createdExpense.expenseNumber} - ${createdExpense.accountTitle}: ${createdExpense.description}`,
        type: 'expense',
        items: [
          {
            id: `vi-exp-deb-${Date.now()}`,
            accountCode: createdExpense.accountCode,
            accountTitle: createdExpense.accountTitle,
            tafsiliTitle: createdExpense.beneficiary || 'مرکز هزینه',
            description: createdExpense.description || createdExpense.title || createdExpense.accountTitle,
            debit: createdExpense.amount,
            credit: 0,
          },
          {
            id: `vi-exp-crd-${Date.now()}`,
            accountCode: creditAccountCode,
            accountTitle: creditAccountTitle,
            tafsiliId: createdExpense.paymentType === 'credit' ? matchedBeneficiaryContact?.id : createdExpense.sourceAccountId,
            contactId: matchedBeneficiaryContact?.id,
            tafsiliTitle: createdExpense.paymentType === 'credit'
              ? createdExpense.beneficiary || 'بستانکار هزینه'
              : createdExpense.sourceAccountTitle || 'حساب پرداخت',
            description: `پرداخت بابت ${createdExpense.accountTitle}${createdExpense.trackingNumber ? ' (کد: ' + createdExpense.trackingNumber + ')' : ''}`,
            debit: 0,
            credit: createdExpense.amount,
          },
        ],
        totalDebit: createdExpense.amount,
        totalCredit: createdExpense.amount,
        status: 'permanent',
        isAutoGenerated: true,
        sourceType: 'expense',
        sourceId: expId,
        createdAt: getCurrentShamsiDate(),
      };

      createdExpense.voucherId = autoVch.id;
      setVouchers((prev) => [autoVch, ...prev]);
    }

    setExpenses((prev) => [createdExpense, ...prev]);
    void recordUserAuditEvent({
      actionType: 'create',
      module: 'expenses',
      entityLabel: `ثبت هزینه #${createdExpense.expenseNumber}`,
      details: `${createdExpense.accountTitle} | مبلغ: ${createdExpense.amount.toLocaleString('fa-IR')} | از: ${createdExpense.sourceAccountTitle || '-'}`,
    });
    return createdExpense;
  };

  const updateExpense = (id: string, expData: Partial<Expense>) => {
    if (!checkInMemoryPermission('canEdit')) return;
    const oldExp = expenses.find((e) => e.id === id);
    if (!oldExp) return;
    const updatedExp: Expense = { ...oldExp, ...expData };

    if (settings.autoGenerateVouchers && updatedExp.voucherId) {
      let creditAccountCode = '10101';
      let creditAccountTitle = 'صندوق‌ها';
      if (updatedExp.paymentType === 'bank') {
        const bank = bankAccounts.find((bk) => bk.id === updatedExp.sourceAccountId);
        if (bank?.type === 'pos') {
          creditAccountCode = '10104';
          creditAccountTitle = 'دستگاه‌های کارتخوان (POS)';
        } else {
          creditAccountCode = '10102';
          creditAccountTitle = 'حساب‌های بانکی ریالی';
        }
      } else if (updatedExp.paymentType === 'credit') {
        creditAccountCode = '30101';
        creditAccountTitle = 'حساب‌های پرداختنی تجاری';
      }

      const matchedBeneficiaryContact =
        updatedExp.paymentType === 'credit' && updatedExp.beneficiary
          ? contacts.find((c) => c.name === updatedExp.beneficiary)
          : undefined;

      setVouchers((prev) =>
        prev.map((v) =>
          v.id === updatedExp.voucherId
            ? {
                ...v,
                date: updatedExp.date,
                description: `ثبت هزینه شماره ${updatedExp.expenseNumber} - ${updatedExp.accountTitle}: ${updatedExp.description}`,
                totalDebit: updatedExp.amount,
                totalCredit: updatedExp.amount,
                items: [
                  {
                    id: `vi-exp-deb-${Date.now()}`,
                    accountCode: updatedExp.accountCode,
                    accountTitle: updatedExp.accountTitle,
                    tafsiliTitle: updatedExp.beneficiary || 'مرکز هزینه',
                    description: updatedExp.description || updatedExp.title || updatedExp.accountTitle,
                    debit: updatedExp.amount,
                    credit: 0,
                  },
                  {
                    id: `vi-exp-crd-${Date.now()}`,
                    accountCode: creditAccountCode,
                    accountTitle: creditAccountTitle,
                    tafsiliId: updatedExp.paymentType === 'credit' ? matchedBeneficiaryContact?.id : updatedExp.sourceAccountId,
                    contactId: matchedBeneficiaryContact?.id,
                    tafsiliTitle: updatedExp.paymentType === 'credit'
                      ? updatedExp.beneficiary || 'بستانکار هزینه'
                      : updatedExp.sourceAccountTitle || 'حساب پرداخت',
                    description: `پرداخت بابت ${updatedExp.accountTitle}${updatedExp.trackingNumber ? ' (کد: ' + updatedExp.trackingNumber + ')' : ''}`,
                    debit: 0,
                    credit: updatedExp.amount,
                  },
                ],
              }
            : v
        )
      );
    }

    setExpenses((prev) => prev.map((e) => (e.id === id ? updatedExp : e)));
    void recordUserAuditEvent({
      actionType: 'update',
      module: 'expenses',
      entityLabel: `ویرایش هزینه #${updatedExp.expenseNumber}`,
      details: `${updatedExp.accountTitle} | مبلغ: ${updatedExp.amount.toLocaleString('fa-IR')}`,
    });
  };

  const deleteExpense = (id: string) => {
    if (!checkInMemoryPermission('canDelete')) return false;
    const exp = expenses.find((e) => e.id === id);
    if (!exp) return false;
    if (exp.voucherId) {
      setVouchers((prev) => prev.filter((v) => v.id !== exp.voucherId));
    }
    setExpenses((prev) => prev.filter((e) => e.id !== id));
    void recordUserAuditEvent({
      actionType: 'delete',
      module: 'expenses',
      entityLabel: `حذف هزینه #${exp.expenseNumber}`,
      details: `${exp.accountTitle} | مبلغ: ${exp.amount.toLocaleString('fa-IR')}`,
    });
    return true;
  };

  // 10. Cheques & Treasury Management
  const resolveChequeOriginAccount = (
    chq: Pick<ChequeRecord, 'id' | 'type' | 'contactId' | 'contactName' | 'voucherId' | 'sourceAccountCode' | 'sourceAccountTitle'>
  ): { accountCode: string; accountTitle: string; tafsiliId?: string; tafsiliTitle: string; contactId?: string } => {
    // 1. Explicit stored source account on cheque record
    if (chq.sourceAccountCode) {
      const matchedAcc = chartOfAccounts.find((a) => a.code === chq.sourceAccountCode);
      return {
        accountCode: chq.sourceAccountCode,
        accountTitle: chq.sourceAccountTitle || matchedAcc?.title || (chq.sourceAccountCode === '30101' ? 'حساب‌های پرداختنی تجاری (تامین‌کنندگان)' : 'حساب‌های دریافتنی تجاری (مشتریان)'),
        tafsiliId: chq.contactId,
        tafsiliTitle: chq.contactName,
        contactId: chq.contactId,
      };
    }

    // 2. Inspect original receiving/issuing voucher to mirror its exact registered account head (سرفصل ثبت اولیه)
    const originVoucher =
      (chq.voucherId ? vouchers.find((v) => v.id === chq.voucherId) : undefined) ||
      vouchers.find(
        (v) =>
          v.sourceType === 'cheque' &&
          v.sourceId === chq.id &&
          (v.type === 'cheque_receive' || v.type === 'cheque_payment')
      );

    if (originVoucher && Array.isArray(originVoucher.items)) {
      if (chq.type === 'receive') {
        const contactCreditItem =
          originVoucher.items.find(
            (it) =>
              it.credit > 0 &&
              it.accountCode !== '10201' &&
              it.accountCode !== '10202' &&
              ((chq.contactId && (it.contactId === chq.contactId || it.tafsiliId === chq.contactId)) ||
                it.tafsiliTitle === chq.contactName)
          ) ||
          originVoucher.items.find(
            (it) => it.credit > 0 && it.accountCode !== '10201' && it.accountCode !== '10202'
          );

        if (contactCreditItem) {
          return {
            accountCode: contactCreditItem.accountCode,
            accountTitle: contactCreditItem.accountTitle,
            tafsiliId: contactCreditItem.tafsiliId || chq.contactId,
            tafsiliTitle: contactCreditItem.tafsiliTitle || chq.contactName,
            contactId: contactCreditItem.contactId || chq.contactId,
          };
        }
      } else {
        const contactDebitItem =
          originVoucher.items.find(
            (it) =>
              it.debit > 0 &&
              it.accountCode !== '30201' &&
              ((chq.contactId && (it.contactId === chq.contactId || it.tafsiliId === chq.contactId)) ||
                it.tafsiliTitle === chq.contactName)
          ) ||
          originVoucher.items.find((it) => it.debit > 0 && it.accountCode !== '30201');

        if (contactDebitItem) {
          return {
            accountCode: contactDebitItem.accountCode,
            accountTitle: contactDebitItem.accountTitle,
            tafsiliId: contactDebitItem.tafsiliId || chq.contactId,
            tafsiliTitle: contactDebitItem.tafsiliTitle || chq.contactName,
            contactId: contactDebitItem.contactId || chq.contactId,
          };
        }
      }
    }

    // 3. Fallback by contact role (supplier -> 30101, customer/both -> 10301 for receive or 30101 for payment)
    const matchedContact = chq.contactId ? contacts.find((c) => c.id === chq.contactId) : undefined;
    if (chq.type === 'receive') {
      const code = matchedContact?.type === 'supplier' ? '30101' : '10301';
      const acc = chartOfAccounts.find((a) => a.code === code);
      return {
        accountCode: code,
        accountTitle:
          acc?.title ||
          (code === '30101'
            ? 'حساب‌های پرداختنی تجاری (تامین‌کنندگان)'
            : 'حساب‌های دریافتنی تجاری (مشتریان)'),
        tafsiliId: chq.contactId,
        tafsiliTitle: chq.contactName,
        contactId: chq.contactId,
      };
    }

    const code = matchedContact?.type === 'customer' ? '10301' : '30101';
    const acc = chartOfAccounts.find((a) => a.code === code);
    return {
      accountCode: code,
      accountTitle:
        acc?.title ||
        (code === '10301'
          ? 'حساب‌های دریافتنی تجاری (مشتریان)'
          : 'حساب‌های پرداختنی تجاری (تامین‌کنندگان)'),
      tafsiliId: chq.contactId,
      tafsiliTitle: chq.contactName,
      contactId: chq.contactId,
    };
  };

  const addCheque = (chqData: Omit<ChequeRecord, 'id' | 'createdAt'>): ChequeRecord => {
    const chqId = `chq-${Date.now()}`;
    const originAccount = resolveChequeOriginAccount({
      id: chqId,
      type: chqData.type,
      contactId: chqData.contactId,
      contactName: chqData.contactName,
      sourceAccountCode: chqData.sourceAccountCode,
      sourceAccountTitle: chqData.sourceAccountTitle,
    });

    const autoBackNumber = (() => {
      const existing = chqData.backNumber?.trim();
      if (existing) return existing;
      return getNextChequeBackNumber(cheques, {
        activeFiscalYear: settings.financialYear,
        continueAcrossYears: Boolean(settings.numbering?.continueChequeBackNumberAcrossYears),
        archivedCheques: collectArchivedCheques(financialYears),
      });
    })();

    const createdCheque: ChequeRecord = {
      ...chqData,
      id: chqId,
      backNumber: autoBackNumber,
      sourceAccountCode: originAccount.accountCode,
      sourceAccountTitle: originAccount.accountTitle,
      createdAt: getCurrentShamsiDate(),
    };

    // Auto generate voucher for cheque if enabled
    if (settings.autoGenerateVouchers) {
      const nextVoucherNo = getNextSequenceNumber(vouchers, {
        getNumber: (v) => v.voucherNumber,
        getDate: (v) => v.date,
        activeFiscalYear: settings.financialYear,
        continueAcrossYears: false,
      });

      if (createdCheque.type === 'receive') {
        // دریافت چک: بدهکار اسناد دریافتنی (10201) / بستانکار سرفصل دقیق طرف‌حساب
        const autoVch: JournalVoucher = {
          id: `vch-chq-rec-${Date.now()}`,
          voucherNumber: nextVoucherNo,
          date: createdCheque.issueDate || getCurrentShamsiDate(),
          gregorianDate: new Date().toISOString().split('T')[0],
          description: `دریافت چک شماره ${createdCheque.chequeNumber} (سررسید: ${createdCheque.dueDate}) از ${createdCheque.contactName}`,
          items: [
            {
              id: `vi-chq-rec-deb-${Date.now()}`,
              accountCode: '10201',
              accountTitle: 'اسناد دریافتنی تجاری (چک‌های نزد صندوق)',
              tafsiliTitle: `چک ${createdCheque.bankName} - ${createdCheque.chequeNumber}`,
              description: `دریافت چک صیادی شماره ${createdCheque.chequeNumber} از ${createdCheque.contactName}`,
              debit: createdCheque.amount,
              credit: 0,
            },
            {
              id: `vi-chq-rec-crd-${Date.now()}`,
              accountCode: originAccount.accountCode,
              accountTitle: originAccount.accountTitle,
              tafsiliId: createdCheque.contactId,
              tafsiliTitle: createdCheque.contactName,
              contactId: createdCheque.contactId,
              description: `تسویه حساب بابت دریافت چک سررسید ${createdCheque.dueDate}`,
              debit: 0,
              credit: createdCheque.amount,
            },
          ],
          type: 'cheque_receive',
          totalDebit: createdCheque.amount,
          totalCredit: createdCheque.amount,
          status: 'permanent',
          isAutoGenerated: true,
          sourceType: 'cheque',
          sourceId: chqId,
          createdAt: getCurrentShamsiDate(),
        };

        createdCheque.voucherId = autoVch.id;
        setVouchers((prev) => [autoVch, ...prev]);
      } else {
        // صدور/پرداخت چک: بدهکار سرفصل دقیق طرف‌حساب / بستانکار اسناد پرداختنی تجاری (30201)
        const autoVch: JournalVoucher = {
          id: `vch-chq-pay-${Date.now()}`,
          voucherNumber: nextVoucherNo,
          date: createdCheque.issueDate || getCurrentShamsiDate(),
          gregorianDate: new Date().toISOString().split('T')[0],
          description: `صدور چک شماره ${createdCheque.chequeNumber} (سررسید: ${createdCheque.dueDate}) در وجه ${createdCheque.contactName}`,
          items: [
            {
              id: `vi-chq-pay-deb-${Date.now()}`,
              accountCode: originAccount.accountCode,
              accountTitle: originAccount.accountTitle,
              tafsiliId: createdCheque.contactId,
              tafsiliTitle: createdCheque.contactName,
              contactId: createdCheque.contactId,
              description: `پرداخت بابت تسویه بدهی با چک شماره ${createdCheque.chequeNumber}`,
              debit: createdCheque.amount,
              credit: 0,
            },
            {
              id: `vi-chq-pay-crd-${Date.now()}`,
              accountCode: '30201',
              accountTitle: 'اسناد پرداختنی تجاری (چک‌های صادره)',
              tafsiliTitle: createdCheque.bankAccountTitle || `چک ${createdCheque.bankName}`,
              description: `صدور چک صیادی سررسید ${createdCheque.dueDate} در وجه ${createdCheque.contactName}`,
              debit: 0,
              credit: createdCheque.amount,
            },
          ],
          type: 'cheque_payment',
          totalDebit: createdCheque.amount,
          totalCredit: createdCheque.amount,
          status: 'permanent',
          isAutoGenerated: true,
          sourceType: 'cheque',
          sourceId: chqId,
          createdAt: getCurrentShamsiDate(),
        };

        createdCheque.voucherId = autoVch.id;
        setVouchers((prev) => [autoVch, ...prev]);
      }
    }

    setCheques((prev) => [createdCheque, ...prev]);
    void recordUserAuditEvent({
      actionType: 'create',
      module: 'financial_ops',
      entityLabel: `ثبت چک #${createdCheque.chequeNumber}${createdCheque.backNumber ? ` (پشت‌نمره ${createdCheque.backNumber})` : ''}`,
      details: `${createdCheque.type === 'receive' ? 'دریافتی' : 'صادره'} | ${createdCheque.contactName} | سررسید: ${createdCheque.dueDate} | مبلغ: ${createdCheque.amount.toLocaleString('fa-IR')}`,
    });
    return createdCheque;
  };

  const updateCheque = (id: string, chqData: Partial<ChequeRecord>) => {
    if (!checkInMemoryPermission('canEdit')) return;
    setCheques((prev) => prev.map((c) => (c.id === id ? { ...c, ...chqData } : c)));
    void recordUserAuditEvent({
      actionType: 'update',
      module: 'financial_ops',
      entityLabel: `ویرایش چک ${chqData.chequeNumber || id}`,
      details: `بروزرسانی مشخصات چک${chqData.backNumber ? ` (پشت‌نمره ${chqData.backNumber})` : ''}`,
    });
  };

  const deleteCheque = (id: string) => {
    if (!checkInMemoryPermission('canDelete')) return false;
    const chq = cheques.find((c) => c.id === id);
    if (!chq) return false;

    // Delete all linked vouchers (initial, deposited, endorsed, passed, bounced)
    const voucherIdsToDelete = [
      chq.voucherId,
      chq.depositedVoucherId,
      chq.endorsedVoucherId,
      chq.passedVoucherId,
      chq.bouncedVoucherId,
    ].filter(Boolean) as string[];
    if (voucherIdsToDelete.length > 0) {
      setVouchers((prev) => prev.filter((v) => !voucherIdsToDelete.includes(v.id)));
    }

    setCheques((prev) => prev.filter((c) => c.id !== id));
    void recordUserAuditEvent({
      actionType: 'delete',
      module: 'financial_ops',
      entityLabel: `حذف چک #${chq.chequeNumber}`,
      details: `${chq.contactName} | مبلغ: ${chq.amount.toLocaleString('fa-IR')}`,
    });
    return true;
  };

  // عملیات گروهی و اتمیک روی یک یا چند چک (سبک سریع هلو با سندگذاری کاملاً دقیق و بدون خطای سرفصل)
  const batchOperateCheques = (input: {
    chequeIds: string[];
    action: 'deposit' | 'pass' | 'endorse' | 'bounce' | 'return';
    date?: string;
    bankAccountId?: string;
    targetContactId?: string;
    reason?: string;
  }): {
    successCount: number;
    skippedCount: number;
    processedNumbers: string[];
    skippedReasons: string[];
    totalProcessedAmount: number;
  } => {
    const uniqueIds = Array.from(new Set(input.chequeIds.filter(Boolean)));
    const opDate = input.date || getCurrentShamsiDate();
    const gregDate = new Date().toISOString().split('T')[0];
    const nowBase = Date.now();

    let nextVoucherNo = getNextSequenceNumber(vouchers, {
      getNumber: (v) => v.voucherNumber,
      getDate: (v) => v.date,
      activeFiscalYear: settings.financialYear,
      continueAcrossYears: false,
    });

    const newVouchers: JournalVoucher[] = [];
    const voucherIdsToRemove = new Set<string>();
    const updatedMap = new Map<string, ChequeRecord>();
    const processedNumbers: string[] = [];
    const skippedReasons: string[] = [];
    let totalProcessedAmount = 0;

    const selectedTargetAccount = input.bankAccountId
      ? bankAccounts.find((b) => b.id === input.bankAccountId)
      : undefined;
    const targetContact = input.targetContactId
      ? contacts.find((c) => c.id === input.targetContactId)
      : undefined;

    uniqueIds.forEach((id, idx) => {
      const chq = cheques.find((c) => c.id === id);
      if (!chq) {
        skippedReasons.push(`چک یافت نشد`);
        return;
      }

      const uid = `${nowBase}-${idx}`;

      if (input.action === 'deposit') {
        if (chq.type !== 'receive' || chq.status !== 'pending') {
          skippedReasons.push(`چک ${chq.chequeNumber}: فقط چک‌های دریافتی نزد صندوق قابل خواباندن به بانک هستند.`);
          return;
        }
        if (!selectedTargetAccount || selectedTargetAccount.type !== 'bank') {
          skippedReasons.push(`چک ${chq.chequeNumber}: حساب بانکی معتبر انتخاب نشده است.`);
          return;
        }
        const bankTitle = selectedTargetAccount.title;
        const depositVoucher: JournalVoucher = {
          id: `vch-chq-dep-${uid}`,
          voucherNumber: nextVoucherNo++,
          date: opDate,
          gregorianDate: gregDate,
          description: `واگذاری (خواباندن به حساب) چک شماره ${chq.chequeNumber} (${chq.contactName}) جهت وصول به ${bankTitle}`,
          items: [
            {
              id: `vi-dep-deb-${uid}`,
              accountCode: '10202',
              accountTitle: 'چک‌های در جریان وصول نزد بانک‌ها',
              tafsiliId: selectedTargetAccount.id,
              tafsiliTitle: bankTitle,
              description: `خواباندن چک شماره ${chq.chequeNumber} (${chq.bankName}) به حساب ${bankTitle}`,
              debit: chq.amount,
              credit: 0,
            },
            {
              id: `vi-dep-crd-${uid}`,
              accountCode: '10201',
              accountTitle: 'چک‌های دریافتی نزد صندوق',
              tafsiliTitle: `چک ${chq.bankName} - ${chq.chequeNumber}`,
              description: `انتقال چک شماره ${chq.chequeNumber} از صندوق به جریان وصول بانک`,
              debit: 0,
              credit: chq.amount,
            },
          ],
          type: 'cheque_deposit',
          totalDebit: chq.amount,
          totalCredit: chq.amount,
          status: 'permanent',
          isAutoGenerated: true,
          sourceType: 'cheque',
          sourceId: chq.id,
          createdAt: getCurrentShamsiDate(),
        };

        if (settings.autoGenerateVouchers) {
          newVouchers.push(depositVoucher);
        }

        updatedMap.set(chq.id, {
          ...chq,
          status: 'deposited',
          depositedDate: opDate,
          depositedBankId: selectedTargetAccount.id,
          depositedBankTitle: bankTitle,
          depositedVoucherId: settings.autoGenerateVouchers ? depositVoucher.id : undefined,
        });
        processedNumbers.push(chq.chequeNumber);
        totalProcessedAmount += chq.amount;
        return;
      }

      if (input.action === 'endorse') {
        if (chq.type !== 'receive' || chq.status !== 'pending') {
          skippedReasons.push(`چک ${chq.chequeNumber}: فقط چک‌های دریافتی نزد صندوق قابل خرج کردن هستند.`);
          return;
        }
        if (!targetContact) {
          skippedReasons.push(`چک ${chq.chequeNumber}: طرف‌حساب گیرنده خرج انتخاب نشده است.`);
          return;
        }
        const endorseAccCode = targetContact.type === 'customer' ? '10301' : '30101';
        const endorseAccTitle =
          chartOfAccounts.find((a) => a.code === endorseAccCode)?.title ||
          (endorseAccCode === '10301'
            ? 'حساب‌های دریافتنی تجاری (مشتریان)'
            : 'حساب‌های پرداختنی تجاری (تامین‌کنندگان)');

        const endorseVoucher: JournalVoucher = {
          id: `vch-chq-end-${uid}`,
          voucherNumber: nextVoucherNo++,
          date: opDate,
          gregorianDate: gregDate,
          description: `خرج (واگذاری) چک شماره ${chq.chequeNumber} (${chq.bankName}) در وجه ${targetContact.name}`,
          items: [
            {
              id: `vi-end-deb-${uid}`,
              accountCode: endorseAccCode,
              accountTitle: endorseAccTitle,
              tafsiliId: targetContact.id,
              tafsiliTitle: targetContact.name,
              contactId: targetContact.id,
              description: `تسویه حساب با واگذاری چک شماره ${chq.chequeNumber} (صادره ${chq.contactName})`,
              debit: chq.amount,
              credit: 0,
            },
            {
              id: `vi-end-crd-${uid}`,
              accountCode: '10201',
              accountTitle: 'چک‌های دریافتی نزد صندوق',
              tafsiliTitle: `چک ${chq.bankName} - ${chq.chequeNumber}`,
              description: `خروج چک شماره ${chq.chequeNumber} بابت خرج کردن در وجه ${targetContact.name}`,
              debit: 0,
              credit: chq.amount,
            },
          ],
          type: 'cheque_endorse',
          totalDebit: chq.amount,
          totalCredit: chq.amount,
          status: 'permanent',
          isAutoGenerated: true,
          sourceType: 'cheque',
          sourceId: chq.id,
          createdAt: getCurrentShamsiDate(),
        };

        if (settings.autoGenerateVouchers) {
          newVouchers.push(endorseVoucher);
        }

        updatedMap.set(chq.id, {
          ...chq,
          status: 'endorsed',
          endorsedDate: opDate,
          endorsedToContactId: targetContact.id,
          endorsedToContactName: targetContact.name,
          endorsedVoucherId: settings.autoGenerateVouchers ? endorseVoucher.id : undefined,
          notes: input.reason
            ? `${chq.notes ? chq.notes + ' | ' : ''}خرج به ${targetContact.name}: ${input.reason}`
            : chq.notes,
        });
        processedNumbers.push(chq.chequeNumber);
        totalProcessedAmount += chq.amount;
        return;
      }

      if (input.action === 'pass') {
        const eligible =
          (chq.type === 'receive' && (chq.status === 'pending' || chq.status === 'deposited')) ||
          (chq.type === 'payment' && chq.status === 'pending');
        if (!eligible) {
          skippedReasons.push(`چک ${chq.chequeNumber}: وضعیت فعلی قابل وصول/پاس شدن نیست.`);
          return;
        }

        const resolvedAccId = input.bankAccountId || chq.depositedBankId || chq.bankAccountId || '';
        const targetAcc = bankAccounts.find((b) => b.id === resolvedAccId);
        const isCashbox = targetAcc?.type === 'cash';
        const targetTitle = targetAcc
          ? targetAcc.title
          : chq.depositedBankTitle || (isCashbox ? 'صندوق' : 'حساب بانکی');
        const treasuryCode = isCashbox ? '10101' : '10102';
        const treasuryTitle =
          chartOfAccounts.find((a) => a.code === treasuryCode)?.title ||
          (isCashbox ? 'موجودی نقد و صندوق' : 'حساب‌های بانکی ریالی');

        let passVoucher: JournalVoucher;
        if (chq.type === 'receive') {
          const wasDeposited = chq.status === 'deposited';
          passVoucher = {
            id: `vch-chq-pass-${uid}`,
            voucherNumber: nextVoucherNo++,
            date: opDate,
            gregorianDate: gregDate,
            description: `وصول چک شماره ${chq.chequeNumber} (${chq.contactName}) و واریز به ${targetTitle}`,
            items: [
              {
                id: `vi-pass-deb-${uid}`,
                accountCode: treasuryCode,
                accountTitle: treasuryTitle,
                tafsiliId: resolvedAccId,
                tafsiliTitle: targetTitle,
                description: `واریز وجه وصولی چک شماره ${chq.chequeNumber} به ${targetTitle}`,
                debit: chq.amount,
                credit: 0,
              },
              {
                id: `vi-pass-crd-${uid}`,
                accountCode: wasDeposited ? '10202' : '10201',
                accountTitle: wasDeposited
                  ? 'چک‌های در جریان وصول نزد بانک‌ها'
                  : 'چک‌های دریافتی نزد صندوق',
                tafsiliId: wasDeposited ? chq.depositedBankId : undefined,
                tafsiliTitle: wasDeposited
                  ? chq.depositedBankTitle || targetTitle
                  : `چک ${chq.bankName} - ${chq.chequeNumber}`,
                description: `خروج چک شماره ${chq.chequeNumber} بابت وصول قطعی`,
                debit: 0,
                credit: chq.amount,
              },
            ],
            type: 'cheque_pass',
            totalDebit: chq.amount,
            totalCredit: chq.amount,
            status: 'permanent',
            isAutoGenerated: true,
            sourceType: 'cheque',
            sourceId: chq.id,
            createdAt: getCurrentShamsiDate(),
          };
        } else {
          passVoucher = {
            id: `vch-chq-pay-pass-${uid}`,
            voucherNumber: nextVoucherNo++,
            date: opDate,
            gregorianDate: gregDate,
            description: `پاس شدن چک شماره ${chq.chequeNumber} در وجه ${chq.contactName} از ${targetTitle}`,
            items: [
              {
                id: `vi-paypass-deb-${uid}`,
                accountCode: '30201',
                accountTitle: 'اسناد پرداختنی تجاری (چک‌های صادره)',
                tafsiliTitle: chq.bankAccountTitle || targetTitle,
                description: `پاس شدن چک صادره شماره ${chq.chequeNumber}`,
                debit: chq.amount,
                credit: 0,
              },
              {
                id: `vi-paypass-crd-${uid}`,
                accountCode: treasuryCode,
                accountTitle: treasuryTitle,
                tafsiliId: resolvedAccId,
                tafsiliTitle: targetTitle,
                description: `برداشت از ${targetTitle} بابت پاس شدن چک شماره ${chq.chequeNumber}`,
                debit: 0,
                credit: chq.amount,
              },
            ],
            type: 'cheque_pass',
            totalDebit: chq.amount,
            totalCredit: chq.amount,
            status: 'permanent',
            isAutoGenerated: true,
            sourceType: 'cheque',
            sourceId: chq.id,
            createdAt: getCurrentShamsiDate(),
          };
        }

        if (settings.autoGenerateVouchers) {
          newVouchers.push(passVoucher);
        }

        updatedMap.set(chq.id, {
          ...chq,
          status: 'passed',
          passedDate: opDate,
          passedBankId: resolvedAccId,
          passedBankTitle: targetTitle,
          passedVoucherId: settings.autoGenerateVouchers ? passVoucher.id : undefined,
        });
        processedNumbers.push(chq.chequeNumber);
        totalProcessedAmount += chq.amount;
        return;
      }

      if (input.action === 'bounce') {
        const eligible =
          (chq.type === 'receive' &&
            (chq.status === 'pending' || chq.status === 'deposited' || chq.status === 'endorsed')) ||
          (chq.type === 'payment' && chq.status === 'pending');
        if (!eligible) {
          skippedReasons.push(`چک ${chq.chequeNumber}: وضعیت فعلی قابل برگشت نیست.`);
          return;
        }

        // سرفصل دقیق ثبت دریافت/صدور اولیه جهت جلوگیری کامل از خطای سرفصل
        const origin = resolveChequeOriginAccount(chq);
        let bounceVoucher: JournalVoucher;

        if (chq.type === 'receive') {
          const wasDeposited = chq.status === 'deposited';
          const wasEndorsed = chq.status === 'endorsed';
          const endorsedVoucher = chq.endorsedVoucherId
            ? vouchers.find((v) => v.id === chq.endorsedVoucherId)
            : undefined;
          const endorsedDebitLine = endorsedVoucher?.items.find((it) => it.debit > 0);
          const endorsedContact = chq.endorsedToContactId
            ? contacts.find((c) => c.id === chq.endorsedToContactId)
            : undefined;
          const endorsedAccCode =
            endorsedDebitLine?.accountCode ||
            (endorsedContact?.type === 'customer' ? '10301' : '30101');
          const endorsedAccTitle =
            endorsedDebitLine?.accountTitle ||
            chartOfAccounts.find((a) => a.code === endorsedAccCode)?.title ||
            (endorsedAccCode === '10301'
              ? 'حساب‌های دریافتنی تجاری (مشتریان)'
              : 'حساب‌های پرداختنی تجاری (تامین‌کنندگان)');
          const creditLine = wasEndorsed
            ? {
                id: `vi-bnc-crd-${uid}`,
                accountCode: endorsedAccCode,
                accountTitle: endorsedAccTitle,
                tafsiliId: chq.endorsedToContactId,
                tafsiliTitle: chq.endorsedToContactName || 'گیرنده چک خرج‌شده',
                contactId: chq.endorsedToContactId,
                description: `احیای بستانکاری گیرنده چک خرج‌شده بابت برگشت چک شماره ${chq.chequeNumber}`,
                debit: 0,
                credit: chq.amount,
              }
            : {
                id: `vi-bnc-crd-${uid}`,
                accountCode: wasDeposited ? '10202' : '10201',
                accountTitle: wasDeposited
                  ? 'چک‌های در جریان وصول نزد بانک‌ها'
                  : 'چک‌های دریافتی نزد صندوق',
                tafsiliId: wasDeposited ? chq.depositedBankId : undefined,
                tafsiliTitle: wasDeposited
                  ? chq.depositedBankTitle || chq.bankName
                  : `چک ${chq.bankName} - ${chq.chequeNumber}`,
                description: `خروج چک برگشتی شماره ${chq.chequeNumber} از ${
                  wasDeposited ? 'جریان وصول بانک' : 'صندوق'
                }`,
                debit: 0,
                credit: chq.amount,
              };

          bounceVoucher = {
            id: `vch-chq-bounce-${uid}`,
            voucherNumber: nextVoucherNo++,
            date: opDate,
            gregorianDate: gregDate,
            description: `برگشت چک شماره ${chq.chequeNumber} به سرفصل اصلی (${origin.accountCode} - ${origin.tafsiliTitle})${
              input.reason ? ' · علت: ' + input.reason : ''
            }`,
            items: [
              {
                id: `vi-bnc-deb-${uid}`,
                accountCode: origin.accountCode,
                accountTitle: origin.accountTitle,
                tafsiliId: origin.tafsiliId,
                tafsiliTitle: origin.tafsiliTitle,
                contactId: origin.contactId,
                description: `برگشت چک شماره ${chq.chequeNumber} به حساب اولیه طرف‌حساب (${origin.accountCode})`,
                debit: chq.amount,
                credit: 0,
              },
              creditLine,
            ],
            type: 'cheque_bounce',
            totalDebit: chq.amount,
            totalCredit: chq.amount,
            status: 'permanent',
            isAutoGenerated: true,
            sourceType: 'cheque',
            sourceId: chq.id,
            createdAt: getCurrentShamsiDate(),
          };
        } else {
          bounceVoucher = {
            id: `vch-chq-pay-bounce-${uid}`,
            voucherNumber: nextVoucherNo++,
            date: opDate,
            gregorianDate: gregDate,
            description: `برگشت چک پرداختی شماره ${chq.chequeNumber} به سرفصل اصلی (${origin.accountCode} - ${origin.tafsiliTitle})${
              input.reason ? ' · علت: ' + input.reason : ''
            }`,
            items: [
              {
                id: `vi-pbnc-deb-${uid}`,
                accountCode: '30201',
                accountTitle: 'اسناد پرداختنی تجاری (چک‌های صادره)',
                tafsiliTitle: chq.bankAccountTitle || `چک ${chq.bankName}`,
                description: `خروج چک پرداختی برگشتی شماره ${chq.chequeNumber}`,
                debit: chq.amount,
                credit: 0,
              },
              {
                id: `vi-pbnc-crd-${uid}`,
                accountCode: origin.accountCode,
                accountTitle: origin.accountTitle,
                tafsiliId: origin.tafsiliId,
                tafsiliTitle: origin.tafsiliTitle,
                contactId: origin.contactId,
                description: `احیای مانده در سرفصل اصلی (${origin.accountCode}) بابت برگشت چک شماره ${chq.chequeNumber}`,
                debit: 0,
                credit: chq.amount,
              },
            ],
            type: 'cheque_bounce',
            totalDebit: chq.amount,
            totalCredit: chq.amount,
            status: 'permanent',
            isAutoGenerated: true,
            sourceType: 'cheque',
            sourceId: chq.id,
            createdAt: getCurrentShamsiDate(),
          };
        }

        if (settings.autoGenerateVouchers) {
          newVouchers.push(bounceVoucher);
        }

        updatedMap.set(chq.id, {
          ...chq,
          status: 'bounced',
          bouncedDate: opDate,
          bounceReason: input.reason || '',
          sourceAccountCode: origin.accountCode,
          sourceAccountTitle: origin.accountTitle,
          notes: `${chq.notes ? chq.notes + ' | ' : ''}برگشت خورده در تاریخ ${opDate} به سرفصل ${origin.accountCode}${
            input.reason ? ': ' + input.reason : ''
          }`,
          bouncedVoucherId: settings.autoGenerateVouchers ? bounceVoucher.id : undefined,
        });
        processedNumbers.push(chq.chequeNumber);
        totalProcessedAmount += chq.amount;
        return;
      }

      if (input.action === 'return') {
        if (chq.status !== 'pending' && chq.status !== 'deposited') {
          skippedReasons.push(`چک ${chq.chequeNumber}: وضعیت فعلی قابل استرداد نیست.`);
          return;
        }
        const wasDeposited = chq.status === 'deposited';
        const origin = resolveChequeOriginAccount(chq);

        if (chq.voucherId && !chq.invoiceId && !chq.id.startsWith('chq-inv-')) {
          voucherIdsToRemove.add(chq.voucherId);
          if (chq.depositedVoucherId) voucherIdsToRemove.add(chq.depositedVoucherId);
        } else if (settings.autoGenerateVouchers) {
          const revVch: JournalVoucher = {
            id: `vch-chq-ret-${uid}`,
            voucherNumber: nextVoucherNo++,
            date: opDate,
            gregorianDate: gregDate,
            description: `استرداد لاشه چک شماره ${chq.chequeNumber} به سرفصل اصلی (${origin.accountCode} - ${origin.tafsiliTitle})`,
            items:
              chq.type === 'receive'
                ? [
                    {
                      id: `vi-ret-deb-${uid}`,
                      accountCode: origin.accountCode,
                      accountTitle: origin.accountTitle,
                      tafsiliId: origin.tafsiliId,
                      contactId: origin.contactId,
                      tafsiliTitle: origin.tafsiliTitle,
                      description: `بدهکار شدن در سرفصل اصلی (${origin.accountCode}) بابت استرداد چک شماره ${chq.chequeNumber}`,
                      debit: chq.amount,
                      credit: 0,
                    },
                    {
                      id: `vi-ret-crd-${uid}`,
                      accountCode: wasDeposited ? '10202' : '10201',
                      accountTitle: wasDeposited
                        ? 'چک‌های در جریان وصول نزد بانک‌ها'
                        : 'چک‌های دریافتی نزد صندوق',
                      tafsiliId: wasDeposited ? chq.depositedBankId : undefined,
                      tafsiliTitle: wasDeposited
                        ? chq.depositedBankTitle || chq.bankName
                        : `چک ${chq.bankName} - ${chq.chequeNumber}`,
                      description: `استرداد لاشه چک شماره ${chq.chequeNumber}`,
                      debit: 0,
                      credit: chq.amount,
                    },
                  ]
                : [
                    {
                      id: `vi-ret-deb-${uid}`,
                      accountCode: '30201',
                      accountTitle: 'چک‌های پرداختنی عهده بانک‌ها',
                      tafsiliTitle: chq.bankAccountTitle || `چک ${chq.bankName} - ${chq.chequeNumber}`,
                      description: `دریافت لاشه چک استردادی شماره ${chq.chequeNumber}`,
                      debit: chq.amount,
                      credit: 0,
                    },
                    {
                      id: `vi-ret-crd-${uid}`,
                      accountCode: origin.accountCode,
                      accountTitle: origin.accountTitle,
                      tafsiliId: origin.tafsiliId,
                      contactId: origin.contactId,
                      tafsiliTitle: origin.tafsiliTitle,
                      description: `بستانکار شدن در سرفصل اصلی (${origin.accountCode}) بابت استرداد چک ${chq.chequeNumber}`,
                      debit: 0,
                      credit: chq.amount,
                    },
                  ],
            type: 'cheque_bounce',
            totalDebit: chq.amount,
            totalCredit: chq.amount,
            status: 'permanent',
            isAutoGenerated: true,
            sourceType: 'cheque',
            sourceId: chq.id,
            createdAt: getCurrentShamsiDate(),
          };
          newVouchers.push(revVch);
        }

        updatedMap.set(chq.id, {
          ...chq,
          status: 'returned',
          sourceAccountCode: origin.accountCode,
          sourceAccountTitle: origin.accountTitle,
          notes: `${chq.notes ? chq.notes + ' | ' : ''}استرداد شده در تاریخ ${opDate}`,
        });
        processedNumbers.push(chq.chequeNumber);
        totalProcessedAmount += chq.amount;
      }
    });

    if (processedNumbers.length > 0) {
      if (newVouchers.length > 0 || voucherIdsToRemove.size > 0) {
        setVouchers((prev) => {
          const filtered =
            voucherIdsToRemove.size > 0
              ? prev.filter((v) => !voucherIdsToRemove.has(v.id))
              : prev;
          return [...newVouchers.reverse(), ...filtered];
        });
      }

      setCheques((prev) => prev.map((c) => updatedMap.get(c.id) || c));

      const actionTitleMap: Record<typeof input.action, string> = {
        deposit: 'خواباندن به بانک',
        pass: 'وصول/پاس کردن',
        endorse: 'خرج چک',
        bounce: 'برگشت چک',
        return: 'استرداد چک',
      };

      void recordUserAuditEvent({
        actionType: 'update',
        module: 'financial_ops',
        entityLabel: `${actionTitleMap[input.action]} (${processedNumbers.length} فقره چک)`,
        details: `شماره چک‌ها: ${processedNumbers.slice(0, 8).join('، ')}${
          processedNumbers.length > 8 ? ' ...' : ''
        } | جمع مبلغ: ${totalProcessedAmount.toLocaleString('fa-IR')}`,
      });
    }

    return {
      successCount: processedNumbers.length,
      skippedCount: skippedReasons.length,
      processedNumbers,
      skippedReasons,
      totalProcessedAmount,
    };
  };

  // خواباندن چک دریافتی به حساب بانکی (انتقال از چک‌های نزد صندوق 10201 به چک‌های در جریان وصول 10202)
  const depositCheque = (id: string, bankAccountId: string, depositDate?: string): boolean => {
    const res = batchOperateCheques({
      chequeIds: [id],
      action: 'deposit',
      bankAccountId,
      date: depositDate,
    });
    return res.successCount > 0;
  };

  // خرج کردن (واگذاری) چک دریافتی به طرف‌حساب دیگر
  const endorseCheque = (id: string, targetContactId: string, endorseDate?: string, extraNotes?: string): boolean => {
    const res = batchOperateCheques({
      chequeIds: [id],
      action: 'endorse',
      targetContactId,
      date: endorseDate,
      reason: extraNotes,
    });
    return res.successCount > 0;
  };

  // وصول/پاس کردن چک به بانک (10102) یا صندوق (10101)
  const passCheque = (id: string, bankAccountId: string, passDate?: string): boolean => {
    const res = batchOperateCheques({
      chequeIds: [id],
      action: 'pass',
      bankAccountId,
      date: passDate,
    });
    return res.successCount > 0;
  };

  // برگشت/واخواست چک به سرفصل دقیق دریافت/صدور اولیه
  const bounceCheque = (id: string, bounceDate?: string, reason?: string): boolean => {
    const res = batchOperateCheques({
      chequeIds: [id],
      action: 'bounce',
      date: bounceDate,
      reason,
    });
    return res.successCount > 0;
  };

  // استرداد لاشه چک به طرف‌حساب با سرفصل دقیق
  const returnCheque = (id: string, returnDate?: string): boolean => {
    const res = batchOperateCheques({
      chequeIds: [id],
      action: 'return',
      date: returnDate,
    });
    return res.successCount > 0;
  };

  // 10b. 3-Stage Cheque Due-Date Notification & Bot Alert Engine
  const chequesRef = useRef<ChequeRecord[]>(cheques);
  const settingsRef = useRef<CompanySettings>(settings);
  useEffect(() => {
    chequesRef.current = cheques;
  }, [cheques]);
  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  const checkAndDispatchChequeAlerts = async (options?: {
    forceSendToBot?: boolean;
    specificChequeId?: string;
    manualTrigger?: boolean;
  }): Promise<{
    checkedCount: number;
    triggeredCount: number;
    botSentCount: number;
    message: string;
  }> => {
    const currentCheques = chequesRef.current;
    const currentSettings = settingsRef.current;
    const today = getCurrentShamsiDate();
    const stages = normalizeChequeAlertStages(currentSettings.botBackup?.chequeAlertStages);
    const botCfg = currentSettings.botBackup;
    const canSendToBot = Boolean(
      botCfg &&
        ((botCfg.telegramEnabled && botCfg.telegramBotToken?.trim() && botCfg.telegramAdminChatIds?.trim()) ||
          (botCfg.baleEnabled && botCfg.baleBotToken?.trim() && botCfg.baleAdminChatIds?.trim()))
    );
    const shouldSendToBot =
      canSendToBot && (options?.forceSendToBot || botCfg?.autoSendChequeAlertsToBot !== false);

    // Single cheque manual reminder
    if (options?.specificChequeId) {
      const target = currentCheques.find((c) => c.id === options.specificChequeId);
      if (!target) {
        return { checkedCount: 0, triggeredCount: 0, botSentCount: 0, message: 'چک مورد نظر یافت نشد.' };
      }
      const alertInfo = getChequeDueAlertInfo(target, today, stages) || {
        stageKey: 'stage1' as const,
        stageNumber: 1 as const,
        stageTitle: 'یادآوری دستی سررسید چک',
        shortLabel: 'یادآور دستی',
        urgency: 'medium' as const,
        daysUntilDue: 0,
        countdownText: `سررسید ${target.dueDate}`,
        thresholdDays: stages[0],
        alreadySent: false,
      };

      const isRec = target.type === 'receive';
      pushCartableNotification({
        category: 'cheque_due',
        title: `${alertInfo.shortLabel} · چک ${isRec ? 'دریافتی' : 'صادره'} ${target.chequeNumber}`,
        body: `${target.contactName} · مبلغ ${Math.round(target.amount).toLocaleString('fa-IR')} ${currentSettings.currency} · سررسید ${target.dueDate} (${alertInfo.countdownText})`,
        targetTab: 'finance',
        targetEntityId: target.id,
      });

      let botSentCount = 0;
      if (canSendToBot) {
        const res = await dispatchChequeDueAlertToBots(
          botCfg,
          target,
          alertInfo,
          currentSettings.companyName,
          currentSettings.currency
        );
        botSentCount = res.filter((r) => r.success).length;
      }

      const nowStr = `${today} ${new Date().toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' })}`;
      setCheques((prev) =>
        prev.map((c) => {
          if (c.id !== target.id) return c;
          const prevStages = c.sentReminderStages || [];
          const nextStages = prevStages.includes(alertInfo.stageKey)
            ? prevStages
            : [...prevStages, alertInfo.stageKey];
          return { ...c, sentReminderStages: nextStages, lastReminderSentAt: nowStr };
        })
      );

      return {
        checkedCount: 1,
        triggeredCount: 1,
        botSentCount,
        message:
          botSentCount > 0
            ? `اعلان سررسید چک ${target.chequeNumber} ثبت و به ${botSentCount} چت ربات ارسال شد.`
            : canSendToBot
            ? `اعلان داخلی چک ${target.chequeNumber} ثبت شد، اما ارسال ربات ناموفق بود (تنظیمات ربات را بررسی کنید).`
            : `اعلان سررسید چک ${target.chequeNumber} در گوشی/سیستم ثبت شد. برای ارسال به ربات، توکن تلگرام/بله را در تنظیمات وارد کنید.`,
      };
    }

    // Batch 3-stage evaluation across all active received + employer-issued cheques
    const evaluated = evaluateChequeDueAlerts(currentCheques, today, stages);
    const targets = options?.forceSendToBot ? evaluated.allAlerts : evaluated.unsentAlerts;

    if (targets.length === 0) {
      return {
        checkedCount: currentCheques.length,
        triggeredCount: 0,
        botSentCount: 0,
        message:
          evaluated.allAlerts.length > 0
            ? `تمام ${evaluated.allAlerts.length} چک نزدیک سررسید قبلاً در مرحله فعلی خود اطلاع‌رسانی شده‌اند.`
            : 'در بازه‌های سه‌مرحله‌ای فعلی هیچ چک سررسید نزدیکی وجود ندارد.',
      };
    }

    let botSentCount = 0;
    const stageUpdates = new Map<string, string>();
    const nowStr = `${today} ${new Date().toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' })}`;

    for (const { cheque, alert } of targets) {
      const isRec = cheque.type === 'receive';
      pushCartableNotification({
        category: 'cheque_due',
        title: `${alert.shortLabel} · چک ${isRec ? 'دریافتی' : 'صادره'} ${cheque.chequeNumber}`,
        body: `${cheque.contactName} (${cheque.bankName}) · ${Math.round(cheque.amount).toLocaleString('fa-IR')} ${currentSettings.currency} · ${alert.countdownText}`,
        targetTab: 'finance',
        targetEntityId: cheque.id,
      });

      if (shouldSendToBot) {
        const res = await dispatchChequeDueAlertToBots(
          botCfg,
          cheque,
          alert,
          currentSettings.companyName,
          currentSettings.currency
        );
        botSentCount += res.filter((r) => r.success).length;
      }

      stageUpdates.set(cheque.id, alert.stageKey);
    }

    if (stageUpdates.size > 0) {
      setCheques((prev) =>
        prev.map((c) => {
          const sentKey = stageUpdates.get(c.id);
          if (!sentKey) return c;
          const prevStages = c.sentReminderStages || [];
          return {
            ...c,
            sentReminderStages: prevStages.includes(sentKey) ? prevStages : [...prevStages, sentKey],
            lastReminderSentAt: nowStr,
          };
        })
      );
    }

    return {
      checkedCount: currentCheques.length,
      triggeredCount: targets.length,
      botSentCount,
      message:
        botSentCount > 0
          ? `${targets.length} هشدار سررسید چک (اعلان سیستم + ${botSentCount} پیام ربات تلگرام/بله) ارسال شد.`
          : `${targets.length} هشدار سررسید چک روی اعلان سیستم و گوشی ثبت شد${
              !canSendToBot ? ' (برای ارسال به ربات، توکن تلگرام/بله را در تنظیمات فعال کنید).' : '.'
            }`,
    };
  };

  // Automatic 3-stage cheque due-date watcher (checks shortly after load & every 30 min)
  const chequeAlertInitRef = useRef(false);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (!chequeAlertInitRef.current) {
        chequeAlertInitRef.current = true;
        void checkAndDispatchChequeAlerts({ manualTrigger: false });
      }
    }, 2500);

    const interval = window.setInterval(() => {
      void checkAndDispatchChequeAlerts({ manualTrigger: false });
    }, 30 * 60 * 1000);

    return () => {
      window.clearTimeout(timer);
      window.clearInterval(interval);
    };
  }, []);

  // 11. Ready Financial Transactions (Receipt, Payment, Transfer)
  const addFinancialTransaction = (
    txData: Omit<FinancialTransaction, 'id' | 'transactionNumber' | 'createdAt'> & { transactionNumber?: number }
  ): FinancialTransaction => {
    const newTxNumber =
      txData.transactionNumber ||
      getNextSequenceNumber(financialTransactions, {
        getNumber: (t) => t.transactionNumber,
        getDate: (t) => t.date,
        activeFiscalYear: settings.financialYear,
        continueAcrossYears: false,
      });
    const txId = `ftx-${Date.now()}`;

    const createdTx: FinancialTransaction = {
      ...txData,
      id: txId,
      transactionNumber: newTxNumber,
      createdAt: getCurrentShamsiDate(),
    };

    // Auto generate voucher for ready financial transaction
    if (settings.autoGenerateVouchers) {
      const nextVoucherNo = getNextSequenceNumber(vouchers, {
        getNumber: (v) => v.voucherNumber,
        getDate: (v) => v.date,
        activeFiscalYear: settings.financialYear,
        continueAcrossYears: false,
      });

      if (createdTx.type === 'receipt') {
        // دریافت وجه: بدهکار صندوق/بانک مقصد | بستانکار طرف‌حساب (تفکیک مشتری ۱۰۳۰۱ / تامین‌کننده ۳۰۱۰۱)
        const destAccountCode = createdTx.paymentMethod === 'cash' ? '10101' : createdTx.paymentMethod === 'pos' ? '10104' : '10102';
        const destAccountTitle = createdTx.paymentMethod === 'cash' ? 'صندوق‌ها' : createdTx.paymentMethod === 'pos' ? 'دستگاه‌های کارتخوان (POS)' : 'حساب‌های بانکی ریالی';
        const partyContact = createdTx.contactId ? contacts.find((c) => c.id === createdTx.contactId) : undefined;
        const partyCode = partyContact?.type === 'supplier' ? '30101' : '10301';
        const partyTitle = partyCode === '30101' ? 'حساب‌های پرداختنی تجاری (تامین‌کنندگان)' : 'حساب‌های دریافتنی تجاری (مشتریان)';

        const autoVch: JournalVoucher = {
          id: `vch-tx-rec-${Date.now()}`,
          voucherNumber: nextVoucherNo,
          date: createdTx.date || getCurrentShamsiDate(),
          gregorianDate: new Date().toISOString().split('T')[0],
          description: `دریافت وجه (شماره ${createdTx.transactionNumber}) - ${createdTx.title}: ${createdTx.description}`,
          items: [
            {
              id: `vi-tx-rec-deb-${Date.now()}`,
              accountCode: destAccountCode,
              accountTitle: destAccountTitle,
              tafsiliId: createdTx.destinationAccountId,
              tafsiliTitle: createdTx.destinationAccountTitle || 'حساب دریافت',
              description: `واریز وجه از ${createdTx.contactName || 'مشتری'}${createdTx.trackingNumber ? ' (پیگیری: ' + createdTx.trackingNumber + ')' : ''}`,
              debit: createdTx.amount,
              credit: 0,
            },
            {
              id: `vi-tx-rec-crd-${Date.now()}`,
              accountCode: partyCode,
              accountTitle: partyTitle,
              tafsiliId: createdTx.contactId,
              tafsiliTitle: createdTx.contactName || 'طرف‌حساب',
              contactId: createdTx.contactId,
              description: createdTx.description || `تسویه حساب بابت دریافت وجه`,
              debit: 0,
              credit: createdTx.amount,
            },
          ],
          totalDebit: createdTx.amount,
          totalCredit: createdTx.amount,
          type: 'receipt',
          status: 'permanent',
          isAutoGenerated: true,
          sourceType: 'receipt',
          sourceId: txId,
          createdAt: getCurrentShamsiDate(),
        };

        createdTx.voucherId = autoVch.id;
        setVouchers((prev) => [autoVch, ...prev]);
      } else if (createdTx.type === 'payment') {
        // پرداخت وجه: بدهکار طرف‌حساب (تفکیک مشتری ۱۰۳۰۱ / تامین‌کننده ۳۰۱۰۱) | بستانکار بانک/صندوق/کارتخوان مبدا
        const srcAccountCode = createdTx.paymentMethod === 'cash' ? '10101' : createdTx.paymentMethod === 'pos' ? '10104' : '10102';
        const srcAccountTitle = createdTx.paymentMethod === 'cash' ? 'صندوق‌ها' : createdTx.paymentMethod === 'pos' ? 'دستگاه‌های کارتخوان (POS)' : 'حساب‌های بانکی ریالی';
        const partyContact = createdTx.contactId ? contacts.find((c) => c.id === createdTx.contactId) : undefined;
        const partyCode = partyContact?.type === 'customer' ? '10301' : '30101';
        const partyTitle = partyCode === '10301' ? 'حساب‌های دریافتنی تجاری (مشتریان)' : 'حساب‌های پرداختنی تجاری (تامین‌کنندگان)';

        const autoVch: JournalVoucher = {
          id: `vch-tx-pay-${Date.now()}`,
          voucherNumber: nextVoucherNo,
          date: createdTx.date || getCurrentShamsiDate(),
          gregorianDate: new Date().toISOString().split('T')[0],
          description: `پرداخت وجه (شماره ${createdTx.transactionNumber}) - ${createdTx.title}: ${createdTx.description}`,
          items: [
            {
              id: `vi-tx-pay-deb-${Date.now()}`,
              accountCode: partyCode,
              accountTitle: partyTitle,
              tafsiliId: createdTx.contactId,
              tafsiliTitle: createdTx.contactName || 'طرف‌حساب',
              contactId: createdTx.contactId,
              description: createdTx.description || `پرداخت به طرف‌حساب`,
              debit: createdTx.amount,
              credit: 0,
            },
            {
              id: `vi-tx-pay-crd-${Date.now()}`,
              accountCode: srcAccountCode,
              accountTitle: srcAccountTitle,
              tafsiliId: createdTx.sourceAccountId,
              tafsiliTitle: createdTx.sourceAccountTitle || 'حساب پرداخت',
              description: `پرداخت به ${createdTx.contactName || 'طرف‌حساب'}${createdTx.trackingNumber ? ' (پیگیری: ' + createdTx.trackingNumber + ')' : ''}`,
              debit: 0,
              credit: createdTx.amount,
            },
          ],
          totalDebit: createdTx.amount,
          totalCredit: createdTx.amount,
          type: 'payment',
          status: 'permanent',
          isAutoGenerated: true,
          sourceType: 'payment',
          sourceId: txId,
          createdAt: getCurrentShamsiDate(),
        };

        createdTx.voucherId = autoVch.id;
        setVouchers((prev) => [autoVch, ...prev]);
      } else if (createdTx.type === 'transfer') {
        // انتقال داخلی: بدهکار حساب مقصد | بستانکار حساب مبدا (تفکیک دقیق صندوق ۱۰۱۰۱ / کارتخوان ۱۰۱۰۴ / بانک ۱۰۱۰۲)
        const destAcc = bankAccounts.find((b) => b.id === createdTx.destinationAccountId);
        const srcAcc = bankAccounts.find((b) => b.id === createdTx.sourceAccountId);
        const resolveTreasuryAccount = (acc?: BankAccount) => {
          if (acc?.type === 'cash') return { code: '10101', title: 'صندوق‌ها' };
          if (acc?.type === 'pos') return { code: '10104', title: 'دستگاه‌های کارتخوان (POS)' };
          return { code: '10102', title: 'حساب‌های بانکی ریالی' };
        };
        const destGl = resolveTreasuryAccount(destAcc);
        const srcGl = resolveTreasuryAccount(srcAcc);

        const autoVch: JournalVoucher = {
          id: `vch-tx-trf-${Date.now()}`,
          voucherNumber: nextVoucherNo,
          date: createdTx.date || getCurrentShamsiDate(),
          gregorianDate: new Date().toISOString().split('T')[0],
          description: `انتقال داخلی وجه: از ${createdTx.sourceAccountTitle} به ${createdTx.destinationAccountTitle}`,
          items: [
            {
              id: `vi-tx-trf-deb-${Date.now()}`,
              accountCode: destGl.code,
              accountTitle: destGl.title,
              tafsiliId: createdTx.destinationAccountId,
              tafsiliTitle: createdTx.destinationAccountTitle || 'حساب مقصد',
              description: `واریز انتقالی از ${createdTx.sourceAccountTitle}${createdTx.trackingNumber ? ' (پیگیری: ' + createdTx.trackingNumber + ')' : ''}`,
              debit: createdTx.amount,
              credit: 0,
            },
            {
              id: `vi-tx-trf-crd-${Date.now()}`,
              accountCode: srcGl.code,
              accountTitle: srcGl.title,
              tafsiliId: createdTx.sourceAccountId,
              tafsiliTitle: createdTx.sourceAccountTitle || 'حساب مبدا',
              description: `برداشت بابت انتقال به ${createdTx.destinationAccountTitle}`,
              debit: 0,
              credit: createdTx.amount,
            },
          ],
          totalDebit: createdTx.amount,
          totalCredit: createdTx.amount,
          type: 'transfer',
          status: 'permanent',
          isAutoGenerated: true,
          sourceType: 'transfer',
          sourceId: txId,
          createdAt: getCurrentShamsiDate(),
        };

        createdTx.voucherId = autoVch.id;
        setVouchers((prev) => [autoVch, ...prev]);
      }
    }

    setFinancialTransactions((prev) => [createdTx, ...prev]);
    return createdTx;
  };

  const deleteFinancialTransaction = (id: string) => {
    const tx = financialTransactions.find((t) => t.id === id);
    if (!tx) return false;
    if (tx.voucherId) {
      setVouchers((prev) => prev.filter((v) => v.id !== tx.voucherId));
    }
    setFinancialTransactions((prev) => prev.filter((t) => t.id !== id));
    return true;
  };

  // 11.5 Management Payment Approval Cartable (کارتابل تایید مدیریت برای پرداخت‌ها)
  const submitPaymentForApproval = (input: {
    date: string;
    amount: number;
    title: string;
    description?: string;
    contactId?: string;
    contactName?: string;
    sourceAccountId?: string;
    sourceAccountTitle?: string;
    paymentMethod?: 'bank' | 'cash' | 'pos';
    trackingNumber?: string;
    requestedBy?: string;
  }): PaymentApprovalRequest => {
    const requestNumber = getNextSequenceNumber(paymentApprovals, {
      getNumber: (p) => p.requestNumber,
      getDate: (p) => p.date,
      activeFiscalYear: settings.financialYear,
      continueAcrossYears: false,
    });
    const reqId = `payreq-${Date.now()}-${Math.random().toString(36).substring(2, 5)}`;
    const nowTime = new Date().toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' });

    const createdReq: PaymentApprovalRequest = {
      id: reqId,
      requestNumber,
      date: input.date || getCurrentShamsiDate(),
      amount: Number(input.amount) || 0,
      title: input.title || 'پرداخت وجه به طرف‌حساب',
      description:
        input.description ||
        `درخواست پرداخت وجه به ${input.contactName || 'طرف‌حساب'} از ${input.sourceAccountTitle || 'حساب مالی'}`,
      contactId: input.contactId,
      contactName: input.contactName,
      sourceAccountId: input.sourceAccountId,
      sourceAccountTitle: input.sourceAccountTitle,
      paymentMethod: input.paymentMethod || 'bank',
      trackingNumber: input.trackingNumber,
      requestedBy: input.requestedBy?.trim() || 'حسابدار سیستم',
      requestedAt: nowTime,
      status: 'pending_manager',
      createdAt: getCurrentShamsiDate(),
    };

    knownCartableSignaturesRef.current.approvalStatuses.set(createdReq.id, createdReq.status);
    setPaymentApprovals((prev) => [createdReq, ...prev]);

    pushCartableNotification({
      category: 'payment_approval',
      title: `درخواست تایید پرداخت جدید #${createdReq.requestNumber}`,
      body: `پرداخت به ${createdReq.contactName || 'طرف‌حساب'} • مبلغ ${createdReq.amount.toLocaleString('fa-IR')} ${settings.currency} (ثبت‌کننده: ${createdReq.requestedBy})`,
      targetTab: 'finance',
      targetEntityId: createdReq.id,
    });

    return createdReq;
  };

  const approvePaymentRequest = (
    id: string,
    options?: {
      reviewedBy?: string;
      reviewNotes?: string;
      sourceAccountId?: string;
      trackingNumber?: string;
    }
  ): { success: boolean; message: string; transaction?: FinancialTransaction } => {
    if (!checkInMemoryPermission('canApprovePayments')) {
      return { success: false, message: 'شما مجوز تایید نهایی پرداخت‌ها را ندارید.' };
    }
    const req = paymentApprovals.find((p) => p.id === id);
    if (!req) return { success: false, message: 'درخواست پرداخت در کارتابل یافت نشد.' };
    if (req.status === 'approved') {
      return { success: false, message: 'این درخواست قبلاً توسط مدیریت تایید نهایی و ثبت شده است.' };
    }
    if (req.status === 'rejected') {
      return { success: false, message: 'این درخواست قبلاً رد شده است.' };
    }

    const chosenBank =
      (options?.sourceAccountId ? bankAccounts.find((b) => b.id === options.sourceAccountId) : undefined) ||
      (req.sourceAccountId ? bankAccounts.find((b) => b.id === req.sourceAccountId) : undefined);

    const sourceAccountId = chosenBank?.id || req.sourceAccountId;
    const sourceAccountTitle = chosenBank?.title || req.sourceAccountTitle || 'حساب پرداخت';
    const trackingNumber =
      options?.trackingNumber !== undefined ? options.trackingNumber : req.trackingNumber;
    const reviewedBy = options?.reviewedBy?.trim() || 'مدیریت';

    const createdTx = addFinancialTransaction({
      type: 'payment',
      date: req.date || getCurrentShamsiDate(),
      amount: req.amount,
      title: req.title,
      description: `${req.description}${options?.reviewNotes ? ` (تایید مدیریت: ${options.reviewNotes})` : ''}`,
      contactId: req.contactId,
      contactName: req.contactName,
      sourceAccountId,
      sourceAccountTitle,
      paymentMethod: req.paymentMethod || 'bank',
      trackingNumber,
      approvalRequestId: req.id,
      approvedBy: reviewedBy,
    });

    const reviewedAt = `${getCurrentShamsiDate()} • ${new Date().toLocaleTimeString('fa-IR', {
      hour: '2-digit',
      minute: '2-digit',
    })}`;

    knownCartableSignaturesRef.current.approvalStatuses.set(req.id, 'approved');
    setPaymentApprovals((prev) =>
      prev.map((p) =>
        p.id === req.id
          ? {
              ...p,
              status: 'approved',
              sourceAccountId,
              sourceAccountTitle,
              trackingNumber,
              reviewedBy,
              reviewedAt,
              reviewNotes: options?.reviewNotes?.trim() || p.reviewNotes,
              finalTransactionId: createdTx.id,
              finalTransactionNumber: createdTx.transactionNumber,
              finalVoucherId: createdTx.voucherId,
            }
          : p
      )
    );

    pushCartableNotification({
      category: 'payment_approval',
      title: `تایید نهایی و ثبت پرداخت #${req.requestNumber}`,
      body: `مبلغ ${req.amount.toLocaleString('fa-IR')} ${settings.currency} به ${req.contactName || 'طرف‌حساب'} تایید و تراکنش #${createdTx.transactionNumber} ثبت شد.`,
      targetTab: 'finance',
      targetEntityId: req.id,
    });

    void recordUserAuditEvent({
      actionType: 'approve',
      module: 'financial_ops',
      entityLabel: `تایید نهایی پرداخت #${req.requestNumber}`,
      details: `مبلغ ${req.amount.toLocaleString('fa-IR')} به ${req.contactName || '-'} | تراکنش #${createdTx.transactionNumber}`,
    });

    return {
      success: true,
      message: `پرداخت #${req.requestNumber} تایید نهایی شد و تراکنش #${createdTx.transactionNumber} به همراه سند دوبل ثبت گردید.`,
      transaction: createdTx,
    };
  };

  const rejectPaymentRequest = (
    id: string,
    reason?: string,
    reviewedBy?: string
  ): { success: boolean; message: string } => {
    if (!checkInMemoryPermission('canApprovePayments')) {
      return { success: false, message: 'شما مجوز رد درخواست پرداخت را ندارید.' };
    }
    const req = paymentApprovals.find((p) => p.id === id);
    if (!req) return { success: false, message: 'درخواست پرداخت یافت نشد.' };
    if (req.status !== 'pending_manager') {
      return { success: false, message: 'تنها درخواست‌های در انتظار تایید قابل رد شدن هستند.' };
    }

    const reviewedAt = `${getCurrentShamsiDate()} • ${new Date().toLocaleTimeString('fa-IR', {
      hour: '2-digit',
      minute: '2-digit',
    })}`;

    knownCartableSignaturesRef.current.approvalStatuses.set(req.id, 'rejected');
    void recordUserAuditEvent({
      actionType: 'reject',
      module: 'financial_ops',
      entityLabel: `رد درخواست پرداخت #${req.requestNumber}`,
      details: `مبلغ ${req.amount.toLocaleString('fa-IR')} | علت: ${reason || '-'}`,
    });
    setPaymentApprovals((prev) =>
      prev.map((p) =>
        p.id === req.id
          ? {
              ...p,
              status: 'rejected',
              reviewedBy: reviewedBy?.trim() || 'مدیریت',
              reviewedAt,
              reviewNotes: reason?.trim() || 'رد شده توسط مدیریت',
            }
          : p
      )
    );

    pushCartableNotification({
      category: 'payment_approval',
      title: `رد درخواست پرداخت #${req.requestNumber}`,
      body: `پرداخت به ${req.contactName || 'طرف‌حساب'}${reason?.trim() ? ` • علت: ${reason.trim()}` : ''}`,
      targetTab: 'finance',
      targetEntityId: req.id,
    });

    return { success: true, message: `درخواست پرداخت #${req.requestNumber} رد شد.` };
  };

  const deletePaymentApproval = (id: string): boolean => {
    const req = paymentApprovals.find((p) => p.id === id);
    if (!req) return false;
    setPaymentApprovals((prev) => prev.filter((p) => p.id !== id));
    return true;
  };

  // Sync snapshots to storage
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.BACKUPS, JSON.stringify(autoBackupSnapshots));
    } catch (e) {
      console.error('Error saving backup snapshots', e);
    }
  }, [autoBackupSnapshots]);

  const createBackupSnapshot = (reason: string = 'پشتیبان خودکار'): BackupSnapshot => {
    const data = {
      settings,
      chartOfAccounts,
      contacts,
      bankAccounts,
      productCategories,
      products,
      invoices,
      vouchers,
      expenses,
      financialYears,
      cheques,
      financialTransactions,
      warehouses,
      fabricLabels,
      dispatchOrders,
      paymentApprovals,
      exportDate: new Date().toISOString(),
      shamsiDate: getCurrentShamsiDate(),
      version: '1.0.0',
    };

    const payload = JSON.stringify(data, null, 2);
    const now = new Date();
    const shamsiTime = now.toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const formattedDate = getCurrentShamsiDate();

    const snapshot: BackupSnapshot = {
      id: `snap-${Date.now()}`,
      timestamp: Date.now(),
      shamsiDate: formattedDate,
      shamsiTime,
      reason,
      sizeBytes: new Blob([payload]).size,
      counts: {
        invoices: invoices.length,
        vouchers: vouchers.length,
        accounts: chartOfAccounts.length,
        contacts: contacts.length,
        products: products.length,
        expenses: expenses.length,
        banks: bankAccounts.length,
      },
      payload,
    };

    setAutoBackupSnapshots((prev) => [snapshot, ...prev.slice(0, 14)]);
    const timeStr = `${formattedDate} - ${shamsiTime}`;
    setLastBackupTime(timeStr);
    try {
      localStorage.setItem(STORAGE_KEYS.LAST_BACKUP, timeStr);
    } catch {}

    return snapshot;
  };

  // Dispatch backup to bots (Telegram / Bale)
  const triggerBotBackupNow = async (): Promise<BotSendResult[]> => {
    const config = settings.botBackup;
    if (!config) return [];

    const payload = generatePostgresSqlDump({
      settings,
      chartOfAccounts,
      contacts,
      bankAccounts,
      productCategories,
      products,
      invoices,
      vouchers,
      expenses,
      financialYears,
      cheques,
      financialTransactions,
      warehouses,
      fabricLabels,
      consumedBarcodes,
      dispatchOrders,
      paymentApprovals,
      exportDate: new Date().toISOString(),
      shamsiDate: getCurrentShamsiDate(),
      version: dbEngineInfo.version || 1,
    });
    const results = await dispatchBackupToAllAdmins(
      {
        enabled: config.enabled,
        intervalHours: config.intervalHours || 6,
        telegramEnabled: config.telegramEnabled,
        telegramBotToken: config.telegramBotToken,
        telegramAdminChatIds: config.telegramAdminChatIds,
        baleEnabled: config.baleEnabled,
        baleBotToken: config.baleBotToken,
        baleAdminChatIds: config.baleAdminChatIds,
      },
      payload,
      settings.companyName || 'حسابداری مِه'
    );

    // Update lastSentTimestamp in settings
    setSettings((prev) => ({
      ...prev,
      botBackup: {
        ...(prev.botBackup || config),
        lastSentTimestamp: Date.now(),
      },
    }));

    void refreshServerDiagnostics();
    return results;
  };

  // Hourly check for auto bot backup dispatch
  useEffect(() => {
    if (!settings.botBackup?.enabled) return;

    const checkAndSend = async () => {
      const botCfg = settings.botBackup;
      if (!botCfg || !botCfg.enabled) return;

      const intervalMs = (botCfg.intervalHours || 6) * 60 * 60 * 1000;
      const lastSent = botCfg.lastSentTimestamp || 0;
      const now = Date.now();

      if (now - lastSent >= intervalMs) {
        await triggerBotBackupNow();
      }
    };

    // Check on startup after 10s, then every 5 minutes
    const initialTimer = setTimeout(checkAndSend, 10000);
    const intervalTimer = setInterval(checkAndSend, 5 * 60 * 1000);

    return () => {
      clearTimeout(initialTimer);
      clearInterval(intervalTimer);
    };
  }, [settings.botBackup]);

  // Automatic Backup on Close / Unload / Page Hide
  useEffect(() => {
    const handleBeforeUnload = () => {
      try {
        const data = {
          settings,
          chartOfAccounts,
          contacts,
          bankAccounts,
          productCategories,
          products,
          invoices,
          vouchers,
          expenses,
          financialYears,
          cheques,
          financialTransactions,
          exportDate: new Date().toISOString(),
          shamsiDate: getCurrentShamsiDate(),
          version: '1.0.0',
        };

        const payload = JSON.stringify(data, null, 2);
        const now = new Date();
        const shamsiTime = now.toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        const formattedDate = getCurrentShamsiDate();

        const snapshot: BackupSnapshot = {
          id: `snap-${Date.now()}`,
          timestamp: Date.now(),
          shamsiDate: formattedDate,
          shamsiTime,
          reason: 'پشتیبان خودکار هنگام خروج از سامانه',
          sizeBytes: new Blob([payload]).size,
          counts: {
            invoices: invoices.length,
            vouchers: vouchers.length,
            accounts: chartOfAccounts.length,
            contacts: contacts.length,
            products: products.length,
            expenses: expenses.length,
            banks: bankAccounts.length,
          },
          payload,
        };

        const existingStr = localStorage.getItem(STORAGE_KEYS.BACKUPS);
        const existing: BackupSnapshot[] = existingStr ? JSON.parse(existingStr) : [];
        const updated = [snapshot, ...existing.slice(0, 14)];
        localStorage.setItem(STORAGE_KEYS.BACKUPS, JSON.stringify(updated));
        localStorage.setItem(STORAGE_KEYS.LAST_BACKUP, `${formattedDate} - ${shamsiTime}`);
      } catch (err) {
        console.error('Error during auto-backup on close', err);
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    window.addEventListener('pagehide', handleBeforeUnload);

    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      window.removeEventListener('pagehide', handleBeforeUnload);
    };
  }, [settings, chartOfAccounts, contacts, bankAccounts, productCategories, products, invoices, vouchers, expenses]);

  const restoreSnapshot = (snapshotId: string): boolean => {
    const found = autoBackupSnapshots.find((s) => s.id === snapshotId);
    if (!found) return false;
    return importDatabaseJSON(found.payload);
  };

  const deleteSnapshot = (snapshotId: string) => {
    setAutoBackupSnapshots((prev) => prev.filter((s) => s.id !== snapshotId));
  };

  const clearAllSnapshots = () => {
    setAutoBackupSnapshots([]);
    try {
      localStorage.removeItem(STORAGE_KEYS.BACKUPS);
    } catch {}
  };

  const exportSnapshotSQL = (snapshot: BackupSnapshot) => {
    try {
      const parsed = JSON.parse(snapshot.payload);
      const sqlDump = generatePostgresSqlDump({
        ...parsed,
        shamsiDate: snapshot.shamsiDate,
        exportDate: parsed.exportDate || new Date(snapshot.timestamp || Date.now()).toISOString(),
      });
      const blob = new Blob([sqlDump], { type: 'application/sql;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const downloadAnchor = document.createElement('a');
      downloadAnchor.setAttribute('href', url);
      downloadAnchor.setAttribute(
        'download',
        `Hesabdari_Meh_PG_${snapshot.shamsiDate.replace(/\//g, '-')}_${snapshot.shamsiTime.replace(/:/g, '-')}.sql`
      );
      document.body.appendChild(downloadAnchor);
      downloadAnchor.click();
      downloadAnchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      // ignore malformed snapshot
    }
  };

  const exportSnapshotJSON = (snapshot: BackupSnapshot) => {
    exportSnapshotSQL(snapshot);
  };

  const createNewFinancialYear = (year: string, title?: string, startDate?: string, endDate?: string): FinancialYearInfo => {
    const existing = financialYears.find((y) => y.year === year);
    if (existing) {
      if (!settings.financialYear) {
        setSettings((prev) => ({ ...prev, financialYear: year }));
      }
      return existing;
    }

    const newYearInfo: FinancialYearInfo = {
      year,
      title: title || `سال مالی ${year}`,
      startDate: startDate || `${year}/01/01`,
      endDate: endDate || `${year}/12/29`,
      isClosed: false,
      notes: `سال مالی ایجاد شده در سامانه`,
    };

    setFinancialYears((prev) => [newYearInfo, ...prev]);
    if (!settings.financialYear) {
      setSettings((prev) => ({ ...prev, financialYear: year }));
    }
    return newYearInfo;
  };

  const switchFinancialYear = (year: string) => {
    setSettings((prev) => ({ ...prev, financialYear: year }));
  };

  const closeFinancialYear = (
    yearToClose: string,
    newYear: string
  ): { success: boolean; message: string; summary?: FinancialYearClosingSummary } => {
    const cleanNewYear = String(newYear || '').trim();
    const currentDate = getCurrentShamsiDate();

    const result = executeYearEndClosing({
      yearToClose,
      newYear: cleanNewYear,
      closingDate: currentDate,
      chartOfAccounts,
      vouchers,
      invoices,
      expenses,
      products,
      bankAccounts,
      contacts,
      cheques,
      financialTransactions,
      fabricLabels,
      dispatchOrders,
      consumedBarcodes,
    });

    if (!result.success) {
      return {
        success: false,
        message: result.error || 'خطا در اجرای عملیات بستن سال مالی.',
      };
    }

    // Automatic backup before transitioning to the new financial year
    createBackupSnapshot(`پشتیبان خودکار قبل از بستن سال مالی ${yearToClose}`);

    // Lock closed-year sold barcodes permanently in consumedBarcodes
    setConsumedBarcodes(result.updatedConsumedBarcodes);

    // Archive closed year and register/activate the new financial year
    setFinancialYears((prev) => {
      const hasClosedYear = prev.some((y) => y.year === yearToClose);
      const updated = hasClosedYear
        ? prev.map((y) =>
            y.year === yearToClose
              ? {
                  ...y,
                  isClosed: true,
                  closedAt: currentDate,
                  closingVoucherId: result.closingVoucher.id,
                  closingVoucherNumber: result.closingVoucher.voucherNumber,
                  nextYear: cleanNewYear,
                  closingSummary: result.closingSummary,
                  archiveSnapshot: result.archiveSnapshot,
                }
              : y
          )
        : [
            ...prev,
            {
              year: yearToClose,
              title: `سال مالی ${yearToClose} (بسته‌شده)`,
              startDate: `${yearToClose}/01/01`,
              endDate: `${yearToClose}/12/29`,
              isClosed: true,
              closedAt: currentDate,
              closingVoucherId: result.closingVoucher.id,
              closingVoucherNumber: result.closingVoucher.voucherNumber,
              nextYear: cleanNewYear,
              closingSummary: result.closingSummary,
              archiveSnapshot: result.archiveSnapshot,
            },
          ];

      const existsNew = updated.some((y) => y.year === cleanNewYear);
      if (existsNew) {
        return updated.map((y) =>
          y.year === cleanNewYear
            ? {
                ...y,
                isClosed: false,
                openingVoucherId: result.openingVoucher.id,
                openingVoucherNumber: result.openingVoucher.voucherNumber,
                notes: `افتتاح‌شده با انتقال قطعی مانده‌ها و ${result.nextYearFabricLabels.length} بارکد موجود از سال ${yearToClose}`,
              }
            : y
        );
      }

      return [
        {
          year: cleanNewYear,
          title: `سال مالی ${cleanNewYear} (جاری)`,
          startDate: `${cleanNewYear}/01/01`,
          endDate: `${cleanNewYear}/12/29`,
          isClosed: false,
          openingVoucherId: result.openingVoucher.id,
          openingVoucherNumber: result.openingVoucher.voucherNumber,
          notes: `ایجاد شده بر اساس بستن سال مالی ${yearToClose} (${result.nextYearFabricLabels.length} بارکد موجود منتقل شد)`,
        },
        ...updated,
      ];
    });

    // Transition active operational ledgers to the new financial year cleanly
    setVouchers(result.nextYearVouchers);
    setInvoices([]);
    setExpenses([]);
    setFinancialTransactions([]);
    setDispatchOrders([]);
    setBankAccounts(result.nextYearBankAccounts);
    setContacts(result.nextYearContacts);
    setProducts(result.nextYearProducts);
    setCheques(result.nextYearCheques);
    // Transfer ONLY in-stock fabric barcodes to the new year (sold ones remain archived & locked)
    setFabricLabels(result.nextYearFabricLabels);
    // Clear prior-year warehouse receipts & transfers so they are never double-counted with opening labels
    setWarehouseReceipts([]);
    setWarehouseTransfers([]);
    persistWarehouseOps([], []);

    // Activate new year in settings
    setSettings((prev) => ({
      ...prev,
      financialYear: cleanNewYear,
    }));

    return {
      success: true,
      message: `سال مالی ${yearToClose} طبق استانداردهای حسابداری ایران بسته شد، سند افتتاحیه سال ${cleanNewYear} صادر گردید و ${result.nextYearFabricLabels.length} بارکد موجود در انبار (${result.closingSummary.transferredBarcodesKg} کیلوگرم) به سال جدید منتقل شد.`,
      summary: result.closingSummary,
    };
  };

  // Partner Transactions: Deposit or Withdrawal
  const recordPartnerTransaction = (
    partnerId: string,
    type: 'deposit' | 'withdrawal',
    amount: number,
    bankAccountId: string,
    description: string,
    date?: string
  ): JournalVoucher => {
    const partner = contacts.find((c) => c.id === partnerId);
    const bank = bankAccounts.find((b) => b.id === bankAccountId);
    const partnerName = partner ? partner.name : 'شریک';
    const bankTitle = bank ? bank.title : 'بانک ریالی';
    const treasuryCode = bank?.type === 'cash' ? '10101' : bank?.type === 'pos' ? '10104' : '10102';
    const treasuryTitle =
      bank?.type === 'cash'
        ? 'صندوق‌ها'
        : bank?.type === 'pos'
        ? 'دستگاه‌های کارتخوان (POS)'
        : 'حساب‌های بانکی ریالی';
    const docDate = date || getCurrentShamsiDate();

    let items: VoucherItem[] = [];

    if (type === 'deposit') {
      // شریک پول واریز کرده به شرکت (بانک/صندوق/POS بدهکار، جاری شرکا بستانکار)
      items = [
        {
          id: `pt-${Date.now()}-1`,
          accountCode: treasuryCode,
          accountTitle: treasuryTitle,
          tafsiliId: bankAccountId,
          tafsiliTitle: bankTitle,
          debit: amount,
          credit: 0,
          description: `واریز به ${bankTitle} توسط شریک: ${partnerName}`,
          contactId: partnerId,
        },
        {
          id: `pt-${Date.now()}-2`,
          accountCode: '40303',
          accountTitle: 'واریز و آورده شرکا (جاری شرکا)',
          tafsiliId: partnerId,
          tafsiliTitle: partnerName,
          debit: 0,
          credit: amount,
          description: `${description || `واریز و آورده نقدی شریک (${partnerName})`}`,
          contactId: partnerId,
        },
      ];
    } else {
      // شریک پول برداشت کرده از شرکت (جاری شرکا بدهکار، بانک/صندوق/POS بستانکار)
      items = [
        {
          id: `pt-${Date.now()}-1`,
          accountCode: '40302',
          accountTitle: 'برداشت‌های جاری شرکا',
          tafsiliId: partnerId,
          tafsiliTitle: partnerName,
          debit: amount,
          credit: 0,
          description: `${description || `برداشت نقدی از حساب توسط شریک (${partnerName})`}`,
          contactId: partnerId,
        },
        {
          id: `pt-${Date.now()}-2`,
          accountCode: treasuryCode,
          accountTitle: treasuryTitle,
          tafsiliId: bankAccountId,
          tafsiliTitle: bankTitle,
          debit: 0,
          credit: amount,
          description: `پرداخت از ${bankTitle} بابت برداشت جاری شریک: ${partnerName}`,
          contactId: partnerId,
        },
      ];
    }

    const voucher = addVoucher({
      date: docDate,
      referenceNumber: `PRT-${Date.now().toString().slice(-6)}`,
      description: `سند ${type === 'deposit' ? 'واریز و آورده' : 'برداشت نقدی'} جاری شرکا - ${partnerName}`,
      type: 'manual',
      items,
      totalDebit: amount,
      totalCredit: amount,
    });

    return voucher;
  };

  const runSampleAccountingScenario = async () => {
    createBackupSnapshot('پیش از اجرای چرخه کامل نمونه حسابداری');

    setSettings(defaultCompanySettings);
    setChartOfAccounts(defaultChartOfAccounts);
    setContacts(defaultContacts);
    setBankAccounts(defaultBankAccounts);
    setProductCategories(defaultProductCategories);
    setProducts(defaultProducts);
    setInvoices(defaultInvoices);
    setVouchers(defaultJournalVouchers);
    setExpenses(defaultExpenses);
    setFinancialYears(defaultFinancialYears);
    setCheques(defaultCheques);
    setFinancialTransactions(defaultFinancialTransactions);
    setWarehouses([
      {
        id: 'wh-main',
        code: 'WH-01',
        name: 'انبار مرکزی',
        parentId: null,
        isActive: true,
        description: 'انبار اصلی نگهداری طاقه و کامپکت پارچه',
        createdAt: getCurrentShamsiDate(),
      },
    ]);
    setFabricLabels([]);
    setConsumedBarcodes([]);
    setDispatchOrders([]);
    setPaymentApprovals([]);

    try {
      const payload = {
        settings: defaultCompanySettings,
        accounts: defaultChartOfAccounts,
        contacts: defaultContacts,
        bankAccounts: defaultBankAccounts,
        categories: defaultProductCategories,
        products: defaultProducts,
        invoices: defaultInvoices,
        vouchers: defaultJournalVouchers,
        expenses: defaultExpenses,
        financialYears: defaultFinancialYears,
        cheques: defaultCheques,
        financialTransactions: defaultFinancialTransactions,
        warehouses: [
          {
            id: 'wh-main',
            code: 'WH-01',
            name: 'انبار مرکزی',
            parentId: null,
            isActive: true,
            description: 'انبار اصلی نگهداری طاقه و کامپکت پارچه',
            createdAt: getCurrentShamsiDate(),
          },
        ],
        fabricLabels: [],
        dispatchOrders: [],
        paymentApprovals: [],
        backups: autoBackupSnapshots,
        forceReplace: true,
        clientTimestamp: new Date().toISOString(),
        senderClientId: clientIdRef.current,
      };
      const res = await fetch(getApiUrl('/api/data'), {
        method: 'POST',
        headers: getAuthHeaders({
          'Content-Type': 'application/json',
          'X-Client-Id': clientIdRef.current,
        }),
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        const resData = await res.json();
        serverVersionRef.current = Number(resData.version || serverVersionRef.current);
        lastSyncedSnapshotRef.current = buildSyncSnapshot(resData.data || payload);
        setServerSyncStatus('synced');
        setLastServerSyncTime(new Date().toLocaleTimeString('fa-IR'));
        void refreshServerDiagnostics();
      }
    } catch (err) {
      console.error('Failed to sync sample scenario on server:', err);
    }
  };

  const clearAllDataToZero = async () => {
    createBackupSnapshot('پیش از صفر کردن دیتابیس (شروع از صفر)');

    setChartOfAccounts(defaultChartOfAccounts);
    setContacts([]);
    setBankAccounts([]);
    setProductCategories([]);
    setProducts([]);
    setInvoices([]);
    setVouchers([]);
    setExpenses([]);
    setFinancialYears(defaultFinancialYears);
    setCheques([]);
    setFinancialTransactions([]);
    setWarehouses([
      {
        id: 'wh-main',
        code: 'WH-01',
        name: 'انبار مرکزی',
        parentId: null,
        isActive: true,
        description: 'انبار اصلی نگهداری طاقه و کامپکت پارچه',
        createdAt: getCurrentShamsiDate(),
      },
    ]);
    setFabricLabels([]);
    setConsumedBarcodes([]);
    setWarehouseReceipts([]);
    setWarehouseTransfers([]);
    persistWarehouseOps([], [], [], true);
    setDispatchOrders([]);
    setPaymentApprovals([]);
    setNotifications([]);
    try {
      localStorage.removeItem(STORAGE_KEYS.NOTIFICATIONS);
    } catch {}

    try {
      await fetch(getApiUrl('/api/reset'), {
        method: 'POST',
        headers: getAuthHeaders(),
      });
      setServerSyncStatus('synced');
      setLastServerSyncTime(new Date().toLocaleTimeString('fa-IR'));
    } catch (err) {
      console.error('Failed to reset on server:', err);
    }
  };

  const resetToDefaultData = async () => {
    await runSampleAccountingScenario();
  };

  const exportDatabaseSQL = async (): Promise<void> => {
    const fileName = `Hesabdari_Meh_PG_${getCurrentShamsiDate().replace(/\//g, '-')}.sql`;
    let sqlDump = '';

    try {
      const res = await fetch(getApiUrl('/api/backup/sql'), {
        method: 'GET',
        headers: getAuthHeaders(),
      });
      if (res.ok) {
        const text = await res.text();
        if (text && text.includes('INSERT INTO')) {
          sqlDump = text;
        }
      }
    } catch {
      // Fallback to client-side PostgreSQL SQL dump generation
    }

    if (!sqlDump) {
      sqlDump = generatePostgresSqlDump({
        settings,
        chartOfAccounts,
        contacts,
        bankAccounts,
        productCategories,
        products,
        invoices,
        vouchers,
        expenses,
        financialYears,
        cheques,
        financialTransactions,
        warehouses,
        fabricLabels,
        consumedBarcodes,
        dispatchOrders,
        paymentApprovals,
        exportDate: new Date().toISOString(),
        shamsiDate: getCurrentShamsiDate(),
        version: dbEngineInfo.version || 1,
      });
    }

    const blob = new Blob([sqlDump], { type: 'application/sql;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const downloadAnchor = document.createElement('a');
    downloadAnchor.setAttribute('href', url);
    downloadAnchor.setAttribute('download', fileName);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);

    createBackupSnapshot('خروجی پشتیبان PostgreSQL (.sql)');
    void recordUserAuditEvent({
      actionType: 'backup',
      module: 'settings',
      entityLabel: fileName,
      details: `دریافت فایل پشتیبان PostgreSQL (.sql) شامل ${invoices.length} فاکتور و ${vouchers.length} سند`,
    });
  };

  const importDatabaseSQL = async (sqlContent: string): Promise<{ ok: boolean; error?: string }> => {
    const parsed = parsePostgresSqlDumpToState(sqlContent);
    if (!parsed.valid || !parsed.data) {
      return { ok: false, error: parsed.error || 'فایل PostgreSQL (.sql) نامعتبر است.' };
    }

    // Try server-side transactional PostgreSQL restore first
    try {
      const res = await fetch(getApiUrl('/api/backup/sql-restore'), {
        method: 'POST',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ sql: sqlContent }),
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => null);
        if (res.status === 401 || res.status === 403) {
          return { ok: false, error: errJson?.error || 'شما مجوز بازیابی پایگاه‌داده را ندارید.' };
        }
      }
    } catch {
      // Offline mode: apply locally and sync when server is available
    }

    const d = parsed.data;
    forceReplaceRef.current = true;
    if (d.settings && Object.keys(d.settings).length > 0) setSettings(normalizeLegacyMehSettings(d.settings));
    if (d.chartOfAccounts.length > 0) setChartOfAccounts(d.chartOfAccounts);
    setContacts(d.contacts);
    setBankAccounts(d.bankAccounts);
    setProductCategories(d.productCategories);
    setProducts(d.products);
    setInvoices(d.invoices);
    setVouchers(d.vouchers);
    setExpenses(d.expenses);
    if (d.financialYears.length > 0) setFinancialYears(d.financialYears);
    setCheques(d.cheques);
    setFinancialTransactions(d.financialTransactions);
    setWarehouses(d.warehouses);
    setFabricLabels(d.fabricLabels);
    setConsumedBarcodes(d.consumedBarcodes);
    setDispatchOrders(d.dispatchOrders);
    setPaymentApprovals(d.paymentApprovals);

    void recordUserAuditEvent({
      actionType: 'restore',
      module: 'settings',
      entityLabel: 'بازیابی فایل PostgreSQL (.sql)',
      details: `بازیابی ${d.invoices.length} فاکتور، ${d.vouchers.length} سند و ${d.contacts.length} طرف‌حساب از فایل .sql`,
    });

    return { ok: true };
  };

  const exportDatabaseJSON = () => {
    void exportDatabaseSQL();
  };

  const importDatabaseJSON = (jsonData: string): boolean => {
    try {
      const parsed = JSON.parse(jsonData);
      const accountsList = parsed.chartOfAccounts || parsed.accounts;
      const categoriesList = parsed.productCategories || parsed.categories;
      if (parsed && typeof parsed === 'object' && (accountsList || parsed.invoices || parsed.contacts)) {
        forceReplaceRef.current = true;
        if (parsed.settings) setSettings(normalizeLegacyMehSettings(parsed.settings));
        if (Array.isArray(accountsList) && accountsList.length > 0) setChartOfAccounts(accountsList);
        if (Array.isArray(parsed.contacts)) setContacts(parsed.contacts);
        if (Array.isArray(parsed.bankAccounts)) setBankAccounts(parsed.bankAccounts);
        if (Array.isArray(categoriesList)) setProductCategories(categoriesList);
        if (Array.isArray(parsed.products)) setProducts(parsed.products);
        if (Array.isArray(parsed.invoices)) setInvoices(parsed.invoices);
        if (Array.isArray(parsed.vouchers)) setVouchers(parsed.vouchers);
        if (Array.isArray(parsed.expenses)) setExpenses(parsed.expenses);
        if (Array.isArray(parsed.financialYears)) setFinancialYears(parsed.financialYears);
        if (Array.isArray(parsed.cheques)) setCheques(parsed.cheques);
        if (Array.isArray(parsed.financialTransactions)) setFinancialTransactions(parsed.financialTransactions);
        if (Array.isArray(parsed.warehouses)) setWarehouses(parsed.warehouses);
        if (Array.isArray(parsed.fabricLabels)) setFabricLabels(parsed.fabricLabels);
        if (Array.isArray(parsed.consumedBarcodes)) setConsumedBarcodes(parsed.consumedBarcodes);
        if (Array.isArray(parsed.dispatchOrders)) setDispatchOrders(parsed.dispatchOrders);
        if (Array.isArray(parsed.paymentApprovals)) setPaymentApprovals(parsed.paymentApprovals);
        return true;
      }
      return false;
    } catch {
      return false;
    }
  };

  // ==================== Unlimited Warehouses, Fabric Labels & Dispatch Bijak Workflow ====================

  const addWarehouse = (wh: Omit<Warehouse, 'id' | 'code' | 'createdAt'> & { code?: string }): Warehouse => {
    const nextCode = wh.code || `WH-${String(warehouses.length + 1).padStart(2, '0')}`;
    const created: Warehouse = {
      ...wh,
      id: `wh-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      code: nextCode,
      parentId: wh.parentId || null,
      isActive: wh.isActive !== false,
      createdAt: getCurrentShamsiDate(),
    };
    setWarehouses((prev) => [...prev, created]);
    return created;
  };

  const updateWarehouse = (id: string, wh: Partial<Warehouse>): { success: boolean; message?: string } => {
    if (wh.parentId !== undefined && wouldCreateWarehouseCycle(id, wh.parentId, warehouses)) {
      return { success: false, message: 'امکان انتقال انبار به داخل زیرمجموعه خودش وجود ندارد.' };
    }
    setWarehouses((prev) => prev.map((w) => (w.id === id ? { ...w, ...wh } : w)));
    return { success: true };
  };

  const deleteWarehouse = (id: string): { success: boolean; message?: string } => {
    const hasChildren = warehouses.some((w) => w.parentId === id);
    if (hasChildren) {
      return { success: false, message: 'این انبار دارای زیرمجموعه است. ابتدا زیرانبارها را حذف یا منتقل کنید.' };
    }
    const hasLabels = fabricLabels.some((l) => l.warehouseId === id && l.status !== 'dispatched');
    if (hasLabels) {
      return { success: false, message: 'در این انبار طاقه یا کامپکت موجود است. ابتدا لیبل‌ها را به انبار دیگری منتقل کنید.' };
    }
    setWarehouses((prev) => prev.filter((w) => w.id !== id));
    return { success: true };
  };

  const addFabricLabel = (
    lbl: Omit<FabricLabel, 'id' | 'qrCode' | 'createdAt' | 'status'> & { qrCode?: string; status?: FabricLabel['status'] },
    syncProductStock = true
  ): FabricLabel => {
    const created = addFabricLabelsBatch([lbl], syncProductStock);
    return created[0];
  };

  const addFabricLabelsBatchValidated = (
    items: (Omit<FabricLabel, 'id' | 'qrCode' | 'createdAt' | 'status'> & { qrCode?: string })[],
    syncProductStock = true
  ): { created: FabricLabel[]; rejected: { qrCode: string; reason: string }[] } => {
    const nowShamsi = getCurrentShamsiDate();
    const createdList: FabricLabel[] = [];
    const rejected: { qrCode: string; reason: string }[] = [];
    const batchUsedNormalized = new Set<string>();

    items.forEach((item, idx) => {
      const prd = products.find((p) => p.id === item.productId);
      const whPath = getWarehouseFullPath(item.warehouseId, warehouses);
      const customCode = item.qrCode ? item.qrCode.trim() : '';

      let finalQr = customCode;
      if (customCode) {
        const validation = validateNewBarcode(
          customCode,
          fabricLabels,
          consumedBarcodes,
          batchUsedNormalized
        );
        if (!validation.valid) {
          rejected.push({
            qrCode: customCode,
            reason: validation.reason || `بارکد «${customCode}» معتبر نیست.`,
          });
          return;
        }
        batchUsedNormalized.add(normalizeBarcode(customCode));
      } else {
        // Generate guaranteed unique structured barcode: {PRODUCT}-{COLOR}-{NET_WEIGHT}K-{SEQ}
        // e.g. GHAVASI-BLK-24.5K-01
        let seq = 1;
        let found = false;
        while (seq <= 999) {
          const candidate = generateStructuredFabricCode({
            productTitle: item.productTitle || prd?.title,
            productCode: item.productCode || prd?.code,
            colorName: item.colorName,
            weightKg: Number(item.weightKg) || 0,
            seq,
          });
          if (
            validateNewBarcode(candidate, fabricLabels, consumedBarcodes, batchUsedNormalized).valid
          ) {
            finalQr = candidate;
            found = true;
            break;
          }
          seq += 1;
        }
        if (!found) {
          let attempts = 0;
          do {
            finalQr = generateFabricQrCode(item.productCode || prd?.code, idx + 1 + attempts);
            attempts += 1;
          } while (
            attempts < 20 &&
            !validateNewBarcode(finalQr, fabricLabels, consumedBarcodes, batchUsedNormalized).valid
          );
        }
        batchUsedNormalized.add(normalizeBarcode(finalQr));
      }

      const lblId = `flbl-${Date.now()}-${idx}-${Math.random().toString(36).substring(2, 6)}`;
      const prdCode = item.productCode || prd?.code;
      const computedRef =
        item.referenceCode?.trim().toUpperCase() ||
        (customCode
          ? getLabelReferenceCode({
              id: lblId,
              qrCode: finalQr,
              receiptNumber: item.receiptNumber,
              productCode: prdCode,
            })
          : finalQr.toUpperCase());

      createdList.push({
        ...item,
        id: lblId,
        qrCode: finalQr,
        referenceCode: computedRef,
        productCode: prdCode,
        productTitle: item.productTitle || prd?.title || 'پارچه',
        warehousePath: item.warehousePath || whPath,
        weightKg: Number(item.weightKg) || 0,
        status: 'in_stock',
        entryDate: item.entryDate || nowShamsi,
        createdAt: nowShamsi,
      });
    });

    if (createdList.length > 0) {
      setFabricLabels((prev) => [...createdList, ...prev]);

      if (syncProductStock) {
        const weightDeltaMap = new Map<string, { total: number; opening: number }>();
        createdList.forEach((l) => {
          const prev = weightDeltaMap.get(l.productId) || { total: 0, opening: 0 };
          prev.total += Number(l.weightKg) || 0;
          if (l.entryType === 'opening') prev.opening += Number(l.weightKg) || 0;
          weightDeltaMap.set(l.productId, prev);
        });

        setProducts((prev) =>
          prev.map((p) => {
            const delta = weightDeltaMap.get(p.id);
            if (!delta) return p;
            return {
              ...p,
              stockQuantity: Number(Math.max(0, p.stockQuantity + delta.total).toFixed(2)),
              initialStock:
                delta.opening > 0
                  ? Number(Math.max(0, (p.initialStock || 0) + delta.opening).toFixed(2))
                  : p.initialStock,
            };
          })
        );
      }
    }

    return { created: createdList, rejected };
  };

  const addFabricLabelsBatch = (
    items: (Omit<FabricLabel, 'id' | 'qrCode' | 'createdAt' | 'status'> & { qrCode?: string })[],
    syncProductStock = true
  ): FabricLabel[] => {
    return addFabricLabelsBatchValidated(items, syncProductStock).created;
  };

  const updateFabricLabel = (
    id: string,
    lbl: Partial<FabricLabel>
  ): { success: boolean; message?: string } => {
    const oldLbl = fabricLabels.find((l) => l.id === id);
    if (!oldLbl) return { success: false, message: 'لیبل مورد نظر یافت نشد.' };

    // Single-use sold or written-off barcodes are permanently locked and cannot be reverted to in_stock or altered
    if (oldLbl.status === 'dispatched' || (oldLbl.status === 'adjusted_out' && lbl.status === 'in_stock')) {
      return {
        success: false,
        message:
          oldLbl.status === 'dispatched'
            ? `بارکد «${oldLbl.qrCode}» قبلاً فروخته و خارج شده است (یک‌بارمصرف) و قابل ویرایش یا بازگردانی نیست.`
            : `بارکد «${oldLbl.qrCode}» در انبارگردانی کسر شده است و برای بازگردانی باید از عملیات انبارگردانی اقدام کنید.`,
      };
    }

    if (lbl.qrCode !== undefined && normalizeBarcode(lbl.qrCode) !== normalizeBarcode(oldLbl.qrCode)) {
      const otherLabels = fabricLabels.filter((l) => l.id !== id);
      const check = validateNewBarcode(lbl.qrCode, otherLabels, consumedBarcodes);
      if (!check.valid) {
        return { success: false, message: check.reason };
      }
    }

    const nextWarehousePath =
      lbl.warehouseId && lbl.warehouseId !== oldLbl.warehouseId
        ? getWarehouseFullPath(lbl.warehouseId, warehouses)
        : lbl.warehousePath || oldLbl.warehousePath;

    const weightDiff =
      lbl.weightKg !== undefined
        ? (Number(lbl.weightKg) || 0) - (Number(oldLbl.weightKg) || 0)
        : 0;

    setFabricLabels((prev) =>
      prev.map((l) => (l.id === id ? { ...l, ...lbl, warehousePath: nextWarehousePath } : l))
    );

    if (Math.abs(weightDiff) > 0.0001) {
      setProducts((prev) =>
        prev.map((p) =>
          p.id === oldLbl.productId
            ? { ...p, stockQuantity: Number(Math.max(0, p.stockQuantity + weightDiff).toFixed(2)) }
            : p
        )
      );
      if (oldLbl.receiptId) {
        setWarehouseReceipts((prev) => {
          const next = prev.map((rcp) => {
            if (rcp.id !== oldLbl.receiptId) return rcp;
            const nextItems = (rcp.items || []).map((it) =>
              it.labelId === id || normalizeBarcode(it.qrCode) === normalizeBarcode(oldLbl.qrCode)
                ? {
                    ...it,
                    weightKg: Number(lbl.weightKg) || it.weightKg,
                    grossWeightKg: lbl.grossWeightKg ?? it.grossWeightKg,
                    tareWeightKg: lbl.tareWeightKg ?? it.tareWeightKg,
                  }
                : it
            );
            return { ...rcp, items: nextItems };
          });
          persistWarehouseOps(next, warehouseTransfers);
          return next;
        });
      }
    }

    return { success: true };
  };

  const deleteFabricLabel = (id: string, syncProductStock = true): boolean => {
    const lbl = fabricLabels.find((l) => l.id === id);
    if (!lbl) return false;
    // Protect reserved and sold single-use barcodes from deletion
    if (lbl.status === 'reserved' || lbl.status === 'dispatched') return false;

    setFabricLabels((prev) => prev.filter((l) => l.id !== id));
    if (syncProductStock && lbl.status === 'in_stock') {
      setProducts((prev) =>
        prev.map((p) =>
          p.id === lbl.productId
            ? { ...p, stockQuantity: Number(Math.max(0, p.stockQuantity - (Number(lbl.weightKg) || 0)).toFixed(2)) }
            : p
        )
      );
    }
    return true;
  };

  const createWarehouseReceipt = (input: {
    warehouseId: string;
    date?: string;
    supplierId?: string;
    supplierName?: string;
    entryType?: 'purchase' | 'production' | 'opening';
    notes?: string;
    operatorName?: string;
  }): WarehouseReceipt => {
    const nextReceiptNumber = getNextSequenceNumber(warehouseReceipts, {
      getNumber: (r) => r.receiptNumber,
      getDate: (r) => r.date,
      activeFiscalYear: settings.financialYear,
      continueAcrossYears: false,
    });
    const whId = input.warehouseId || warehouses[0]?.id || 'wh-main';
    const whPath = getWarehouseFullPath(whId, warehouses) || 'انبار مرکزی';
    const supplier = input.supplierId ? contacts.find((c) => c.id === input.supplierId) : undefined;
    const nowShamsi = getCurrentShamsiDate();

    const receipt: WarehouseReceipt = {
      id: `rcp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      receiptNumber: nextReceiptNumber,
      date: input.date || nowShamsi,
      warehouseId: whId,
      warehousePath: whPath,
      supplierId: supplier?.id || input.supplierId,
      supplierName: supplier?.name || input.supplierName || '',
      entryType: input.entryType || 'purchase',
      items: [],
      status: 'open',
      notes: input.notes?.trim() || undefined,
      operatorName: input.operatorName,
      createdAt: nowShamsi,
    };

    setWarehouseReceipts((prev) => {
      const next = [receipt, ...prev];
      persistWarehouseOps(next, warehouseTransfers);
      return next;
    });

    void recordUserAuditEvent({
      actionType: 'create',
      module: 'warehouses',
      entityLabel: `ایجاد رسید انبار #${receipt.receiptNumber}`,
      details: `انبار: ${whPath}${receipt.supplierName ? ` | تامین‌کننده: ${receipt.supplierName}` : ''}`,
    });
    return receipt;
  };

  const addRollToWarehouseReceipt = (
    receiptId: string,
    itemInput: {
      productId: string;
      packageType: FabricPackageType | 'carton' | 'unit';
      packageCount?: number;
      weightKg: number;
      grossWeightKg?: number;
      coreWeightKg?: number;
      nylonWeightKg?: number;
      otherTareWeightKg?: number;
      tareWeightKg?: number;
      coreType?: FabricCoreType;
      colorName?: string;
      colorCode?: string;
      lotNumber?: string;
      customQr?: string;
      notes?: string;
    }
  ): { success: boolean; message?: string; item?: WarehouseReceiptItem; label?: FabricLabel } => {
    const receipt = warehouseReceipts.find((r) => r.id === receiptId);
    if (!receipt) return { success: false, message: 'رسید انبار مورد نظر یافت نشد.' };
    if (receipt.status === 'invoiced') {
      return { success: false, message: 'برای این رسید قبلاً فاکتور خرید صادر شده و قابل افزودن نیست.' };
    }
    const product = products.find((p) => p.id === itemInput.productId);
    if (!product) return { success: false, message: 'کالای انتخاب‌شده یافت نشد.' };
    const weight = Number(itemInput.weightKg) || 0;
    if (weight <= 0) return { success: false, message: 'وزن خالص معتبر وارد نمایید.' };

    const tareFields = {
      grossWeightKg:
        itemInput.grossWeightKg !== undefined && Number(itemInput.grossWeightKg) > 0
          ? Number(Number(itemInput.grossWeightKg).toFixed(3))
          : undefined,
      coreWeightKg:
        itemInput.coreWeightKg !== undefined && Number(itemInput.coreWeightKg) > 0
          ? Number(Number(itemInput.coreWeightKg).toFixed(3))
          : undefined,
      nylonWeightKg:
        itemInput.nylonWeightKg !== undefined && Number(itemInput.nylonWeightKg) > 0
          ? Number(Number(itemInput.nylonWeightKg).toFixed(3))
          : undefined,
      otherTareWeightKg:
        itemInput.otherTareWeightKg !== undefined && Number(itemInput.otherTareWeightKg) > 0
          ? Number(Number(itemInput.otherTareWeightKg).toFixed(3))
          : undefined,
      tareWeightKg:
        itemInput.tareWeightKg !== undefined && Number(itemInput.tareWeightKg) > 0
          ? Number(Number(itemInput.tareWeightKg).toFixed(3))
          : undefined,
      coreType: itemInput.coreType,
    };

    const isRollOrCompact = itemInput.packageType === 'roll' || itemInput.packageType === 'compact';
    let createdLabel: FabricLabel | undefined;

    if (isRollOrCompact) {
      const { created, rejected } = addFabricLabelsBatchValidated(
        [
          {
            productId: product.id,
            productCode: product.code,
            productTitle: product.title,
            packageType: itemInput.packageType as FabricPackageType,
            colorName: (itemInput.colorName || 'سفید').trim(),
            colorCode: itemInput.colorCode || '#f8fafc',
            weightKg: weight,
            ...tareFields,
            lotNumber: itemInput.lotNumber?.trim() || undefined,
            warehouseId: receipt.warehouseId,
            warehousePath: receipt.warehousePath,
            entryDate: receipt.date,
            entryType: receipt.entryType,
            receiptId: receipt.id,
            receiptNumber: receipt.receiptNumber,
            supplierId: receipt.supplierId,
            supplierName: receipt.supplierName || undefined,
            notes: itemInput.notes?.trim() || `رسید انبار #${receipt.receiptNumber}`,
            qrCode: itemInput.customQr?.trim() || undefined,
          },
        ],
        true
      );
      if (created.length === 0) {
        return {
          success: false,
          message: rejected[0]?.reason || 'خطا در صدور بارکد QR برای این طاقه.',
        };
      }
      createdLabel = created[0];
    } else {
      // Carton/unit non-roll item in receipt (e.g., yarn weighed on scale) — update stock directly
      setProducts((prev) =>
        prev.map((p) =>
          p.id === product.id
            ? {
                ...p,
                stockQuantity: Number(Math.max(0, p.stockQuantity + weight).toFixed(3)),
              }
            : p
        )
      );
    }

    const receiptItem: WarehouseReceiptItem = {
      id: `rcpi-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      productId: product.id,
      productCode: product.code,
      productTitle: product.title,
      unit: product.unit || 'کیلوگرم',
      secondaryUnit: getProductSecondaryUnit(product),
      packageType: itemInput.packageType,
      packageCount: Math.max(1, Number(itemInput.packageCount) || 1),
      weightKg: weight,
      ...tareFields,
      colorName: itemInput.colorName?.trim() || undefined,
      colorCode: itemInput.colorCode,
      lotNumber: itemInput.lotNumber?.trim() || undefined,
      labelId: createdLabel?.id,
      qrCode: createdLabel?.qrCode,
      weighedAt: new Date().toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
      notes: itemInput.notes?.trim() || undefined,
    };

    setWarehouseReceipts((prev) => {
      const next = prev.map((r) =>
        r.id === receiptId ? { ...r, items: [receiptItem, ...r.items] } : r
      );
      persistWarehouseOps(next, warehouseTransfers);
      return next;
    });

    return { success: true, item: receiptItem, label: createdLabel };
  };

  const removeItemFromWarehouseReceipt = (receiptId: string, itemId: string): boolean => {
    const receipt = warehouseReceipts.find((r) => r.id === receiptId);
    if (!receipt || receipt.status === 'invoiced') return false;
    const targetItem = receipt.items.find((i) => i.id === itemId);
    if (!targetItem) return false;

    if (targetItem.labelId) {
      const ok = deleteFabricLabel(targetItem.labelId, true);
      if (!ok) return false;
    } else {
      setProducts((prev) =>
        prev.map((p) =>
          p.id === targetItem.productId
            ? {
                ...p,
                stockQuantity: Number(Math.max(0, p.stockQuantity - (Number(targetItem.weightKg) || 0)).toFixed(3)),
              }
            : p
        )
      );
    }

    setWarehouseReceipts((prev) => {
      const next = prev.map((r) =>
        r.id === receiptId ? { ...r, items: r.items.filter((i) => i.id !== itemId) } : r
      );
      persistWarehouseOps(next, warehouseTransfers);
      return next;
    });
    return true;
  };

  const updateWarehouseReceiptMeta = (
    receiptId: string,
    updates: Partial<Pick<WarehouseReceipt, 'warehouseId' | 'supplierId' | 'supplierName' | 'date' | 'notes' | 'entryType'>>
  ) => {
    const receipt = warehouseReceipts.find((r) => r.id === receiptId);
    if (!receipt) return;
    const nextWhId = updates.warehouseId || receipt.warehouseId;
    const nextWhPath = getWarehouseFullPath(nextWhId, warehouses) || receipt.warehousePath;

    setWarehouseReceipts((prev) => {
      const next = prev.map((r) =>
        r.id === receiptId
          ? {
              ...r,
              ...updates,
              warehouseId: nextWhId,
              warehousePath: nextWhPath,
            }
          : r
      );
      persistWarehouseOps(next, warehouseTransfers);
      return next;
    });

    if (updates.warehouseId && updates.warehouseId !== receipt.warehouseId) {
      setFabricLabels((prev) =>
        prev.map((l) =>
          l.receiptId === receiptId && l.status === 'in_stock'
            ? { ...l, warehouseId: nextWhId, warehousePath: nextWhPath }
            : l
        )
      );
    }
  };

  const deleteWarehouseReceipt = (receiptId: string): { success: boolean; message?: string } => {
    const receipt = warehouseReceipts.find((r) => r.id === receiptId);
    if (!receipt) return { success: false, message: 'رسید انبار یافت نشد.' };
    if (receipt.status === 'invoiced') {
      return {
        success: false,
        message: `برای این رسید فاکتور خرید #${receipt.purchaseInvoiceNumber || ''} صادر شده است. ابتدا فاکتور مرتبط را حذف کنید.`,
      };
    }

    // Ensure none of its labels have been reserved or dispatched
    const labelIds = new Set(receipt.items.map((i) => i.labelId).filter(Boolean) as string[]);
    const lockedLabel = fabricLabels.find(
      (l) => labelIds.has(l.id) && (l.status === 'reserved' || l.status === 'dispatched')
    );
    if (lockedLabel) {
      return {
        success: false,
        message: `بارکد ${lockedLabel.qrCode} در حواله خروج استفاده شده و قابل حذف نیست.`,
      };
    }

    // Roll back stock for all items
    const weightRollback = new Map<string, number>();
    receipt.items.forEach((it) => {
      weightRollback.set(it.productId, (weightRollback.get(it.productId) || 0) + (Number(it.weightKg) || 0));
    });
    if (labelIds.size > 0) {
      setFabricLabels((prev) => prev.filter((l) => !labelIds.has(l.id)));
    }
    if (weightRollback.size > 0) {
      setProducts((prev) =>
        prev.map((p) => {
          const w = weightRollback.get(p.id);
          if (!w) return p;
          return { ...p, stockQuantity: Number(Math.max(0, p.stockQuantity - w).toFixed(3)) };
        })
      );
    }

    setWarehouseReceipts((prev) => {
      const next = prev.filter((r) => r.id !== receiptId);
      persistWarehouseOps(next, warehouseTransfers);
      return next;
    });
    return { success: true };
  };

  const createWarehouseTransfer = (input: {
    fromWarehouseId: string;
    toWarehouseId: string;
    date?: string;
    labelIds?: string[];
    bulkItems?: {
      productId: string;
      packageCount: number;
      quantity: number;
      packageType?: FabricPackageType | 'carton' | 'unit';
      colorName?: string;
    }[];
    driverName?: string;
    notes?: string;
    operatorName?: string;
  }): { success: boolean; message?: string; transfer?: WarehouseTransfer } => {
    if (!input.fromWarehouseId || !input.toWarehouseId) {
      return { success: false, message: 'انبار مبدا و انبار مقصد را انتخاب نمایید.' };
    }
    if (input.fromWarehouseId === input.toWarehouseId) {
      return { success: false, message: 'انبار مبدا و انبار مقصد نمی‌توانند یکسان باشند.' };
    }

    const fromPath = getWarehouseFullPath(input.fromWarehouseId, warehouses) || 'انبار مبدا';
    const toPath = getWarehouseFullPath(input.toWarehouseId, warehouses) || 'انبار مقصد';
    const transferDate = input.date || getCurrentShamsiDate();
    const transferNumber = getNextSequenceNumber(warehouseTransfers, {
      getNumber: (t) => t.transferNumber,
      getDate: (t) => t.date,
      activeFiscalYear: settings.financialYear,
      continueAcrossYears: false,
    });
    const transferId = `trf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    const transferItems: WarehouseTransferItem[] = [];

    // 1. Roll/Compact QR Labels Transfer
    const requestedLabelIds = new Set(input.labelIds || []);
    const movableLabels = fabricLabels.filter(
      (l) => requestedLabelIds.has(l.id) && l.status === 'in_stock'
    );

    if (movableLabels.length > 0) {
      const grouped = new Map<string, FabricLabel[]>();
      movableLabels.forEach((lbl) => {
        const key = `${lbl.productId}__${lbl.packageType}__${lbl.colorName}`;
        const arr = grouped.get(key) || [];
        arr.push(lbl);
        grouped.set(key, arr);
      });

      grouped.forEach((group, idxKey) => {
        const first = group[0];
        const prod = products.find((p) => p.id === first.productId);
        const totalKg = Number(group.reduce((s, l) => s + (Number(l.weightKg) || 0), 0).toFixed(3));
        transferItems.push({
          id: `trfi-lbl-${Date.now()}-${idxKey}`,
          productId: first.productId,
          productCode: first.productCode || prod?.code,
          productTitle: first.productTitle || prod?.title || 'پارچه',
          unit: prod?.unit || 'کیلوگرم',
          secondaryUnit: first.packageType === 'compact' ? 'کامپکت' : 'طاقه',
          packageType: first.packageType,
          packageCount: group.length,
          quantity: totalKg,
          colorName: first.colorName,
          labelIds: group.map((l) => l.id),
          qrCodes: group.map((l) => l.qrCode),
        });
      });

      const movableIdSet = new Set(movableLabels.map((l) => l.id));
      setFabricLabels((prev) =>
        prev.map((l) => {
          if (!movableIdSet.has(l.id)) return l;
          const prevWhPath = l.warehousePath || getWarehouseFullPath(l.warehouseId, warehouses) || fromPath;
          const histEntry = {
            id: transferId,
            transferNumber,
            date: transferDate,
            fromWarehouseId: l.warehouseId,
            fromWarehousePath: prevWhPath,
            toWarehouseId: input.toWarehouseId,
            toWarehousePath: toPath,
            notes: input.notes?.trim() || undefined,
          };
          return {
            ...l,
            warehouseId: input.toWarehouseId,
            warehousePath: toPath,
            transferHistory: [...(l.transferHistory || []), histEntry],
          };
        })
      );
    }

    // 2. Bulk / Non-Roll Items Transfer (e.g. Yarn cartons/kg)
    (input.bulkItems || []).forEach((b, idx) => {
      const prod = products.find((p) => p.id === b.productId);
      const qty = Number(b.quantity) || 0;
      if (!prod || qty <= 0) return;
      transferItems.push({
        id: `trfi-blk-${Date.now()}-${idx}`,
        productId: prod.id,
        productCode: prod.code,
        productTitle: prod.title,
        unit: prod.unit || 'کیلوگرم',
        secondaryUnit: getProductSecondaryUnit(prod),
        packageType: b.packageType || (isYarnProduct(prod) ? 'carton' : 'unit'),
        packageCount: Math.max(0, Number(b.packageCount) || 0),
        quantity: Number(qty.toFixed(3)),
        colorName: b.colorName?.trim() || undefined,
      });
    });

    if (transferItems.length === 0) {
      return { success: false, message: 'حداقل یک طاقه/لیبل یا قلم کالا برای انتقال بین انبار انتخاب نمایید.' };
    }

    const transferDoc: WarehouseTransfer = {
      id: transferId,
      transferNumber,
      date: transferDate,
      fromWarehouseId: input.fromWarehouseId,
      fromWarehousePath: fromPath,
      toWarehouseId: input.toWarehouseId,
      toWarehousePath: toPath,
      items: transferItems,
      driverName: input.driverName?.trim() || undefined,
      notes: input.notes?.trim() || undefined,
      operatorName: input.operatorName,
      createdAt: getCurrentShamsiDate(),
    };

    setWarehouseTransfers((prev) => {
      const next = [transferDoc, ...prev];
      persistWarehouseOps(warehouseReceipts, next);
      return next;
    });

    void recordUserAuditEvent({
      actionType: 'create',
      module: 'warehouses',
      entityLabel: `حواله انتقال بین انبار #${transferDoc.transferNumber}`,
      details: `از ${fromPath} به ${toPath} (${transferItems.length} ردیف)`,
    });

    return { success: true, transfer: transferDoc };
  };

  const performLabelStocktaking = (input: {
    warehouseId: string;
    date?: string;
    notes?: string;
    operatorName?: string;
    missingLabelIdsToWriteOff: string[];
    misplacedLabelIdsToMove: string[];
    dispatchedLabelIdsToRestore: string[];
  }): {
    success: boolean;
    message: string;
    voucherNumber?: number;
    transferredCount: number;
    writtenOffCount: number;
    restoredCount: number;
    transferNumbers: number[];
  } => {
    const opDate = input.date || getCurrentShamsiDate();
    const targetWhId =
      input.warehouseId && input.warehouseId !== 'all'
        ? input.warehouseId
        : warehouses[0]?.id || 'wh-main';
    const targetWhPath =
      input.warehouseId && input.warehouseId !== 'all'
        ? getWarehouseFullPath(input.warehouseId, warehouses) || 'انبار انتخابی'
        : 'همه انبارها';

    const writeOffSet = new Set(input.missingLabelIdsToWriteOff);
    const moveSet = new Set(
      input.warehouseId && input.warehouseId !== 'all' ? input.misplacedLabelIdsToMove : []
    );
    const restoreSet = new Set(input.dispatchedLabelIdsToRestore);

    const labelsToWriteOff = fabricLabels.filter(
      (l) => writeOffSet.has(l.id) && l.status === 'in_stock'
    );
    const labelsToMove = fabricLabels.filter(
      (l) =>
        moveSet.has(l.id) &&
        l.status === 'in_stock' &&
        l.warehouseId !== targetWhId
    );
    const labelsToRestore = fabricLabels.filter(
      (l) =>
        restoreSet.has(l.id) &&
        (l.status === 'dispatched' || l.status === 'adjusted_out')
    );

    if (
      labelsToWriteOff.length === 0 &&
      labelsToMove.length === 0 &&
      labelsToRestore.length === 0
    ) {
      return {
        success: false,
        message: 'هیچ مغایرتی برای اعمال انتخاب نشده است (موجودی سیستم و اسکن کاملاً منطبق است).',
        transferredCount: 0,
        writtenOffCount: 0,
        restoredCount: 0,
        transferNumbers: [],
      };
    }

    // 1. Build atomic inter-warehouse transfers for misplaced labels physically found in targetWhId
    const newTransfers: WarehouseTransfer[] = [];
    const transferHistoryByLabelId = new Map<
      string,
      NonNullable<FabricLabel['transferHistory']>[number]
    >();
    const transferNumbers: number[] = [];

    if (labelsToMove.length > 0 && input.warehouseId !== 'all') {
      const bySourceWh = new Map<string, FabricLabel[]>();
      labelsToMove.forEach((lbl) => {
        const arr = bySourceWh.get(lbl.warehouseId) || [];
        arr.push(lbl);
        bySourceWh.set(lbl.warehouseId, arr);
      });

      let nextTransferNum =
        getNextSequenceNumber(warehouseTransfers, {
          getNumber: (t) => t.transferNumber,
          getDate: (t) => t.date,
          activeFiscalYear: settings.financialYear,
          continueAcrossYears: false,
        }) - 1;

      bySourceWh.forEach((groupLabels, srcWhId) => {
        nextTransferNum += 1;
        const trfId = `trf-stk-${Date.now()}-${nextTransferNum}`;
        const srcPath =
          groupLabels[0]?.warehousePath ||
          getWarehouseFullPath(srcWhId, warehouses) ||
          'انبار مبدا';

        const groupedItems = new Map<string, FabricLabel[]>();
        groupLabels.forEach((lbl) => {
          const key = `${lbl.productId}__${lbl.packageType}__${lbl.colorName}`;
          const arr = groupedItems.get(key) || [];
          arr.push(lbl);
          groupedItems.set(key, arr);
        });

        const trfItems: WarehouseTransferItem[] = [];
        groupedItems.forEach((grp, idxKey) => {
          const first = grp[0];
          const prod = products.find((p) => p.id === first.productId);
          trfItems.push({
            id: `trfi-stk-${Date.now()}-${idxKey}`,
            productId: first.productId,
            productCode: first.productCode || prod?.code,
            productTitle: first.productTitle || prod?.title || 'پارچه',
            unit: prod?.unit || 'کیلوگرم',
            secondaryUnit: first.packageType === 'compact' ? 'کامپکت' : 'طاقه',
            packageType: first.packageType,
            packageCount: grp.length,
            quantity: Number(
              grp.reduce((s, l) => s + (Number(l.weightKg) || 0), 0).toFixed(3)
            ),
            colorName: first.colorName,
            labelIds: grp.map((l) => l.id),
            qrCodes: grp.map((l) => l.qrCode),
          });
        });

        const trfNotes = `اصلاح مکان در انبارگردانی با لیبل${input.notes ? ` — ${input.notes}` : ''}`;
        newTransfers.push({
          id: trfId,
          transferNumber: nextTransferNum,
          date: opDate,
          fromWarehouseId: srcWhId,
          fromWarehousePath: srcPath,
          toWarehouseId: targetWhId,
          toWarehousePath: targetWhPath,
          items: trfItems,
          notes: trfNotes,
          operatorName: input.operatorName,
          createdAt: getCurrentShamsiDate(),
        });
        transferNumbers.push(nextTransferNum);

        groupLabels.forEach((lbl) => {
          transferHistoryByLabelId.set(lbl.id, {
            id: trfId,
            transferNumber: nextTransferNum,
            date: opDate,
            fromWarehouseId: srcWhId,
            fromWarehousePath: srcPath,
            toWarehouseId: targetWhId,
            toWarehousePath: targetWhPath,
            notes: trfNotes,
          });
        });
      });

      setWarehouseTransfers((prev) => {
        const next = [...newTransfers, ...prev];
        persistWarehouseOps(warehouseReceipts, next);
        return next;
      });
    }

    // 2. Atomically update all affected fabricLabels (written-off, moved, restored)
    const writeOffActualIds = new Set(labelsToWriteOff.map((l) => l.id));
    const restoreActualIds = new Set(labelsToRestore.map((l) => l.id));

    setFabricLabels((prev) =>
      prev.map((l) => {
        if (writeOffActualIds.has(l.id)) {
          return {
            ...l,
            status: 'adjusted_out',
            notes: [l.notes, `کسری انبارگردانی با لیبل (${opDate})`]
              .filter(Boolean)
              .join(' | '),
          };
        }
        if (transferHistoryByLabelId.has(l.id)) {
          const hist = transferHistoryByLabelId.get(l.id)!;
          return {
            ...l,
            warehouseId: targetWhId,
            warehousePath: targetWhPath,
            transferHistory: [...(l.transferHistory || []), hist],
          };
        }
        if (restoreActualIds.has(l.id)) {
          const finalWhId = input.warehouseId !== 'all' ? targetWhId : l.warehouseId;
          const finalWhPath =
            input.warehouseId !== 'all'
              ? targetWhPath
              : l.warehousePath || getWarehouseFullPath(l.warehouseId, warehouses);
          return {
            ...l,
            status: 'in_stock',
            warehouseId: finalWhId,
            warehousePath: finalWhPath,
            dispatchOrderId: undefined,
            dispatchNumber: undefined,
            dispatchedDate: undefined,
            dispatchedToContactId: undefined,
            dispatchedToContactName: undefined,
            notes: [l.notes, `بازیابی در انبارگردانی با لیبل (${opDate})`]
              .filter(Boolean)
              .join(' | '),
          };
        }
        return l;
      })
    );

    // 3. Unlock restored QR codes from consumedBarcodes if present
    if (labelsToRestore.length > 0) {
      const restoredNormCodes = new Set(
        labelsToRestore.map((l) => normalizeBarcode(l.qrCode))
      );
      setConsumedBarcodes((prev) =>
        prev.filter((c) => !restoredNormCodes.has(c.normalizedCode))
      );
    }

    // 4. Compute exact net kg stocktaking adjustments per product (only write-offs & restores change total stock!)
    const diffByProduct = new Map<
      string,
      { netKg: number; qrCodes: string[]; warehouseId?: string; warehousePath?: string }
    >();

    labelsToWriteOff.forEach((lbl) => {
      const prev = diffByProduct.get(lbl.productId) || {
        netKg: 0,
        qrCodes: [],
        warehouseId: input.warehouseId !== 'all' ? targetWhId : lbl.warehouseId,
        warehousePath:
          input.warehouseId !== 'all'
            ? targetWhPath
            : lbl.warehousePath || getWarehouseFullPath(lbl.warehouseId, warehouses),
      };
      prev.netKg = Number((prev.netKg - (Number(lbl.weightKg) || 0)).toFixed(3));
      prev.qrCodes.push(lbl.qrCode);
      diffByProduct.set(lbl.productId, prev);
    });

    labelsToRestore.forEach((lbl) => {
      const prev = diffByProduct.get(lbl.productId) || {
        netKg: 0,
        qrCodes: [],
        warehouseId: input.warehouseId !== 'all' ? targetWhId : lbl.warehouseId,
        warehousePath:
          input.warehouseId !== 'all'
            ? targetWhPath
            : lbl.warehousePath || getWarehouseFullPath(lbl.warehouseId, warehouses),
      };
      prev.netKg = Number((prev.netKg + (Number(lbl.weightKg) || 0)).toFixed(3));
      prev.qrCodes.push(lbl.qrCode);
      diffByProduct.set(lbl.productId, prev);
    });

    const productAdjustments: {
      productId: string;
      countedQty: number;
      reason?: string;
      warehouseId?: string;
      warehousePath?: string;
      qrCodes?: string[];
    }[] = [];

    diffByProduct.forEach((info, productId) => {
      const prod = products.find((p) => p.id === productId);
      if (!prod || Math.abs(info.netKg) < 0.0005) return;
      const countedQty = Number(Math.max(0, prod.stockQuantity + info.netKg).toFixed(3));
      productAdjustments.push({
        productId,
        countedQty,
        reason: `انبارگردانی با لیبل (${targetWhPath})${input.notes ? ` — ${input.notes}` : ''}`,
        warehouseId: info.warehouseId,
        warehousePath: info.warehousePath,
        qrCodes: info.qrCodes,
      });
    });

    const voucher =
      productAdjustments.length > 0
        ? performStocktaking(
            productAdjustments,
            opDate,
            `انبارگردانی با لیبل QR (${targetWhPath})${input.notes ? ` — ${input.notes}` : ''}`
          )
        : null;

    const summaryParts: string[] = [];
    if (labelsToMove.length > 0) {
      summaryParts.push(
        `${labelsToMove.length} لیبل جابجاشده با حواله بین‌انبار (#${transferNumbers.join('، #')}) منتقل شد`
      );
    }
    if (labelsToWriteOff.length > 0) {
      summaryParts.push(`${labelsToWriteOff.length} لیبل کسری از موجودی کسر شد`);
    }
    if (labelsToRestore.length > 0) {
      summaryParts.push(`${labelsToRestore.length} لیبل بازیابی و به موجودی اضافه شد`);
    }
    if (voucher) {
      summaryParts.push(`سند تعدیل #${voucher.voucherNumber} صادر گردید`);
    }

    void recordUserAuditEvent({
      actionType: 'update',
      module: 'warehouses',
      entityLabel: `انبارگردانی با لیبل (${targetWhPath})`,
      details: summaryParts.join(' · '),
    });

    return {
      success: true,
      message: `صورتجلسه انبارگردانی با لیبل ثبت شد: ${summaryParts.join(' · ')}.`,
      voucherNumber: voucher?.voucherNumber,
      transferredCount: labelsToMove.length,
      writtenOffCount: labelsToWriteOff.length,
      restoredCount: labelsToRestore.length,
      transferNumbers,
    };
  };

  const transferFabricLabelsWarehouse = (
    labelIds: string[],
    targetWarehouseId: string,
    notes?: string
  ): number => {
    const idSet = new Set(labelIds);
    const eligible = fabricLabels.filter(
      (l) => idSet.has(l.id) && l.status === 'in_stock' && l.warehouseId !== targetWarehouseId
    );
    if (eligible.length === 0) return 0;

    // Group by source warehouse so each source -> destination gets a clean auditable transfer slip
    const bySource = new Map<string, string[]>();
    eligible.forEach((l) => {
      const arr = bySource.get(l.warehouseId) || [];
      arr.push(l.id);
      bySource.set(l.warehouseId, arr);
    });

    bySource.forEach((ids, fromWhId) => {
      createWarehouseTransfer({
        fromWarehouseId: fromWhId,
        toWarehouseId: targetWarehouseId,
        labelIds: ids,
        notes: notes || 'انتقال گروهی طاقه/کامپکت بین انبارها',
      });
    });
    return eligible.length;
  };

  const createDispatchOrder = async (input: {
    contactId: string;
    date?: string;
    lines: Omit<DispatchOrderLine, 'id' | 'scannedLabelIds' | 'actualCount' | 'actualWeightKg'>[];
    notes?: string;
    autoIssueInvoiceOnFinalize?: boolean;
    sendToWarehouseBot?: boolean;
  }): Promise<{ order: DispatchOrder; botResults: BotSendResult[] }> => {
    const contact = contacts.find((c) => c.id === input.contactId);
    const nextNumber = getNextSequenceNumber(dispatchOrders, {
      getNumber: (d) => d.dispatchNumber,
      getDate: (d) => d.date,
      activeFiscalYear: settings.financialYear,
      continueAcrossYears: false,
    });
    const orderId = `dsp-${Date.now()}-${Math.random().toString(36).substring(2, 5)}`;

    const builtLines: DispatchOrderLine[] = input.lines.map((ln, idx) => {
      const prd = products.find((p) => p.id === ln.productId);
      return {
        ...ln,
        id: `dspl-${Date.now()}-${idx}`,
        productCode: ln.productCode || prd?.code,
        productTitle: ln.productTitle || prd?.title || 'پارچه',
        scannedLabelIds: [],
        actualCount: 0,
        actualWeightKg: 0,
      };
    });

    const newOrder: DispatchOrder = {
      id: orderId,
      dispatchNumber: nextNumber,
      date: input.date || getCurrentShamsiDate(),
      contactId: input.contactId,
      contactName: contact?.name || 'مشتری',
      contactPhone: contact?.mobile || contact?.phone,
      contactTelegramChatId: contact?.telegramChatId,
      contactBaleChatId: contact?.baleChatId,
      lines: builtLines,
      scannedRolls: [],
      status: 'pending_warehouse',
      autoIssueInvoiceOnFinalize: input.autoIssueInvoiceOnFinalize ?? true,
      notes: input.notes,
      bijakSentToBot: false,
      createdAt: getCurrentShamsiDate(),
    };

    let botResults: BotSendResult[] = [];
    const shouldSendBot =
      input.sendToWarehouseBot !== undefined
        ? input.sendToWarehouseBot
        : Boolean(settings.botBackup?.autoSendBijakToWarehouseBot);

    if (shouldSendBot && settings.botBackup) {
      botResults = await dispatchBijakToWarehouseBots(
        settings.botBackup,
        newOrder,
        settings.companyName || 'حسابداری مِه'
      );

      if (botResults.some((r) => r.success)) {
        newOrder.bijakSentToBot = true;
        newOrder.bijakSentAt = new Date().toLocaleTimeString('fa-IR');
      }
      void refreshServerDiagnostics();
    }

    knownCartableSignaturesRef.current.dispatchStatuses.set(newOrder.id, newOrder.status);
    setDispatchOrders((prev) => [newOrder, ...prev]);

    const totalRollsRequested = builtLines.reduce((s, ln) => s + (Number(ln.requestedCount) || 0), 0);
    pushCartableNotification({
      category: 'warehouse_dispatch',
      title: `بیجک و حواله خروج جدید #${newOrder.dispatchNumber}`,
      body: `مشتری: ${newOrder.contactName} • ${totalRollsRequested} طاقه/واحد آماده اسکن در کارتابل انبار`,
      targetTab: 'warehouses',
      targetEntityId: newOrder.id,
    });

    return { order: newOrder, botResults };
  };

  const updateDispatchOrder = (id: string, updates: Partial<DispatchOrder>) => {
    setDispatchOrders((prev) => prev.map((d) => (d.id === id ? { ...d, ...updates } : d)));
  };

  const deleteDispatchOrder = (id: string): boolean => {
    const order = dispatchOrders.find((d) => d.id === id);
    if (!order || order.status === 'invoiced' || order.status === 'warehouse_finalized') return false;

    const reservedIds = new Set(order.scannedRolls.map((r) => r.labelId));
    if (reservedIds.size > 0) {
      setFabricLabels((prev) =>
        prev.map((l) =>
          reservedIds.has(l.id) && l.status === 'reserved'
            ? { ...l, status: 'in_stock', dispatchOrderId: undefined, dispatchNumber: undefined }
            : l
        )
      );
    }

    setDispatchOrders((prev) => prev.filter((d) => d.id !== id));
    return true;
  };

  const scanLabelForDispatch = (
    dispatchId: string,
    qrOrLabelId: string,
    targetLineId?: string
  ): { success: boolean; message: string; label?: FabricLabel } => {
    const order = dispatchOrders.find((d) => d.id === dispatchId);
    if (!order) {
      return { success: false, message: 'بیجک انتخاب‌شده یافت نشد.' };
    }
    if (order.status !== 'pending_warehouse' && order.status !== 'scanning') {
      return { success: false, message: 'این حواله قبلاً نهایی شده است.' };
    }

    const saleCheck = validateBarcodeForSale(qrOrLabelId, fabricLabels, consumedBarcodes, order.id);
    if (!saleCheck.valid || !saleCheck.label) {
      return {
        success: false,
        message: saleCheck.reason || `بارکد «${qrOrLabelId}» قابل فروش یا اسکن نیست.`,
      };
    }
    const label = saleCheck.label;

    if (order.scannedRolls.some((r) => r.labelId === label.id)) {
      return { success: false, message: `طاقه «${label.qrCode}» قبلاً در این بیجک اسکن شده است.` };
    }

    const matchingProductLines = order.lines.filter((ln) => ln.productId === label.productId);
    if (matchingProductLines.length === 0) {
      return {
        success: false,
        message: `پارچه «${label.productTitle}» در اقلام این بیجک درخواست نشده است.`,
      };
    }

    let chosenLine: DispatchOrderLine | undefined;
    if (targetLineId) {
      chosenLine = matchingProductLines.find((ln) => ln.id === targetLineId);
    }
    if (!chosenLine) {
      chosenLine =
        matchingProductLines.find((ln) => {
          const colorOk = !ln.colorName || ln.colorName.trim() === label.colorName.trim();
          const pkgOk = ln.packageType === 'any' || ln.packageType === label.packageType;
          const capOk = ln.actualCount < ln.requestedCount;
          return colorOk && pkgOk && capOk;
        }) ||
        matchingProductLines.find((ln) => {
          const colorOk = !ln.colorName || ln.colorName.trim() === label.colorName.trim();
          const pkgOk = ln.packageType === 'any' || ln.packageType === label.packageType;
          return colorOk && pkgOk;
        }) ||
        matchingProductLines.find((ln) => ln.actualCount < ln.requestedCount) ||
        matchingProductLines[0];
    }

    if (chosenLine.preferredWarehouseId) {
      const allowedWhIds = getDescendantWarehouseIds(chosenLine.preferredWarehouseId, warehouses);
      if (!allowedWhIds.includes(label.warehouseId)) {
        // Still allow if clerk scanned from another sub-warehouse, or warn? Allow smoothly so clerk isn't blocked.
      }
    }

    const whPath = label.warehousePath || getWarehouseFullPath(label.warehouseId, warehouses);
    const scannedSummary: ScannedFabricRollSummary = {
      labelId: label.id,
      qrCode: label.qrCode,
      referenceCode: label.referenceCode,
      lineId: chosenLine.id,
      productId: label.productId,
      productTitle: label.productTitle,
      packageType: label.packageType,
      colorName: label.colorName,
      grossWeightKg: label.grossWeightKg,
      tareWeightKg: label.tareWeightKg,
      weightKg: Number(label.weightKg) || 0,
      warehouseId: label.warehouseId,
      warehousePath: whPath,
      scannedAt: new Date().toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
    };

    setFabricLabels((prev) =>
      prev.map((l) =>
        l.id === label.id
          ? { ...l, status: 'reserved', dispatchOrderId: order.id, dispatchNumber: order.dispatchNumber }
          : l
      )
    );

    setDispatchOrders((prev) =>
      prev.map((d) => {
        if (d.id !== dispatchId) return d;
        const nextRolls = [...d.scannedRolls, scannedSummary];
        const nextLines = d.lines.map((ln) => {
          if (ln.id !== chosenLine!.id) return ln;
          const lineRolls = nextRolls.filter((r) => r.lineId === ln.id);
          return {
            ...ln,
            scannedLabelIds: lineRolls.map((r) => r.labelId),
            actualCount: lineRolls.length,
            actualWeightKg: Number(lineRolls.reduce((s, r) => s + r.weightKg, 0).toFixed(2)),
          };
        });
        return {
          ...d,
          status: 'scanning',
          scannedRolls: nextRolls,
          lines: nextLines,
        };
      })
    );

    return {
      success: true,
      message: `طاقه ${label.qrCode} (${label.colorName} - ${Number(label.weightKg).toFixed(2)} کیلوگرم) اسکن و ثبت شد.`,
      label,
    };
  };

  const unscanLabelFromDispatch = (dispatchId: string, labelId: string) => {
    const order = dispatchOrders.find((d) => d.id === dispatchId);
    if (!order || (order.status !== 'pending_warehouse' && order.status !== 'scanning')) return;

    setFabricLabels((prev) =>
      prev.map((l) =>
        l.id === labelId && l.dispatchOrderId === dispatchId
          ? { ...l, status: 'in_stock', dispatchOrderId: undefined, dispatchNumber: undefined }
          : l
      )
    );

    setDispatchOrders((prev) =>
      prev.map((d) => {
        if (d.id !== dispatchId) return d;
        const nextRolls = d.scannedRolls.filter((r) => r.labelId !== labelId);
        const nextLines = d.lines.map((ln) => {
          const lineRolls = nextRolls.filter((r) => r.lineId === ln.id);
          return {
            ...ln,
            scannedLabelIds: lineRolls.map((r) => r.labelId),
            actualCount: lineRolls.length,
            actualWeightKg: Number(lineRolls.reduce((s, r) => s + r.weightKg, 0).toFixed(2)),
          };
        });
        return {
          ...d,
          status: nextRolls.length === 0 ? 'pending_warehouse' : 'scanning',
          scannedRolls: nextRolls,
          lines: nextLines,
        };
      })
    );
  };

  const createAndDispatchFinalInvoice = async (
    order: DispatchOrder,
    options?: {
      settlement?: MultiSettlement;
      invoiceNotes?: string;
      sendToCustomerBot?: boolean;
    }
  ): Promise<{ invoice: Invoice; botResults: BotSendResult[] }> => {
    const contact = contacts.find((c) => c.id === order.contactId);
    const items = order.lines
      .filter((ln) => ln.actualWeightKg > 0)
      .map((ln, idx) => {
        const prd = products.find((p) => p.id === ln.productId);
        const rolls = order.scannedRolls.filter((r) => r.lineId === ln.id);
        const qty = Number(ln.actualWeightKg.toFixed(2));
        const unitPrice = Number(ln.unitPrice) || 0;
        const gross = Math.round(qty * unitPrice);
        const discountAmount = Math.round((gross * (ln.discountPercent || 0)) / 100);
        const afterDiscount = Math.max(0, gross - discountAmount);
        const taxAmount = Math.round((afterDiscount * (ln.taxPercent || 0)) / 100);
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
          discountPercent: ln.discountPercent || 0,
          discountAmount,
          taxPercent: ln.taxPercent || 0,
          taxAmount,
          totalPrice,
          description: `بیجک #${order.dispatchNumber} (${rolls.length} ${pkgLabel}${uniqueColors.length ? ` - ${uniqueColors.join('، ')}` : ''})`,
          fabricDetails: {
            rollCount: rolls.length,
            packageType: pkgLabel,
            colors: uniqueColors,
            dispatchNumber: order.dispatchNumber,
            rolls: rolls.map((r) => ({
              qrCode: r.qrCode,
              colorName: r.colorName,
              packageType: r.packageType,
              weightKg: r.weightKg,
              warehousePath: r.warehousePath,
            })),
          },
        };
      });

    const subTotal = items.reduce((s, it) => s + Math.round(it.quantity * it.unitPrice), 0);
    const totalItemsDiscount = items.reduce((s, it) => s + it.discountAmount, 0);
    const totalTax = items.reduce((s, it) => s + it.taxAmount, 0);
    const grandTotal = items.reduce((s, it) => s + it.totalPrice, 0);

    const settlement: MultiSettlement = options?.settlement || {
      cashPayments: [],
      bankPayments: [],
      chequePayments: [],
      creditAmount: grandTotal,
      discountAmount: 0,
    };

    const createdInvoice = addInvoice({
      type: 'sales',
      date: getCurrentShamsiDate(),
      contactId: order.contactId,
      contactName: contact?.name || order.contactName,
      contactPhone: contact?.mobile || contact?.phone || order.contactPhone,
      contactAddress: contact?.address,
      contactEconomicCode: contact?.economicCode,
      items,
      totalItemsDiscount,
      totalInvoiceDiscount: 0,
      totalTax,
      subTotal,
      grandTotal,
      settlement,
      notes:
        options?.invoiceNotes ||
        `صادر شده خودکار بر مبنای حواله خروج / بیجک انبار #${order.dispatchNumber}${order.notes ? ' - ' + order.notes : ''}`,
      dispatchOrderId: order.id,
      dispatchNumber: order.dispatchNumber,
    });

    const scannedIds = new Set(order.scannedRolls.map((r) => r.labelId));
    setFabricLabels((prev) =>
      prev.map((l) => (scannedIds.has(l.id) ? { ...l, finalInvoiceId: createdInvoice.id } : l))
    );

    let botResults: BotSendResult[] = [];
    const shouldSendCustomerBot =
      options?.sendToCustomerBot !== undefined
        ? options.sendToCustomerBot
        : Boolean(settings.botBackup?.autoSendInvoiceToCustomerBot ?? true);

    if (shouldSendCustomerBot && settings.botBackup && contact) {
      botResults = await dispatchFinalInvoiceToCustomerBots(
        settings.botBackup,
        createdInvoice,
        contact,
        settings
      );
      void refreshServerDiagnostics();
    }

    const anyBotSuccess = botResults.some((r) => r.success);
    setDispatchOrders((prev) =>
      prev.map((d) =>
        d.id === order.id
          ? {
              ...d,
              status: 'invoiced',
              finalInvoiceId: createdInvoice.id,
              finalInvoiceNumber: createdInvoice.invoiceNumber,
              customerBotSent: anyBotSuccess || d.customerBotSent,
              customerBotSentAt: anyBotSuccess ? new Date().toLocaleTimeString('fa-IR') : d.customerBotSentAt,
            }
          : d
      )
    );

    return { invoice: createdInvoice, botResults };
  };

  const finalizeWarehouseDispatch = async (
    dispatchId: string,
    clerkName: string,
    warehouseNotes?: string
  ): Promise<{
    success: boolean;
    message: string;
    finalInvoice?: Invoice;
    botResults?: BotSendResult[];
  }> => {
    const order = dispatchOrders.find((d) => d.id === dispatchId);
    if (!order) return { success: false, message: 'حواله خروج یافت نشد.' };
    if (order.scannedRolls.length === 0) {
      return { success: false, message: 'هنوز هیچ طاقه یا کامپکتی برای این بیجک اسکن نشده است.' };
    }

    const nowShamsi = getCurrentShamsiDate();
    const scannedIds = new Set(order.scannedRolls.map((r) => r.labelId));

    // 1. Mark scanned labels as physically dispatched & permanently lock them as single-use consumed barcodes
    const activeYear = settings.financialYear || '1404';
    const dispatchedLabelsSnapshot = fabricLabels.filter((l) => scannedIds.has(l.id));
    setFabricLabels((prev) =>
      prev.map((l) =>
        scannedIds.has(l.id)
          ? {
              ...l,
              status: 'dispatched',
              dispatchOrderId: order.id,
              dispatchNumber: order.dispatchNumber,
              dispatchedDate: nowShamsi,
              dispatchedToContactId: order.contactId,
              dispatchedToContactName: order.contactName,
            }
          : l
      )
    );
    if (dispatchedLabelsSnapshot.length > 0) {
      setConsumedBarcodes((prev) => {
        const existingNorm = new Set(prev.map((c) => c.normalizedCode));
        const additions = dispatchedLabelsSnapshot
          .filter((l) => !existingNorm.has(normalizeBarcode(l.qrCode)))
          .map((l) =>
            buildConsumedBarcodeRecord(
              {
                ...l,
                dispatchOrderId: order.id,
                dispatchNumber: order.dispatchNumber,
                dispatchedDate: nowShamsi,
                dispatchedToContactName: order.contactName,
              },
              activeYear,
              nowShamsi
            )
          );
        return additions.length > 0 ? [...additions, ...prev] : prev;
      });
    }

    // 2. Deduct exact scanned weights from product stockQuantity
    const deductByProduct = new Map<string, number>();
    order.scannedRolls.forEach((r) => {
      deductByProduct.set(r.productId, (deductByProduct.get(r.productId) || 0) + (Number(r.weightKg) || 0));
    });
    setProducts((prev) =>
      prev.map((p) => {
        const deductKg = deductByProduct.get(p.id);
        if (!deductKg) return p;
        return {
          ...p,
          stockQuantity: Number(Math.max(0, p.stockQuantity - deductKg).toFixed(2)),
        };
      })
    );

    // 3. Update dispatch order to warehouse_finalized
    const finalizedOrder: DispatchOrder = {
      ...order,
      status: 'warehouse_finalized',
      warehouseClerkName: clerkName || 'انباردار',
      warehouseNotes,
      warehouseFinalizedAt: new Date().toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' }),
    };

    knownCartableSignaturesRef.current.dispatchStatuses.set(dispatchId, 'warehouse_finalized');
    setDispatchOrders((prev) => prev.map((d) => (d.id === dispatchId ? finalizedOrder : d)));

    pushCartableNotification({
      category: 'warehouse_dispatch',
      title: `خروج انبار نهایی شد (#${order.dispatchNumber})`,
      body: `${order.scannedRolls.length} طاقه برای ${order.contactName} توسط ${clerkName || 'انباردار'} نهایی گردید.`,
      targetTab: 'warehouses',
      targetEntityId: order.id,
    });

    // 3.5 Auto-dispatch finalized barcode exit PNG (STRICTLY NO PRICE) to factory exit groups
    let factoryExitBotResults: BotSendResult[] = [];
    const shouldSendFactoryExit = Boolean(
      settings.botBackup && settings.botBackup.autoSendFinalizedExitToFactoryBot !== false
    );
    if (shouldSendFactoryExit && settings.botBackup) {
      factoryExitBotResults = await dispatchFinalizedExitToFactoryBots(
        settings.botBackup,
        finalizedOrder,
        settings.companyName || 'حسابداری مِه'
      );
      if (factoryExitBotResults.some((r) => r.success)) {
        const sentAt = new Date().toLocaleTimeString('fa-IR');
        finalizedOrder.finalizedExitSentToBot = true;
        finalizedOrder.finalizedExitSentAt = sentAt;
        setDispatchOrders((prev) =>
          prev.map((d) =>
            d.id === dispatchId
              ? { ...d, finalizedExitSentToBot: true, finalizedExitSentAt: sentAt }
              : d
          )
        );
      }
      void refreshServerDiagnostics();
    }

    // 4. Auto-issue sales invoice ONLY when ALL dispatch rows & products match scanned rolls exactly
    const lineIds = new Set(order.lines.map((ln) => ln.id));
    const hasUnexpectedRoll = order.scannedRolls.some((r) => !lineIds.has(r.lineId));
    const isExactMatch =
      order.lines.length > 0 &&
      !hasUnexpectedRoll &&
      order.lines.every((ln) => {
        const lineRolls = order.scannedRolls.filter((r) => r.lineId === ln.id);
        const productMatches = lineRolls.every((r) => r.productId === ln.productId);
        const expectedCount = Number(ln.requestedCount) || 0;
        if (expectedCount > 0) {
          return productMatches && lineRolls.length === expectedCount;
        }
        return productMatches && lineRolls.length > 0;
      });

    if (finalizedOrder.autoIssueInvoiceOnFinalize && isExactMatch) {
      const { invoice, botResults } = await createAndDispatchFinalInvoice(finalizedOrder, {
        sendToCustomerBot: Boolean(settings.botBackup?.autoSendInvoiceToCustomerBot ?? true),
      });
      return {
        success: true,
        message: `خروج انبار نهایی شد و به دلیل تطابق دقیق کالاها و ردیف‌ها، فاکتور فروش #${invoice.invoiceNumber} به‌صورت خودکار صادر گردید${
          botResults.some((r) => r.success) ? ' و فایل فاکتور در ربات برای مشتری ارسال شد.' : '.'
        }`,
        finalInvoice: invoice,
        botResults,
      };
    }

    if (finalizedOrder.autoIssueInvoiceOnFinalize && !isExactMatch) {
      return {
        success: true,
        message:
          'رسید خروج انبار نهایی شد، اما به دلیل عدم تطابق دقیق تعداد یا ردیف کالاهای اسکن‌شده با حواله، فاکتور فروش به‌صورت خودکار صادر نشد؛ می‌توانید پس از بررسی، فاکتور فروش را به‌صورت دستی ثبت کنید.',
      };
    }

    return {
      success: true,
      message: 'خروج طاقه‌ها از انبار با موفقیت نهایی شد و وزن‌های دقیق جهت صدور فاکتور آماده گردید.',
    };
  };

  const issueFinalInvoiceFromDispatch = async (
    dispatchId: string,
    options?: {
      settlement?: MultiSettlement;
      invoiceNotes?: string;
      sendToCustomerBot?: boolean;
    }
  ): Promise<{
    success: boolean;
    message: string;
    invoice?: Invoice;
    botResults?: BotSendResult[];
  }> => {
    const order = dispatchOrders.find((d) => d.id === dispatchId);
    if (!order) return { success: false, message: 'حواله خروج یافت نشد.' };
    if (order.status === 'invoiced' && order.finalInvoiceId) {
      return { success: false, message: `قبلاً فاکتور شماره #${order.finalInvoiceNumber} برای این بیجک صادر شده است.` };
    }
    if (order.status !== 'warehouse_finalized') {
      return { success: false, message: 'ابتدا باید انباردار اسکن طاقه‌ها و خروج از انبار را نهایی کند.' };
    }

    const { invoice, botResults } = await createAndDispatchFinalInvoice(order, options);
    return {
      success: true,
      message: `فاکتور نهایی #${invoice.invoiceNumber} بر اساس وزن‌های واقعی انبار صادر شد.`,
      invoice,
      botResults,
    };
  };

  const completeDispatchWithInvoice = async (
    dispatchId: string,
    invoice: Invoice,
    clerkName?: string
  ): Promise<{ botResults: BotSendResult[] }> => {
    const order = dispatchOrders.find((d) => d.id === dispatchId);
    if (!order) return { botResults: [] };

    const nowShamsi = getCurrentShamsiDate();
    const scannedIds = new Set(order.scannedRolls.map((r) => r.labelId));
    const alreadyFinalized = order.status === 'warehouse_finalized' || order.status === 'invoiced';

    // 1. Mark scanned labels as dispatched (if not already finalized), attach finalInvoiceId, and lock permanently as single-use
    if (scannedIds.size > 0) {
      const activeYear = settings.financialYear || '1404';
      const dispatchedLabelsSnapshot = fabricLabels.filter((l) => scannedIds.has(l.id));
      setFabricLabels((prev) =>
        prev.map((l) => {
          if (!scannedIds.has(l.id)) return l;
          if (alreadyFinalized) {
            return { ...l, finalInvoiceId: invoice.id };
          }
          return {
            ...l,
            status: 'dispatched',
            dispatchOrderId: order.id,
            dispatchNumber: order.dispatchNumber,
            dispatchedDate: nowShamsi,
            dispatchedToContactId: order.contactId,
            dispatchedToContactName: order.contactName,
            finalInvoiceId: invoice.id,
          };
        })
      );
      if (dispatchedLabelsSnapshot.length > 0) {
        setConsumedBarcodes((prev) => {
          const existingMap = new Map<string, ConsumedBarcodeRecord>(
            prev.map((c) => [c.normalizedCode, c])
          );
          dispatchedLabelsSnapshot.forEach((l) => {
            const norm = normalizeBarcode(l.qrCode);
            const prevRec = existingMap.get(norm);
            if (prevRec) {
              existingMap.set(norm, { ...prevRec, invoiceNumber: invoice.invoiceNumber });
            } else {
              existingMap.set(
                norm,
                buildConsumedBarcodeRecord(
                  {
                    ...l,
                    dispatchOrderId: order.id,
                    dispatchNumber: order.dispatchNumber,
                    dispatchedDate: nowShamsi,
                    dispatchedToContactName: order.contactName,
                  },
                  activeYear,
                  nowShamsi,
                  invoice.invoiceNumber
                )
              );
            }
          });
          return Array.from(existingMap.values());
        });
      }
    }

    // 2. Deduct exact scanned weights from product stockQuantity ONLY if warehouse hadn't already finalized
    if (!alreadyFinalized && order.scannedRolls.length > 0) {
      const deductByProduct = new Map<string, number>();
      order.scannedRolls.forEach((r) => {
        deductByProduct.set(
          r.productId,
          (deductByProduct.get(r.productId) || 0) + (Number(r.weightKg) || 0)
        );
      });
      setProducts((prev) =>
        prev.map((p) => {
          const deductKg = deductByProduct.get(p.id);
          if (!deductKg) return p;
          return {
            ...p,
            stockQuantity: Number(Math.max(0, p.stockQuantity - deductKg).toFixed(2)),
          };
        })
      );
    }

    // 3. Mark dispatch order as invoiced immediately
    knownCartableSignaturesRef.current.dispatchStatuses.set(dispatchId, 'invoiced');
    const finalizedAt =
      order.warehouseFinalizedAt ||
      new Date().toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' });
    setDispatchOrders((prev) =>
      prev.map((d) =>
        d.id === dispatchId
          ? {
              ...d,
              status: 'invoiced',
              warehouseClerkName: d.warehouseClerkName || clerkName || 'ثبت مستقیم در فاکتور',
              warehouseFinalizedAt: finalizedAt,
              finalInvoiceId: invoice.id,
              finalInvoiceNumber: invoice.invoiceNumber,
            }
          : d
      )
    );

    // 4. Send final invoice file to customer bot if configured
    let botResults: BotSendResult[] = [];
    const contact = contacts.find((c) => c.id === invoice.contactId || c.id === order.contactId);
    const shouldSendCustomerBot = Boolean(settings.botBackup?.autoSendInvoiceToCustomerBot ?? true);
    if (shouldSendCustomerBot && settings.botBackup && contact) {
      botResults = await dispatchFinalInvoiceToCustomerBots(
        settings.botBackup,
        invoice,
        contact,
        settings
      );
      void refreshServerDiagnostics();
      if (botResults.some((r) => r.success)) {
        setDispatchOrders((prev) =>
          prev.map((d) =>
            d.id === dispatchId
              ? {
                  ...d,
                  customerBotSent: true,
                  customerBotSentAt: new Date().toLocaleTimeString('fa-IR'),
                }
              : d
          )
        );
      }
    }

    return { botResults };
  };

  const resendBijakToWarehouseBot = async (dispatchId: string): Promise<BotSendResult[]> => {
    const order = dispatchOrders.find((d) => d.id === dispatchId);
    if (!order || !settings.botBackup) return [];
    const results = await dispatchBijakToWarehouseBots(
      settings.botBackup,
      order,
      settings.companyName || 'حسابداری مِه'
    );
    if (results.some((r) => r.success)) {
      setDispatchOrders((prev) =>
        prev.map((d) =>
          d.id === dispatchId
            ? { ...d, bijakSentToBot: true, bijakSentAt: new Date().toLocaleTimeString('fa-IR') }
            : d
        )
      );
    }
    void refreshServerDiagnostics();
    return results;
  };

  const resendFinalizedExitToFactoryBot = async (dispatchId: string): Promise<BotSendResult[]> => {
    const order = dispatchOrders.find((d) => d.id === dispatchId);
    if (!order || !settings.botBackup || order.scannedRolls.length === 0) return [];
    const results = await dispatchFinalizedExitToFactoryBots(
      settings.botBackup,
      order,
      settings.companyName || 'حسابداری مِه'
    );
    if (results.some((r) => r.success)) {
      setDispatchOrders((prev) =>
        prev.map((d) =>
          d.id === dispatchId
            ? {
                ...d,
                finalizedExitSentToBot: true,
                finalizedExitSentAt: new Date().toLocaleTimeString('fa-IR'),
              }
            : d
        )
      );
    }
    void refreshServerDiagnostics();
    return results;
  };

  const resendInvoiceToCustomerBot = async (invoiceId: string): Promise<BotSendResult[]> => {
    const inv = invoices.find((i) => i.id === invoiceId);
    if (!inv || !settings.botBackup) return [];
    const contact = contacts.find((c) => c.id === inv.contactId);
    const results = await dispatchFinalInvoiceToCustomerBots(
      settings.botBackup,
      inv,
      contact,
      settings
    );
    if (inv.dispatchOrderId && results.some((r) => r.success)) {
      setDispatchOrders((prev) =>
        prev.map((d) =>
          d.id === inv.dispatchOrderId
            ? { ...d, customerBotSent: true, customerBotSentAt: new Date().toLocaleTimeString('fa-IR') }
            : d
        )
      );
    }
    void refreshServerDiagnostics();
    return results;
  };

  return (
    <AccountingContext.Provider
      value={{
        settings,
        updateSettings,
        chartOfAccounts,
        addAccountCategory,
        updateAccountCategory,
        deleteAccountCategory,
        restoreStandardIranianAccounts,
        contacts,
        addContact,
        updateContact,
        deleteContact,
        bankAccounts,
        addBankAccount,
        updateBankAccount,
        deleteBankAccount,
        productCategories,
        addProductCategory,
        updateProductCategory,
        deleteProductCategory,
        products,
        addProduct,
        updateProduct,
        deleteProduct,
        performStocktaking,
        performLabelStocktaking,
        vouchers,
        addVoucher,
        updateVoucher,
        deleteVoucher,
        invoices,
        addInvoice,
        updateInvoice,
        deleteInvoice,
        expenses,
        addExpense,
        updateExpense,
        deleteExpense,
        cheques,
        addCheque,
        updateCheque,
        deleteCheque,
        depositCheque,
        endorseCheque,
        passCheque,
        bounceCheque,
        returnCheque,
        batchOperateCheques,
        checkAndDispatchChequeAlerts,
        financialTransactions,
        addFinancialTransaction,
        deleteFinancialTransaction,
        paymentApprovals,
        submitPaymentForApproval,
        approvePaymentRequest,
        rejectPaymentRequest,
        deletePaymentApproval,
        notifications,
        unreadNotificationCount,
        markNotificationRead,
        markAllNotificationsRead,
        clearNotifications,
        sendTestOsNotification,
        financialYears,
        createNewFinancialYear,
        closeFinancialYear,
        switchFinancialYear,
        recordPartnerTransaction,
        resetToDefaultData,
        runSampleAccountingScenario,
        clearAllDataToZero,
        exportDatabaseSQL,
        importDatabaseSQL,
        exportDatabaseJSON,
        importDatabaseJSON,
        autoBackupSnapshots,
        createBackupSnapshot,
        restoreSnapshot,
        deleteSnapshot,
        clearAllSnapshots,
        exportSnapshotSQL,
        exportSnapshotJSON,
        lastBackupTime,
        triggerBotBackupNow,
        serverSyncStatus,
        lastServerSyncTime,
        syncWithServer,
        dbEngineInfo,
        botBackupLogs,
        syncMutations,
        refreshServerDiagnostics,
        warehouses,
        addWarehouse,
        updateWarehouse,
        deleteWarehouse,
        fabricLabels,
        consumedBarcodes,
        addFabricLabel,
        addFabricLabelsBatch,
        addFabricLabelsBatchValidated,
        updateFabricLabel,
        deleteFabricLabel,
        transferFabricLabelsWarehouse,
        warehouseReceipts,
        warehouseTransfers,
        createWarehouseReceipt,
        addRollToWarehouseReceipt,
        removeItemFromWarehouseReceipt,
        updateWarehouseReceiptMeta,
        deleteWarehouseReceipt,
        createWarehouseTransfer,
        dispatchOrders,
        createDispatchOrder,
        updateDispatchOrder,
        deleteDispatchOrder,
        scanLabelForDispatch,
        unscanLabelFromDispatch,
        finalizeWarehouseDispatch,
        issueFinalInvoiceFromDispatch,
        completeDispatchWithInvoice,
        resendBijakToWarehouseBot,
        resendFinalizedExitToFactoryBot,
        resendInvoiceToCustomerBot,
      }}
    >
      {children}
    </AccountingContext.Provider>
  );
};

export const useAccounting = () => {
  const context = useContext(AccountingContext);
  if (!context) {
    throw new Error('useAccounting must be used within an AccountingProvider');
  }
  return context;
};
