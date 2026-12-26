/**
 * Unified PostgreSQL Database Engine for Persian Accounting System ("حسابداری مِه")
 * -----------------------------------------------------------------------------
 * Supports TWO seamless PostgreSQL backends through a single ACID-safe API:
 *   1. External PostgreSQL Server (`pg` Pool) when DATABASE_URL or PGHOST/SQL_HOST is set.
 *   2. Embedded Zero-Download PostgreSQL (`@electric-sql/pglite`) stored in DATA_DIR/pgdata
 *      for standalone Windows Electron Server and zero-config Linux installations.
 *
 * Features:
 *   - Normalized relational PostgreSQL schema with JSONB payloads + relational columns
 *   - Automatic one-time migration from legacy data/database.json & license.json
 *   - Serialized chronological mutation queue ("با تقدم و تأخر") with seq_id & version
 *   - Conflict-free multi-client merge when concurrent clients sync from older baseVersion
 *   - PostgreSQL storage for backup snapshots, bot backup logs, and server-side scheduler
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const COLLECTIONS = [
  { key: 'accounts', table: 'chart_of_accounts' },
  { key: 'contacts', table: 'contacts' },
  { key: 'bankAccounts', table: 'bank_accounts' },
  { key: 'categories', table: 'product_categories' },
  { key: 'products', table: 'products' },
  { key: 'invoices', table: 'invoices' },
  { key: 'vouchers', table: 'journal_vouchers' },
  { key: 'expenses', table: 'expenses' },
  { key: 'cheques', table: 'cheques' },
  { key: 'financialTransactions', table: 'financial_transactions' },
  { key: 'warehouses', table: 'warehouses' },
  { key: 'fabricLabels', table: 'fabric_labels' },
  { key: 'dispatchOrders', table: 'dispatch_orders' },
  { key: 'paymentApprovals', table: 'payment_approvals' },
  { key: 'backups', table: 'backup_snapshots' },
];

function sha256HexNode(str) {
  return crypto.createHash('sha256').update(String(str), 'utf8').digest('hex');
}

function hashPasswordScrypt(password) {
  const pwd = String(password || '');
  if (pwd.length < 8) {
    throw new Error('رمز عبور باید حداقل ۸ کاراکتر باشد.');
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(pwd, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

function verifyPasswordScrypt(password, storedHash) {
  try {
    const parts = String(storedHash || '').split('$');
    if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
    const [, salt, hexHash] = parts;
    if (!salt || !hexHash) return false;
    const derived = crypto.scryptSync(String(password || ''), salt, 64);
    const expected = Buffer.from(hexHash, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

const ALL_SECTIONS = [
  'dashboard',
  'invoices',
  'warehouses',
  'expenses',
  'financial_ops',
  'contacts',
  'banks',
  'products',
  'accounting',
  'reports',
  'settings',
  'users_audit',
];

function getDefaultPermissionsForRole(role) {
  if (role === 'admin') {
    return {
      sections: [...ALL_SECTIONS],
      canCreate: true,
      canEdit: true,
      canDelete: true,
      canApprovePayments: true,
      canManageWarehouses: true,
      canExportReports: true,
      canManageUsers: true,
      canManageBackupAndYearEnd: true,
    };
  }
  if (role === 'accountant') {
    return {
      sections: ['dashboard', 'invoices', 'expenses', 'financial_ops', 'contacts', 'banks', 'products', 'accounting', 'reports'],
      canCreate: true,
      canEdit: true,
      canDelete: false,
      canApprovePayments: false,
      canManageWarehouses: false,
      canExportReports: true,
      canManageUsers: false,
      canManageBackupAndYearEnd: false,
    };
  }
  if (role === 'warehouse') {
    return {
      sections: ['dashboard', 'warehouses', 'products'],
      canCreate: true,
      canEdit: true,
      canDelete: false,
      canApprovePayments: false,
      canManageWarehouses: true,
      canExportReports: true,
      canManageUsers: false,
      canManageBackupAndYearEnd: false,
    };
  }
  if (role === 'sales') {
    return {
      sections: ['dashboard', 'invoices', 'contacts', 'products', 'warehouses'],
      canCreate: true,
      canEdit: false,
      canDelete: false,
      canApprovePayments: false,
      canManageWarehouses: false,
      canExportReports: false,
      canManageUsers: false,
      canManageBackupAndYearEnd: false,
    };
  }
  return {
    sections: ['dashboard', 'reports'],
    canCreate: false,
    canEdit: false,
    canDelete: false,
    canApprovePayments: false,
    canManageWarehouses: false,
    canExportReports: true,
    canManageUsers: false,
    canManageBackupAndYearEnd: false,
  };
}

function sanitizePermissions(role, rawPerms) {
  const normalizedRole = ['admin', 'accountant', 'warehouse', 'sales', 'viewer'].includes(role)
    ? role
    : 'viewer';
  if (normalizedRole === 'admin') {
    return getDefaultPermissionsForRole('admin');
  }
  const defaults = getDefaultPermissionsForRole(normalizedRole);
  const src = rawPerms && typeof rawPerms === 'object' ? rawPerms : defaults;
  const sections = Array.isArray(src.sections)
    ? Array.from(new Set(src.sections.filter((s) => ALL_SECTIONS.includes(s))))
    : defaults.sections;
  return {
    sections: sections.length > 0 ? sections : ['dashboard'],
    canCreate: Boolean(src.canCreate),
    canEdit: Boolean(src.canEdit),
    canDelete: Boolean(src.canDelete),
    canApprovePayments: Boolean(src.canApprovePayments),
    canManageWarehouses: Boolean(src.canManageWarehouses),
    canExportReports: Boolean(src.canExportReports),
    canManageUsers: Boolean(src.canManageUsers),
    canManageBackupAndYearEnd: Boolean(src.canManageBackupAndYearEnd),
  };
}

const ALLOWED_SQL_BACKUP_TABLES = new Set([
  'company_state',
  'chart_of_accounts',
  'contacts',
  'bank_accounts',
  'product_categories',
  'products',
  'invoices',
  'journal_vouchers',
  'expenses',
  'cheques',
  'financial_transactions',
  'warehouses',
  'fabric_labels',
  'dispatch_orders',
  'payment_approvals',
]);

function sqlQuoteNode(val) {
  return `'${String(val ?? '').replace(/'/g, "''")}'`;
}

function sqlJsonbNode(obj) {
  return `${sqlQuoteNode(JSON.stringify(obj ?? {}))}::jsonb`;
}

function sqlNumNode(val) {
  const n = Number(val ?? 0);
  return Number.isFinite(n) ? String(n) : '0';
}

function buildPostgresSqlDumpFromSnapshot(snapshot) {
  const companyName = String(snapshot.settings?.companyName || 'حسابداری مِه').replace(/[\r\n]/g, ' ');
  const nowIso = new Date().toISOString();
  const lines = [
    '-- ============================================================================',
    '-- HESABDARI_MEH_POSTGRESQL_DUMP v2.0',
    `-- Company: ${companyName}`,
    `-- ExportDate: ${nowIso}`,
    `-- FinancialYear: ${snapshot.settings?.financialYear || ''}`,
    `-- Version: ${snapshot.version || 1}`,
    '-- Engine: PostgreSQL (psql / pgAdmin / Hesabdari Meh Compatible)',
    '-- ============================================================================',
    '',
    'BEGIN;',
    '',
    'CREATE TABLE IF NOT EXISTS company_state (id INTEGER PRIMARY KEY, version BIGINT NOT NULL DEFAULT 1, last_updated TIMESTAMPTZ NOT NULL DEFAULT NOW(), settings JSONB NOT NULL, financial_years JSONB NOT NULL, license JSONB NOT NULL DEFAULT \'{}\'::jsonb);',
    'CREATE TABLE IF NOT EXISTS chart_of_accounts (id TEXT PRIMARY KEY, code TEXT, title TEXT, level TEXT, sort_order INTEGER NOT NULL DEFAULT 0, version BIGINT NOT NULL DEFAULT 1, is_deleted BOOLEAN NOT NULL DEFAULT FALSE, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), payload JSONB NOT NULL);',
    'CREATE TABLE IF NOT EXISTS contacts (id TEXT PRIMARY KEY, code TEXT, name TEXT, type TEXT, sort_order INTEGER NOT NULL DEFAULT 0, version BIGINT NOT NULL DEFAULT 1, is_deleted BOOLEAN NOT NULL DEFAULT FALSE, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), payload JSONB NOT NULL);',
    'CREATE TABLE IF NOT EXISTS bank_accounts (id TEXT PRIMARY KEY, code TEXT, title TEXT, type TEXT, initial_balance NUMERIC NOT NULL DEFAULT 0, sort_order INTEGER NOT NULL DEFAULT 0, version BIGINT NOT NULL DEFAULT 1, is_deleted BOOLEAN NOT NULL DEFAULT FALSE, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), payload JSONB NOT NULL);',
    'CREATE TABLE IF NOT EXISTS product_categories (id TEXT PRIMARY KEY, code TEXT, title TEXT, sort_order INTEGER NOT NULL DEFAULT 0, version BIGINT NOT NULL DEFAULT 1, is_deleted BOOLEAN NOT NULL DEFAULT FALSE, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), payload JSONB NOT NULL);',
    'CREATE TABLE IF NOT EXISTS products (id TEXT PRIMARY KEY, code TEXT, title TEXT, stock_quantity NUMERIC NOT NULL DEFAULT 0, buy_price NUMERIC NOT NULL DEFAULT 0, sale_price NUMERIC NOT NULL DEFAULT 0, sort_order INTEGER NOT NULL DEFAULT 0, version BIGINT NOT NULL DEFAULT 1, is_deleted BOOLEAN NOT NULL DEFAULT FALSE, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), payload JSONB NOT NULL);',
    'CREATE TABLE IF NOT EXISTS invoices (id TEXT PRIMARY KEY, invoice_number BIGINT NOT NULL DEFAULT 0, type TEXT, contact_id TEXT, date TEXT, grand_total NUMERIC NOT NULL DEFAULT 0, sort_order INTEGER NOT NULL DEFAULT 0, version BIGINT NOT NULL DEFAULT 1, is_deleted BOOLEAN NOT NULL DEFAULT FALSE, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), payload JSONB NOT NULL);',
    'CREATE TABLE IF NOT EXISTS journal_vouchers (id TEXT PRIMARY KEY, voucher_number BIGINT NOT NULL DEFAULT 0, type TEXT, date TEXT, sort_order INTEGER NOT NULL DEFAULT 0, version BIGINT NOT NULL DEFAULT 1, is_deleted BOOLEAN NOT NULL DEFAULT FALSE, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), payload JSONB NOT NULL);',
    'CREATE TABLE IF NOT EXISTS expenses (id TEXT PRIMARY KEY, expense_number BIGINT NOT NULL DEFAULT 0, account_code TEXT, date TEXT, amount NUMERIC NOT NULL DEFAULT 0, sort_order INTEGER NOT NULL DEFAULT 0, version BIGINT NOT NULL DEFAULT 1, is_deleted BOOLEAN NOT NULL DEFAULT FALSE, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), payload JSONB NOT NULL);',
    'CREATE TABLE IF NOT EXISTS cheques (id TEXT PRIMARY KEY, cheque_number TEXT, type TEXT, status TEXT, due_date TEXT, amount NUMERIC NOT NULL DEFAULT 0, sort_order INTEGER NOT NULL DEFAULT 0, version BIGINT NOT NULL DEFAULT 1, is_deleted BOOLEAN NOT NULL DEFAULT FALSE, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), payload JSONB NOT NULL);',
    'CREATE TABLE IF NOT EXISTS financial_transactions (id TEXT PRIMARY KEY, transaction_number BIGINT NOT NULL DEFAULT 0, type TEXT, date TEXT, amount NUMERIC NOT NULL DEFAULT 0, sort_order INTEGER NOT NULL DEFAULT 0, version BIGINT NOT NULL DEFAULT 1, is_deleted BOOLEAN NOT NULL DEFAULT FALSE, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), payload JSONB NOT NULL);',
    'CREATE TABLE IF NOT EXISTS warehouses (id TEXT PRIMARY KEY, code TEXT, name TEXT, parent_id TEXT, sort_order INTEGER NOT NULL DEFAULT 0, version BIGINT NOT NULL DEFAULT 1, is_deleted BOOLEAN NOT NULL DEFAULT FALSE, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), payload JSONB NOT NULL);',
    'CREATE TABLE IF NOT EXISTS fabric_labels (id TEXT PRIMARY KEY, qr_code TEXT, product_id TEXT, warehouse_id TEXT, status TEXT, weight_kg NUMERIC NOT NULL DEFAULT 0, sort_order INTEGER NOT NULL DEFAULT 0, version BIGINT NOT NULL DEFAULT 1, is_deleted BOOLEAN NOT NULL DEFAULT FALSE, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), payload JSONB NOT NULL);',
    'CREATE TABLE IF NOT EXISTS dispatch_orders (id TEXT PRIMARY KEY, dispatch_number BIGINT NOT NULL DEFAULT 0, contact_id TEXT, status TEXT, date TEXT, sort_order INTEGER NOT NULL DEFAULT 0, version BIGINT NOT NULL DEFAULT 1, is_deleted BOOLEAN NOT NULL DEFAULT FALSE, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), payload JSONB NOT NULL);',
    'CREATE TABLE IF NOT EXISTS payment_approvals (id TEXT PRIMARY KEY, request_number BIGINT NOT NULL DEFAULT 0, status TEXT, date TEXT, amount NUMERIC NOT NULL DEFAULT 0, sort_order INTEGER NOT NULL DEFAULT 0, version BIGINT NOT NULL DEFAULT 1, is_deleted BOOLEAN NOT NULL DEFAULT FALSE, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), payload JSONB NOT NULL);',
    '',
    'TRUNCATE TABLE chart_of_accounts, contacts, bank_accounts, product_categories, products, invoices, journal_vouchers, expenses, cheques, financial_transactions, warehouses, fabric_labels, dispatch_orders, payment_approvals;',
    '',
    `INSERT INTO company_state (id, version, settings, financial_years) VALUES (1, ${sqlNumNode(snapshot.version || 1)}, ${sqlJsonbNode(snapshot.settings || {})}, ${sqlJsonbNode(snapshot.financialYears || [])}) ON CONFLICT (id) DO UPDATE SET version = EXCLUDED.version, last_updated = NOW(), settings = EXCLUDED.settings, financial_years = EXCLUDED.financial_years;`,
    '',
  ];

  const appendRows = (table, rows, columnsFn) => {
    (rows || []).forEach((item, idx) => {
      lines.push(columnsFn(item, idx));
    });
  };

  appendRows('chart_of_accounts', snapshot.accounts || snapshot.chartOfAccounts, (item, idx) =>
    `INSERT INTO chart_of_accounts (id, code, title, level, sort_order, payload) VALUES (${sqlQuoteNode(item.id)}, ${sqlQuoteNode(item.code)}, ${sqlQuoteNode(item.title)}, ${sqlQuoteNode(item.level || 'moein')}, ${idx}, ${sqlJsonbNode(item)}) ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload, sort_order = EXCLUDED.sort_order;`
  );
  appendRows('contacts', snapshot.contacts, (item, idx) =>
    `INSERT INTO contacts (id, code, name, type, sort_order, payload) VALUES (${sqlQuoteNode(item.id)}, ${sqlQuoteNode(item.code)}, ${sqlQuoteNode(item.name)}, ${sqlQuoteNode(item.type || 'customer')}, ${idx}, ${sqlJsonbNode(item)}) ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload, sort_order = EXCLUDED.sort_order;`
  );
  appendRows('bank_accounts', snapshot.bankAccounts, (item, idx) =>
    `INSERT INTO bank_accounts (id, code, title, type, initial_balance, sort_order, payload) VALUES (${sqlQuoteNode(item.id)}, ${sqlQuoteNode(item.code)}, ${sqlQuoteNode(item.title)}, ${sqlQuoteNode(item.type || 'bank')}, ${sqlNumNode(item.initialBalance)}, ${idx}, ${sqlJsonbNode(item)}) ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload, sort_order = EXCLUDED.sort_order;`
  );
  appendRows('product_categories', snapshot.categories || snapshot.productCategories, (item, idx) =>
    `INSERT INTO product_categories (id, code, title, sort_order, payload) VALUES (${sqlQuoteNode(item.id)}, ${sqlQuoteNode(item.code)}, ${sqlQuoteNode(item.title)}, ${idx}, ${sqlJsonbNode(item)}) ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload, sort_order = EXCLUDED.sort_order;`
  );
  appendRows('products', snapshot.products, (item, idx) =>
    `INSERT INTO products (id, code, title, stock_quantity, buy_price, sale_price, sort_order, payload) VALUES (${sqlQuoteNode(item.id)}, ${sqlQuoteNode(item.code)}, ${sqlQuoteNode(item.title)}, ${sqlNumNode(item.stockQuantity)}, ${sqlNumNode(item.buyPrice)}, ${sqlNumNode(item.salePrice)}, ${idx}, ${sqlJsonbNode(item)}) ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload, sort_order = EXCLUDED.sort_order;`
  );
  appendRows('invoices', snapshot.invoices, (item, idx) =>
    `INSERT INTO invoices (id, invoice_number, type, contact_id, date, grand_total, sort_order, payload) VALUES (${sqlQuoteNode(item.id)}, ${sqlNumNode(item.invoiceNumber)}, ${sqlQuoteNode(item.type)}, ${sqlQuoteNode(item.contactId)}, ${sqlQuoteNode(item.date)}, ${sqlNumNode(item.grandTotal)}, ${idx}, ${sqlJsonbNode(item)}) ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload, sort_order = EXCLUDED.sort_order;`
  );
  appendRows('journal_vouchers', snapshot.vouchers, (item, idx) =>
    `INSERT INTO journal_vouchers (id, voucher_number, type, date, sort_order, payload) VALUES (${sqlQuoteNode(item.id)}, ${sqlNumNode(item.voucherNumber)}, ${sqlQuoteNode(item.type)}, ${sqlQuoteNode(item.date)}, ${idx}, ${sqlJsonbNode(item)}) ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload, sort_order = EXCLUDED.sort_order;`
  );
  appendRows('expenses', snapshot.expenses, (item, idx) =>
    `INSERT INTO expenses (id, expense_number, account_code, date, amount, sort_order, payload) VALUES (${sqlQuoteNode(item.id)}, ${sqlNumNode(item.expenseNumber)}, ${sqlQuoteNode(item.accountCode)}, ${sqlQuoteNode(item.date)}, ${sqlNumNode(item.amount)}, ${idx}, ${sqlJsonbNode(item)}) ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload, sort_order = EXCLUDED.sort_order;`
  );
  appendRows('cheques', snapshot.cheques, (item, idx) =>
    `INSERT INTO cheques (id, cheque_number, type, status, due_date, amount, sort_order, payload) VALUES (${sqlQuoteNode(item.id)}, ${sqlQuoteNode(item.chequeNumber)}, ${sqlQuoteNode(item.type)}, ${sqlQuoteNode(item.status)}, ${sqlQuoteNode(item.dueDate)}, ${sqlNumNode(item.amount)}, ${idx}, ${sqlJsonbNode(item)}) ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload, sort_order = EXCLUDED.sort_order;`
  );
  appendRows('financial_transactions', snapshot.financialTransactions, (item, idx) =>
    `INSERT INTO financial_transactions (id, transaction_number, type, date, amount, sort_order, payload) VALUES (${sqlQuoteNode(item.id)}, ${sqlNumNode(item.transactionNumber)}, ${sqlQuoteNode(item.type)}, ${sqlQuoteNode(item.date)}, ${sqlNumNode(item.amount)}, ${idx}, ${sqlJsonbNode(item)}) ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload, sort_order = EXCLUDED.sort_order;`
  );
  appendRows('warehouses', snapshot.warehouses, (item, idx) =>
    `INSERT INTO warehouses (id, code, name, parent_id, sort_order, payload) VALUES (${sqlQuoteNode(item.id)}, ${sqlQuoteNode(item.code)}, ${sqlQuoteNode(item.name)}, ${sqlQuoteNode(item.parentId || '')}, ${idx}, ${sqlJsonbNode(item)}) ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload, sort_order = EXCLUDED.sort_order;`
  );
  appendRows('fabric_labels', snapshot.fabricLabels, (item, idx) =>
    `INSERT INTO fabric_labels (id, qr_code, product_id, warehouse_id, status, weight_kg, sort_order, payload) VALUES (${sqlQuoteNode(item.id)}, ${sqlQuoteNode(item.qrCode)}, ${sqlQuoteNode(item.productId)}, ${sqlQuoteNode(item.warehouseId)}, ${sqlQuoteNode(item.status)}, ${sqlNumNode(item.weightKg)}, ${idx}, ${sqlJsonbNode(item)}) ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload, sort_order = EXCLUDED.sort_order;`
  );
  appendRows('dispatch_orders', snapshot.dispatchOrders, (item, idx) =>
    `INSERT INTO dispatch_orders (id, dispatch_number, contact_id, status, date, sort_order, payload) VALUES (${sqlQuoteNode(item.id)}, ${sqlNumNode(item.dispatchNumber)}, ${sqlQuoteNode(item.contactId)}, ${sqlQuoteNode(item.status)}, ${sqlQuoteNode(item.date)}, ${idx}, ${sqlJsonbNode(item)}) ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload, sort_order = EXCLUDED.sort_order;`
  );
  appendRows('payment_approvals', snapshot.paymentApprovals, (item, idx) =>
    `INSERT INTO payment_approvals (id, request_number, status, date, amount, sort_order, payload) VALUES (${sqlQuoteNode(item.id)}, ${sqlNumNode(item.requestNumber)}, ${sqlQuoteNode(item.status)}, ${sqlQuoteNode(item.date)}, ${sqlNumNode(item.amount)}, ${idx}, ${sqlJsonbNode(item)}) ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload, sort_order = EXCLUDED.sort_order;`
  );

  lines.push('');
  lines.push('COMMIT;');
  lines.push('');
  return lines.join('\n');
}

function extractJsonbLiteralsNode(statement) {
  const results = [];
  let i = 0;
  const len = statement.length;
  while (i < len) {
    if (statement[i] === "'") {
      let buf = '';
      i += 1;
      while (i < len) {
        if (statement[i] === "'") {
          if (i + 1 < len && statement[i + 1] === "'") {
            buf += "'";
            i += 2;
            continue;
          }
          i += 1;
          break;
        }
        buf += statement[i];
        i += 1;
      }
      const rest = statement.slice(i, i + 16).trimStart().toLowerCase();
      if (rest.startsWith('::jsonb')) {
        results.push(buf);
      }
    } else {
      i += 1;
    }
  }
  return results;
}

function parsePostgresSqlDumpSafe(sqlText) {
  if (!sqlText || typeof sqlText !== 'string') {
    throw new Error('محتوای فایل SQL خالی یا نامعتبر است.');
  }
  const tables = {
    chart_of_accounts: [],
    contacts: [],
    bank_accounts: [],
    product_categories: [],
    products: [],
    invoices: [],
    journal_vouchers: [],
    expenses: [],
    cheques: [],
    financial_transactions: [],
    warehouses: [],
    fabric_labels: [],
    dispatch_orders: [],
    payment_approvals: [],
  };
  let settings = null;
  let financialYears = [];
  let parsedRows = 0;

  const processStmt = (stmt) => {
    const clean = stmt.trim();
    if (!clean || clean.startsWith('--')) return;
    const match = clean.match(/^INSERT\s+INTO\s+(?:public\.)?"?([a-z_]+)"?\s*\(/i);
    if (!match) return;
    const tableName = match[1].toLowerCase();
    if (!ALLOWED_SQL_BACKUP_TABLES.has(tableName)) return;

    const jsonbLiterals = extractJsonbLiteralsNode(clean);
    if (jsonbLiterals.length === 0) return;

    if (tableName === 'company_state') {
      try {
        const s = JSON.parse(jsonbLiterals[0]);
        if (s && typeof s === 'object') {
          settings = s;
          parsedRows += 1;
        }
        if (jsonbLiterals[1]) {
          const fy = JSON.parse(jsonbLiterals[1]);
          if (Array.isArray(fy)) financialYears = fy;
        }
      } catch {
        // skip
      }
      return;
    }

    try {
      const obj = JSON.parse(jsonbLiterals[jsonbLiterals.length - 1]);
      if (obj && typeof obj === 'object') {
        tables[tableName].push(obj);
        parsedRows += 1;
      }
    } catch {
      // skip
    }
  };

  let buffer = '';
  for (const line of sqlText.split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('--')) continue;
    buffer += (buffer ? ' ' : '') + line;
    if (t.endsWith(';')) {
      processStmt(buffer);
      buffer = '';
    }
  }
  if (buffer.trim()) processStmt(buffer);

  if (parsedRows === 0) {
    throw new Error('هیچ رکورد معتبر حسابداری در فایل SQL یافت نشد.');
  }

  return {
    settings: settings || getDefaultSettings(),
    financialYears: financialYears.length > 0 ? financialYears : getDefaultFinancialYears(),
    accounts: tables.chart_of_accounts,
    contacts: tables.contacts,
    bankAccounts: tables.bank_accounts,
    categories: tables.product_categories,
    products: tables.products,
    invoices: tables.invoices,
    vouchers: tables.journal_vouchers,
    expenses: tables.expenses,
    cheques: tables.cheques,
    financialTransactions: tables.financial_transactions,
    warehouses: tables.warehouses,
    fabricLabels: tables.fabric_labels,
    dispatchOrders: tables.dispatch_orders,
    paymentApprovals: tables.payment_approvals,
    forceReplace: true,
    dirtySettings: true,
    dirtyFinancialYears: true,
  };
}

function generateDeterministicServerId() {
  try {
    let machineId = '';
    if (fs.existsSync('/etc/machine-id')) {
      machineId = fs.readFileSync('/etc/machine-id', 'utf-8').trim();
    } else if (fs.existsSync('/var/lib/dbus/machine-id')) {
      machineId = fs.readFileSync('/var/lib/dbus/machine-id', 'utf-8').trim();
    }
    const rawTraits = [
      machineId || 'SERVER',
      os.hostname() || 'HOST',
      os.platform() || 'linux',
      os.arch() || 'x64',
      (os.cpus() && os.cpus()[0] && os.cpus()[0].model) || 'CPU',
    ].join('|');
    const digest = sha256HexNode('MEH_SERVER_FINGERPRINT_V1::' + rawTraits).toUpperCase();
    return `MEH-PC-${digest.slice(0, 4)}-${digest.slice(4, 8)}-${digest.slice(8, 12)}`;
  } catch {
    return 'MEH-PC-8A4F-29D1-7C3E';
  }
}

function getDefaultSettings() {
  return {
    companyName: 'حسابداری مِه',
    financialYear: '',
    tagline: 'سامانه یکپارچه و استاندارد مالی و بازرگانی',
    economicCode: '',
    nationalCode: '',
    registrationNumber: '',
    phone: '',
    mobile: '',
    address: '',
    postalCode: '',
    currency: 'تومان',
    enableTax: true,
    taxRate: 10,
    defaultTaxRate: 10,
    invoiceHeaderNote: 'فروش کالا و ارائه خدمات با رعایت کلیه استانداردهای مالی',
    invoiceFooterNote: 'از اعتماد و همکاری شما سپاسگزاریم.',
    autoGenerateVouchers: true,
    autoBackupOnClose: true,
    botBackup: {
      enabled: false,
      intervalHours: 6,
      telegramEnabled: false,
      telegramBotToken: '',
      telegramAdminChatIds: '',
      baleEnabled: false,
      baleBotToken: '',
      baleAdminChatIds: '',
      telegramWarehouseChatIds: '',
      baleWarehouseChatIds: '',
      autoSendBijakToWarehouseBot: true,
      autoSendInvoiceToCustomerBot: true,
    },
  };
}

function getDefaultFinancialYears() {
  return [
    {
      year: '1404',
      title: 'سال مالی ۱۴۰۴ (جاری)',
      startDate: '1404/01/01',
      endDate: '1404/12/29',
      isClosed: false,
      notes: 'سال مالی جاری سامانه',
    },
  ];
}

function resolvePgliteAssetDir() {
  const candidates = [
    path.join(__dirname, 'node_modules', '@electric-sql', 'pglite', 'dist'),
    path.join(process.cwd(), 'node_modules', '@electric-sql', 'pglite', 'dist'),
    path.join(__dirname, 'pglite-assets'),
    path.join(process.cwd(), 'pglite-assets'),
  ];
  if (process.resourcesPath) {
    candidates.unshift(
      path.join(process.resourcesPath, 'app.asar.unpacked', 'node_modules', '@electric-sql', 'pglite', 'dist'),
      path.join(process.resourcesPath, 'pglite-assets')
    );
  }
  try {
    const resolvedPkg = require.resolve('@electric-sql/pglite/package.json');
    candidates.unshift(path.join(path.dirname(resolvedPkg), 'dist'));
  } catch {
    // ignore
  }
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'pglite.wasm')) && fs.existsSync(path.join(dir, 'pglite.data'))) {
      return dir;
    }
  }
  return null;
}

class UnifiedPostgresEngine {
  constructor(options = {}) {
    this.dataDir = options.dataDir || process.env.DATA_DIR || path.join(process.cwd(), 'data');
    this.pgDataDir = options.pgDataDir || process.env.POSTGRES_DATA_DIR || path.join(this.dataDir, 'pgdata');
    this.legacyDbFile = options.legacyDbFile || path.join(this.dataDir, 'database.json');
    this.legacyLicenseFile = options.legacyLicenseFile || path.join(this.dataDir, 'license.json');
    this.persistentLinuxLicenseFile = '/var/backups/accounting/license.json';
    this.defaultSeed = options.defaultSeed || null;

    this.mode = null; // 'postgresql-external' | 'postgresql-embedded'
    this.pool = null;
    this.pglite = null;
    this.initialized = false;
    this.initPromise = null;
    this.writeQueue = Promise.resolve();
    this.schedulerTimer = null;
    this.serverDeviceId = generateDeterministicServerId();
  }

  enqueueWrite(taskFn) {
    const run = this.writeQueue.then(() => taskFn(), () => taskFn());
    this.writeQueue = run.catch(() => {});
    return run;
  }

  async init() {
    if (this.initialized) return this;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      if (!fs.existsSync(this.dataDir)) {
        fs.mkdirSync(this.dataDir, { recursive: true });
      }

      const externalUrl = process.env.DATABASE_URL;
      const pgHost = process.env.PGHOST || process.env.SQL_HOST;

      if (externalUrl || pgHost) {
        const { Pool } = require('pg');
        const sslConfig =
          process.env.PGSSL === 'true'
            ? { rejectUnauthorized: process.env.PGSSL_REJECT_UNAUTHORIZED !== 'false' }
            : false;
        const poolConfig = externalUrl
          ? {
              connectionString: externalUrl,
              ssl: sslConfig,
            }
          : {
              host: pgHost,
              port: parseInt(process.env.PGPORT || '5432', 10),
              user: process.env.PGUSER || 'postgres',
              password: process.env.PGPASSWORD || '',
              database: process.env.PGDATABASE || 'accounting',
              ssl: sslConfig,
            };

        this.pool = new Pool(poolConfig);
        await this.pool.query('SELECT 1');
        this.mode = 'postgresql-external';
      } else {
        if (!fs.existsSync(this.pgDataDir)) {
          fs.mkdirSync(this.pgDataDir, { recursive: true });
        }

        const { PGlite } = require('@electric-sql/pglite');
        const assetDir = resolvePgliteAssetDir();
        const pgOpts = {
          dataDir: this.pgDataDir,
          relaxedDurability: false,
        };

        if (assetDir) {
          try {
            const pgliteWasmBuf = fs.readFileSync(path.join(assetDir, 'pglite.wasm'));
            const initdbWasmPath = path.join(assetDir, 'initdb.wasm');
            const dataBuf = fs.readFileSync(path.join(assetDir, 'pglite.data'));
            pgOpts.pgliteWasmModule = await WebAssembly.compile(pgliteWasmBuf);
            if (fs.existsSync(initdbWasmPath)) {
              pgOpts.initdbWasmModule = await WebAssembly.compile(fs.readFileSync(initdbWasmPath));
            }
            pgOpts.fsBundle = new Blob([dataBuf]);
          } catch (assetErr) {
            console.warn('[PostgreSQL Embedded] Direct asset preload fallback:', assetErr.message);
          }
        }

        this.pglite = await PGlite.create(pgOpts);
        this.mode = 'postgresql-embedded';
      }

      await this.ensureSchema();
      await this.migrateOrSeedInitialData();
      this.initialized = true;
      return this;
    })();

    return this.initPromise;
  }

  async query(sql, params = []) {
    if (this.mode === 'postgresql-external') {
      return await this.pool.query(sql, params);
    }
    return await this.pglite.query(sql, params);
  }

  async execSql(sql) {
    if (this.mode === 'postgresql-external') {
      await this.pool.query(sql);
      return;
    }
    await this.pglite.exec(sql);
  }

  async withTransaction(fn) {
    if (this.mode === 'postgresql-external') {
      const client = await this.pool.connect();
      try {
        await client.query('BEGIN');
        const result = await fn({
          query: (sql, params = []) => client.query(sql, params),
        });
        await client.query('COMMIT');
        return result;
      } catch (err) {
        try {
          await client.query('ROLLBACK');
        } catch {
          // ignore
        }
        throw err;
      } finally {
        client.release();
      }
    } else {
      return await this.pglite.transaction(async (tx) => {
        return await fn({
          query: (sql, params = []) => tx.query(sql, params),
        });
      });
    }
  }

  async ensureSchema() {
    const ddl = `
      CREATE TABLE IF NOT EXISTS company_state (
        id INTEGER PRIMARY KEY,
        version BIGINT NOT NULL DEFAULT 1,
        last_updated TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        settings JSONB NOT NULL,
        financial_years JSONB NOT NULL,
        license JSONB NOT NULL DEFAULT '{}'::jsonb
      );

      CREATE TABLE IF NOT EXISTS chart_of_accounts (
        id TEXT PRIMARY KEY,
        code TEXT,
        title TEXT,
        level TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0,
        version BIGINT NOT NULL DEFAULT 1,
        is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        payload JSONB NOT NULL
      );

      CREATE TABLE IF NOT EXISTS contacts (
        id TEXT PRIMARY KEY,
        code TEXT,
        name TEXT,
        type TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0,
        version BIGINT NOT NULL DEFAULT 1,
        is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        payload JSONB NOT NULL
      );

      CREATE TABLE IF NOT EXISTS bank_accounts (
        id TEXT PRIMARY KEY,
        code TEXT,
        title TEXT,
        type TEXT,
        initial_balance NUMERIC NOT NULL DEFAULT 0,
        sort_order INTEGER NOT NULL DEFAULT 0,
        version BIGINT NOT NULL DEFAULT 1,
        is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        payload JSONB NOT NULL
      );

      CREATE TABLE IF NOT EXISTS product_categories (
        id TEXT PRIMARY KEY,
        code TEXT,
        title TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0,
        version BIGINT NOT NULL DEFAULT 1,
        is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        payload JSONB NOT NULL
      );

      CREATE TABLE IF NOT EXISTS products (
        id TEXT PRIMARY KEY,
        code TEXT,
        title TEXT,
        stock_quantity NUMERIC NOT NULL DEFAULT 0,
        buy_price NUMERIC NOT NULL DEFAULT 0,
        sale_price NUMERIC NOT NULL DEFAULT 0,
        sort_order INTEGER NOT NULL DEFAULT 0,
        version BIGINT NOT NULL DEFAULT 1,
        is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        payload JSONB NOT NULL
      );

      CREATE TABLE IF NOT EXISTS invoices (
        id TEXT PRIMARY KEY,
        invoice_number BIGINT NOT NULL DEFAULT 0,
        type TEXT,
        contact_id TEXT,
        date TEXT,
        grand_total NUMERIC NOT NULL DEFAULT 0,
        sort_order INTEGER NOT NULL DEFAULT 0,
        version BIGINT NOT NULL DEFAULT 1,
        is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        payload JSONB NOT NULL
      );

      CREATE TABLE IF NOT EXISTS journal_vouchers (
        id TEXT PRIMARY KEY,
        voucher_number BIGINT NOT NULL DEFAULT 0,
        type TEXT,
        date TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0,
        version BIGINT NOT NULL DEFAULT 1,
        is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        payload JSONB NOT NULL
      );

      CREATE TABLE IF NOT EXISTS expenses (
        id TEXT PRIMARY KEY,
        expense_number BIGINT NOT NULL DEFAULT 0,
        account_code TEXT,
        date TEXT,
        amount NUMERIC NOT NULL DEFAULT 0,
        sort_order INTEGER NOT NULL DEFAULT 0,
        version BIGINT NOT NULL DEFAULT 1,
        is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        payload JSONB NOT NULL
      );

      CREATE TABLE IF NOT EXISTS cheques (
        id TEXT PRIMARY KEY,
        cheque_number TEXT,
        type TEXT,
        status TEXT,
        due_date TEXT,
        amount NUMERIC NOT NULL DEFAULT 0,
        sort_order INTEGER NOT NULL DEFAULT 0,
        version BIGINT NOT NULL DEFAULT 1,
        is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        payload JSONB NOT NULL
      );

      CREATE TABLE IF NOT EXISTS financial_transactions (
        id TEXT PRIMARY KEY,
        transaction_number BIGINT NOT NULL DEFAULT 0,
        type TEXT,
        date TEXT,
        amount NUMERIC NOT NULL DEFAULT 0,
        sort_order INTEGER NOT NULL DEFAULT 0,
        version BIGINT NOT NULL DEFAULT 1,
        is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        payload JSONB NOT NULL
      );

      CREATE TABLE IF NOT EXISTS backup_snapshots (
        id TEXT PRIMARY KEY,
        created_at_ms BIGINT NOT NULL DEFAULT 0,
        shamsi_date TEXT,
        reason TEXT,
        size_bytes INTEGER NOT NULL DEFAULT 0,
        counts JSONB NOT NULL DEFAULT '{}'::jsonb,
        sort_order INTEGER NOT NULL DEFAULT 0,
        version BIGINT NOT NULL DEFAULT 1,
        is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        payload JSONB NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sync_mutations (
        seq_id BIGSERIAL PRIMARY KEY,
        version BIGINT NOT NULL,
        client_id TEXT NOT NULL,
        operation TEXT NOT NULL,
        entity_type TEXT,
        entity_id TEXT,
        client_timestamp TIMESTAMPTZ,
        server_timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        summary TEXT
      );

      CREATE TABLE IF NOT EXISTS bot_backup_logs (
        id BIGSERIAL PRIMARY KEY,
        platform TEXT NOT NULL,
        target_chat_id TEXT NOT NULL,
        status TEXT NOT NULL,
        trigger_source TEXT NOT NULL DEFAULT 'manual',
        message TEXT,
        file_size_kb NUMERIC DEFAULT 0,
        db_version BIGINT DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS server_license (
        id INTEGER PRIMARY KEY,
        server_device_id TEXT NOT NULL,
        activated BOOLEAN NOT NULL DEFAULT FALSE,
        activated_device_id TEXT,
        license_key TEXT,
        activated_at TEXT,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS warehouses (
        id TEXT PRIMARY KEY,
        code TEXT,
        name TEXT,
        parent_id TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0,
        version BIGINT NOT NULL DEFAULT 1,
        is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        payload JSONB NOT NULL
      );

      CREATE TABLE IF NOT EXISTS fabric_labels (
        id TEXT PRIMARY KEY,
        qr_code TEXT,
        product_id TEXT,
        warehouse_id TEXT,
        status TEXT,
        weight_kg NUMERIC NOT NULL DEFAULT 0,
        sort_order INTEGER NOT NULL DEFAULT 0,
        version BIGINT NOT NULL DEFAULT 1,
        is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        payload JSONB NOT NULL
      );

      CREATE TABLE IF NOT EXISTS dispatch_orders (
        id TEXT PRIMARY KEY,
        dispatch_number BIGINT NOT NULL DEFAULT 0,
        contact_id TEXT,
        status TEXT,
        date TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0,
        version BIGINT NOT NULL DEFAULT 1,
        is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        payload JSONB NOT NULL
      );

      CREATE TABLE IF NOT EXISTS payment_approvals (
        id TEXT PRIMARY KEY,
        request_number BIGINT NOT NULL DEFAULT 0,
        status TEXT,
        date TEXT,
        amount NUMERIC NOT NULL DEFAULT 0,
        sort_order INTEGER NOT NULL DEFAULT 0,
        version BIGINT NOT NULL DEFAULT 1,
        is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        payload JSONB NOT NULL
      );

      CREATE TABLE IF NOT EXISTS app_users (
        id TEXT PRIMARY KEY,
        username TEXT UNIQUE NOT NULL,
        full_name TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'viewer',
        password_hash TEXT NOT NULL,
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        permissions JSONB NOT NULL DEFAULT '{}'::jsonb,
        telegram_chat_id TEXT,
        bale_chat_id TEXT,
        created_at TEXT NOT NULL,
        last_login_at TEXT
      );
      ALTER TABLE app_users ADD COLUMN IF NOT EXISTS telegram_chat_id TEXT;
      ALTER TABLE app_users ADD COLUMN IF NOT EXISTS bale_chat_id TEXT;

      CREATE TABLE IF NOT EXISTS user_sessions (
        token_hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        expires_at BIGINT NOT NULL,
        created_at BIGINT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS user_audit_logs (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        username TEXT NOT NULL,
        full_name TEXT NOT NULL,
        role TEXT NOT NULL,
        action_type TEXT NOT NULL,
        module TEXT NOT NULL,
        entity_label TEXT NOT NULL,
        details TEXT NOT NULL,
        shamsi_date TEXT NOT NULL,
        shamsi_time TEXT NOT NULL,
        timestamp BIGINT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS api_proxy_routes (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        slug TEXT UNIQUE NOT NULL,
        target_url TEXT NOT NULL,
        allowed_methods JSONB NOT NULL DEFAULT '["GET","POST"]'::jsonb,
        auth_type TEXT NOT NULL DEFAULT 'none',
        auth_header_name TEXT NOT NULL DEFAULT 'Authorization',
        auth_secret_encrypted TEXT NOT NULL DEFAULT '',
        timeout_ms INTEGER NOT NULL DEFAULT 10000,
        rate_limit_per_min INTEGER NOT NULL DEFAULT 30,
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        description TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        last_used_at TIMESTAMPTZ
      );

      CREATE TABLE IF NOT EXISTS api_proxy_keys (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        key_prefix TEXT NOT NULL,
        key_hash TEXT UNIQUE NOT NULL,
        scopes JSONB NOT NULL DEFAULT '["read:summary"]'::jsonb,
        rate_limit_per_min INTEGER NOT NULL DEFAULT 60,
        expires_at TIMESTAMPTZ,
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        created_by TEXT NOT NULL DEFAULT 'admin',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        last_used_at TIMESTAMPTZ,
        last_ip TEXT
      );

      CREATE TABLE IF NOT EXISTS api_proxy_logs (
        id TEXT PRIMARY KEY,
        direction TEXT NOT NULL,
        route_slug TEXT NOT NULL,
        method TEXT NOT NULL,
        status_code INTEGER NOT NULL DEFAULT 0,
        latency_ms INTEGER NOT NULL DEFAULT 0,
        actor TEXT NOT NULL DEFAULT 'system',
        client_ip TEXT NOT NULL DEFAULT '',
        error_summary TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS chat_threads (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL DEFAULT 'direct',
        title TEXT NOT NULL DEFAULT '',
        direct_pair_key TEXT UNIQUE,
        created_by TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS chat_members (
        thread_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'member',
        last_read_at TIMESTAMPTZ,
        joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (thread_id, user_id)
      );

      CREATE TABLE IF NOT EXISTS chat_messages (
        id TEXT PRIMARY KEY,
        thread_id TEXT NOT NULL,
        sender_id TEXT NOT NULL,
        sender_name TEXT NOT NULL,
        sender_username TEXT NOT NULL DEFAULT '',
        kind TEXT NOT NULL DEFAULT 'text',
        body TEXT NOT NULL DEFAULT '',
        attachment_json JSONB,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        is_deleted BOOLEAN NOT NULL DEFAULT FALSE
      );

      CREATE INDEX IF NOT EXISTS idx_invoices_version ON invoices (version, is_deleted);
      CREATE INDEX IF NOT EXISTS idx_vouchers_version ON journal_vouchers (version, is_deleted);
      CREATE INDEX IF NOT EXISTS idx_contacts_version ON contacts (version, is_deleted);
      CREATE INDEX IF NOT EXISTS idx_products_version ON products (version, is_deleted);
      CREATE INDEX IF NOT EXISTS idx_warehouses_version ON warehouses (version, is_deleted);
      CREATE INDEX IF NOT EXISTS idx_fabric_labels_version ON fabric_labels (version, is_deleted);
      CREATE INDEX IF NOT EXISTS idx_dispatch_orders_version ON dispatch_orders (version, is_deleted);
      CREATE INDEX IF NOT EXISTS idx_payment_approvals_version ON payment_approvals (version, is_deleted);
      CREATE INDEX IF NOT EXISTS idx_sync_mutations_version ON sync_mutations (version DESC, seq_id DESC);
      CREATE INDEX IF NOT EXISTS idx_bot_backup_logs_created ON bot_backup_logs (created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_user_sessions_user ON user_sessions (user_id, expires_at);
      CREATE INDEX IF NOT EXISTS idx_user_audit_logs_ts ON user_audit_logs (timestamp DESC);
      CREATE INDEX IF NOT EXISTS idx_api_proxy_logs_created ON api_proxy_logs (created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_chat_members_user ON chat_members (user_id);
      CREATE INDEX IF NOT EXISTS idx_chat_messages_thread_created ON chat_messages (thread_id, created_at ASC);
    `;
    await this.execSql(ddl);
  }

  readInitialLicenseFromDisk() {
    let license = {
      serverDeviceId: this.serverDeviceId,
      activated: false,
      activatedDeviceId: '',
      licenseKey: '',
      activatedAt: '',
    };

    const licensePathsToCheck = [this.persistentLinuxLicenseFile, this.legacyLicenseFile];
    for (const licPath of licensePathsToCheck) {
      if (fs.existsSync(licPath)) {
        try {
          const rawLic = JSON.parse(fs.readFileSync(licPath, 'utf-8'));
          const rawKey = String(rawLic?.licenseKey || '').trim().toUpperCase().replace(/\s+/g, '');
          if (rawLic && typeof rawLic === 'object' && rawLic.activated && rawKey.startsWith('MEH1-')) {
            license = {
              serverDeviceId: this.serverDeviceId,
              activated: true,
              activatedDeviceId: this.serverDeviceId,
              licenseKey: rawKey,
              activatedAt: rawLic.activatedAt || new Date().toISOString(),
            };
            break;
          }
        } catch {
          // ignore
        }
      }
    }

    return license;
  }

  persistLicenseMirrorFiles(licenseRecord) {
    try {
      if (!fs.existsSync(this.dataDir)) {
        fs.mkdirSync(this.dataDir, { recursive: true });
      }
      const tempFile = `${this.legacyLicenseFile}.tmp`;
      fs.writeFileSync(tempFile, JSON.stringify(licenseRecord, null, 2), 'utf-8');
      fs.renameSync(tempFile, this.legacyLicenseFile);
    } catch {
      // ignore
    }

    try {
      const backupDir = path.dirname(this.persistentLinuxLicenseFile);
      if (fs.existsSync('/var/backups') || fs.existsSync(backupDir)) {
        if (!fs.existsSync(backupDir)) {
          fs.mkdirSync(backupDir, { recursive: true });
        }
        fs.writeFileSync(this.persistentLinuxLicenseFile, JSON.stringify(licenseRecord, null, 2), 'utf-8');
      }
    } catch {
      // ignore
    }
  }

  async upsertEntityRow(tx, table, item, sortOrder, version, isDeleted = false) {
    const id = String(item?.id || `row-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);
    const payload = item ? JSON.stringify(item) : JSON.stringify({ id });

    switch (table) {
      case 'chart_of_accounts':
        await tx.query(
          `INSERT INTO chart_of_accounts (id, code, title, level, sort_order, version, is_deleted, updated_at, payload)
           VALUES ($1, $2, $3, $4, $5, $6, $7, NOW(), $8::jsonb)
           ON CONFLICT (id) DO UPDATE SET
             code = EXCLUDED.code, title = EXCLUDED.title, level = EXCLUDED.level,
             sort_order = EXCLUDED.sort_order, version = EXCLUDED.version, is_deleted = EXCLUDED.is_deleted,
             updated_at = NOW(), payload = EXCLUDED.payload`,
          [id, item?.code || '', item?.title || '', item?.level || 'moein', sortOrder, version, isDeleted, payload]
        );
        break;
      case 'contacts':
        await tx.query(
          `INSERT INTO contacts (id, code, name, type, sort_order, version, is_deleted, updated_at, payload)
           VALUES ($1, $2, $3, $4, $5, $6, $7, NOW(), $8::jsonb)
           ON CONFLICT (id) DO UPDATE SET
             code = EXCLUDED.code, name = EXCLUDED.name, type = EXCLUDED.type,
             sort_order = EXCLUDED.sort_order, version = EXCLUDED.version, is_deleted = EXCLUDED.is_deleted,
             updated_at = NOW(), payload = EXCLUDED.payload`,
          [id, item?.code || '', item?.name || '', item?.type || 'customer', sortOrder, version, isDeleted, payload]
        );
        break;
      case 'bank_accounts':
        await tx.query(
          `INSERT INTO bank_accounts (id, code, title, type, initial_balance, sort_order, version, is_deleted, updated_at, payload)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW(), $9::jsonb)
           ON CONFLICT (id) DO UPDATE SET
             code = EXCLUDED.code, title = EXCLUDED.title, type = EXCLUDED.type, initial_balance = EXCLUDED.initial_balance,
             sort_order = EXCLUDED.sort_order, version = EXCLUDED.version, is_deleted = EXCLUDED.is_deleted,
             updated_at = NOW(), payload = EXCLUDED.payload`,
          [id, item?.code || '', item?.title || '', item?.type || 'bank', Number(item?.initialBalance || 0), sortOrder, version, isDeleted, payload]
        );
        break;
      case 'product_categories':
        await tx.query(
          `INSERT INTO product_categories (id, code, title, sort_order, version, is_deleted, updated_at, payload)
           VALUES ($1, $2, $3, $4, $5, $6, NOW(), $7::jsonb)
           ON CONFLICT (id) DO UPDATE SET
             code = EXCLUDED.code, title = EXCLUDED.title,
             sort_order = EXCLUDED.sort_order, version = EXCLUDED.version, is_deleted = EXCLUDED.is_deleted,
             updated_at = NOW(), payload = EXCLUDED.payload`,
          [id, item?.code || '', item?.title || '', sortOrder, version, isDeleted, payload]
        );
        break;
      case 'products':
        await tx.query(
          `INSERT INTO products (id, code, title, stock_quantity, buy_price, sale_price, sort_order, version, is_deleted, updated_at, payload)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW(), $10::jsonb)
           ON CONFLICT (id) DO UPDATE SET
             code = EXCLUDED.code, title = EXCLUDED.title, stock_quantity = EXCLUDED.stock_quantity,
             buy_price = EXCLUDED.buy_price, sale_price = EXCLUDED.sale_price,
             sort_order = EXCLUDED.sort_order, version = EXCLUDED.version, is_deleted = EXCLUDED.is_deleted,
             updated_at = NOW(), payload = EXCLUDED.payload`,
          [
            id,
            item?.code || '',
            item?.title || '',
            Number(item?.stockQuantity || 0),
            Number(item?.buyPrice || 0),
            Number(item?.salePrice || 0),
            sortOrder,
            version,
            isDeleted,
            payload,
          ]
        );
        break;
      case 'invoices':
        await tx.query(
          `INSERT INTO invoices (id, invoice_number, type, contact_id, date, grand_total, sort_order, version, is_deleted, updated_at, payload)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW(), $10::jsonb)
           ON CONFLICT (id) DO UPDATE SET
             invoice_number = EXCLUDED.invoice_number, type = EXCLUDED.type, contact_id = EXCLUDED.contact_id,
             date = EXCLUDED.date, grand_total = EXCLUDED.grand_total,
             sort_order = EXCLUDED.sort_order, version = EXCLUDED.version, is_deleted = EXCLUDED.is_deleted,
             updated_at = NOW(), payload = EXCLUDED.payload`,
          [
            id,
            Number(item?.invoiceNumber || 0),
            item?.type || 'sales',
            item?.contactId || '',
            item?.date || '',
            Number(item?.grandTotal || 0),
            sortOrder,
            version,
            isDeleted,
            payload,
          ]
        );
        break;
      case 'journal_vouchers':
        await tx.query(
          `INSERT INTO journal_vouchers (id, voucher_number, type, date, sort_order, version, is_deleted, updated_at, payload)
           VALUES ($1, $2, $3, $4, $5, $6, $7, NOW(), $8::jsonb)
           ON CONFLICT (id) DO UPDATE SET
             voucher_number = EXCLUDED.voucher_number, type = EXCLUDED.type, date = EXCLUDED.date,
             sort_order = EXCLUDED.sort_order, version = EXCLUDED.version, is_deleted = EXCLUDED.is_deleted,
             updated_at = NOW(), payload = EXCLUDED.payload`,
          [id, Number(item?.voucherNumber || 0), item?.type || 'manual', item?.date || '', sortOrder, version, isDeleted, payload]
        );
        break;
      case 'expenses':
        await tx.query(
          `INSERT INTO expenses (id, expense_number, account_code, date, amount, sort_order, version, is_deleted, updated_at, payload)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW(), $9::jsonb)
           ON CONFLICT (id) DO UPDATE SET
             expense_number = EXCLUDED.expense_number, account_code = EXCLUDED.account_code, date = EXCLUDED.date,
             amount = EXCLUDED.amount, sort_order = EXCLUDED.sort_order, version = EXCLUDED.version,
             is_deleted = EXCLUDED.is_deleted, updated_at = NOW(), payload = EXCLUDED.payload`,
          [id, Number(item?.expenseNumber || 0), item?.accountCode || '', item?.date || '', Number(item?.amount || 0), sortOrder, version, isDeleted, payload]
        );
        break;
      case 'cheques':
        await tx.query(
          `INSERT INTO cheques (id, cheque_number, type, status, due_date, amount, sort_order, version, is_deleted, updated_at, payload)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW(), $10::jsonb)
           ON CONFLICT (id) DO UPDATE SET
             cheque_number = EXCLUDED.cheque_number, type = EXCLUDED.type, status = EXCLUDED.status,
             due_date = EXCLUDED.due_date, amount = EXCLUDED.amount,
             sort_order = EXCLUDED.sort_order, version = EXCLUDED.version, is_deleted = EXCLUDED.is_deleted,
             updated_at = NOW(), payload = EXCLUDED.payload`,
          [
            id,
            item?.chequeNumber || '',
            item?.type || 'receive',
            item?.status || 'pending',
            item?.dueDate || '',
            Number(item?.amount || 0),
            sortOrder,
            version,
            isDeleted,
            payload,
          ]
        );
        break;
      case 'financial_transactions':
        await tx.query(
          `INSERT INTO financial_transactions (id, transaction_number, type, date, amount, sort_order, version, is_deleted, updated_at, payload)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW(), $9::jsonb)
           ON CONFLICT (id) DO UPDATE SET
             transaction_number = EXCLUDED.transaction_number, type = EXCLUDED.type, date = EXCLUDED.date,
             amount = EXCLUDED.amount, sort_order = EXCLUDED.sort_order, version = EXCLUDED.version,
             is_deleted = EXCLUDED.is_deleted, updated_at = NOW(), payload = EXCLUDED.payload`,
          [id, Number(item?.transactionNumber || 0), item?.type || 'receipt', item?.date || '', Number(item?.amount || 0), sortOrder, version, isDeleted, payload]
        );
        break;
      case 'backup_snapshots':
        await tx.query(
          `INSERT INTO backup_snapshots (id, created_at_ms, shamsi_date, reason, size_bytes, counts, sort_order, version, is_deleted, updated_at, payload)
           VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9, NOW(), $10::jsonb)
           ON CONFLICT (id) DO UPDATE SET
             created_at_ms = EXCLUDED.created_at_ms, shamsi_date = EXCLUDED.shamsi_date, reason = EXCLUDED.reason,
             size_bytes = EXCLUDED.size_bytes, counts = EXCLUDED.counts, sort_order = EXCLUDED.sort_order,
             version = EXCLUDED.version, is_deleted = EXCLUDED.is_deleted, updated_at = NOW(), payload = EXCLUDED.payload`,
          [
            id,
            Number(item?.timestamp || Date.now()),
            item?.shamsiDate || '',
            item?.reason || '',
            Number(item?.sizeBytes || 0),
            JSON.stringify(item?.counts || {}),
            sortOrder,
            version,
            isDeleted,
            payload,
          ]
        );
        break;
      case 'warehouses':
        await tx.query(
          `INSERT INTO warehouses (id, code, name, parent_id, sort_order, version, is_deleted, updated_at, payload)
           VALUES ($1, $2, $3, $4, $5, $6, $7, NOW(), $8::jsonb)
           ON CONFLICT (id) DO UPDATE SET
             code = EXCLUDED.code, name = EXCLUDED.name, parent_id = EXCLUDED.parent_id,
             sort_order = EXCLUDED.sort_order, version = EXCLUDED.version, is_deleted = EXCLUDED.is_deleted,
             updated_at = NOW(), payload = EXCLUDED.payload`,
          [id, item?.code || '', item?.name || '', item?.parentId || null, sortOrder, version, isDeleted, payload]
        );
        break;
      case 'fabric_labels':
        await tx.query(
          `INSERT INTO fabric_labels (id, qr_code, product_id, warehouse_id, status, weight_kg, sort_order, version, is_deleted, updated_at, payload)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW(), $10::jsonb)
           ON CONFLICT (id) DO UPDATE SET
             qr_code = EXCLUDED.qr_code, product_id = EXCLUDED.product_id, warehouse_id = EXCLUDED.warehouse_id,
             status = EXCLUDED.status, weight_kg = EXCLUDED.weight_kg,
             sort_order = EXCLUDED.sort_order, version = EXCLUDED.version, is_deleted = EXCLUDED.is_deleted,
             updated_at = NOW(), payload = EXCLUDED.payload`,
          [
            id,
            item?.qrCode || '',
            item?.productId || '',
            item?.warehouseId || '',
            item?.status || 'in_stock',
            Number(item?.weightKg || 0),
            sortOrder,
            version,
            isDeleted,
            payload,
          ]
        );
        break;
      case 'dispatch_orders':
        await tx.query(
          `INSERT INTO dispatch_orders (id, dispatch_number, contact_id, status, date, sort_order, version, is_deleted, updated_at, payload)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW(), $9::jsonb)
           ON CONFLICT (id) DO UPDATE SET
             dispatch_number = EXCLUDED.dispatch_number, contact_id = EXCLUDED.contact_id, status = EXCLUDED.status,
             date = EXCLUDED.date, sort_order = EXCLUDED.sort_order, version = EXCLUDED.version,
             is_deleted = EXCLUDED.is_deleted, updated_at = NOW(), payload = EXCLUDED.payload`,
          [
            id,
            Number(item?.dispatchNumber || 0),
            item?.contactId || '',
            item?.status || 'pending_warehouse',
            item?.date || '',
            sortOrder,
            version,
            isDeleted,
            payload,
          ]
        );
        break;
      case 'payment_approvals':
        await tx.query(
          `INSERT INTO payment_approvals (id, request_number, status, date, amount, sort_order, version, is_deleted, updated_at, payload)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW(), $9::jsonb)
           ON CONFLICT (id) DO UPDATE SET
             request_number = EXCLUDED.request_number, status = EXCLUDED.status, date = EXCLUDED.date,
             amount = EXCLUDED.amount, sort_order = EXCLUDED.sort_order, version = EXCLUDED.version,
             is_deleted = EXCLUDED.is_deleted, updated_at = NOW(), payload = EXCLUDED.payload`,
          [
            id,
            Number(item?.requestNumber || 0),
            item?.status || 'pending_manager',
            item?.date || '',
            Number(item?.amount || 0),
            sortOrder,
            version,
            isDeleted,
            payload,
          ]
        );
        break;
    }
  }

  async migrateOrSeedInitialData() {
    const existingState = await this.query('SELECT id, version FROM company_state WHERE id = 1');
    const existingLic = await this.query('SELECT id FROM server_license WHERE id = 1');
    let initialLicense = this.readInitialLicenseFromDisk();

    if (existingState.rows.length > 0) {
      // Ensure server_license row exists & honors persistent Linux license if needed
      if (existingLic.rows.length === 0) {
        await this.query(
          `INSERT INTO server_license (id, server_device_id, activated, activated_device_id, license_key, activated_at)
           VALUES (1, $1, $2, $3, $4, $5)
           ON CONFLICT (id) DO NOTHING`,
          [
            initialLicense.serverDeviceId,
            Boolean(initialLicense.activated),
            initialLicense.activatedDeviceId || '',
            initialLicense.licenseKey || '',
            initialLicense.activatedAt || '',
          ]
        );
      }
      const licRow = await this.query('SELECT * FROM server_license WHERE id = 1');
      if (licRow.rows.length > 0 && !licRow.rows[0].activated && initialLicense.activated) {
        await this.query(
          `UPDATE server_license SET activated = TRUE, activated_device_id = $1, license_key = $2, activated_at = $3, updated_at = NOW() WHERE id = 1`,
          [initialLicense.activatedDeviceId, initialLicense.licenseKey, initialLicense.activatedAt]
        );
      }
      return;
    }

    // Check legacy database.json for automatic migration into PostgreSQL
    let seedData = null;
    if (fs.existsSync(this.legacyDbFile)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(this.legacyDbFile, 'utf-8'));
        const isOldBlankDb =
          parsed &&
          (!parsed.version || parsed.version < 3) &&
          (!parsed.products || parsed.products.length === 0) &&
          (!parsed.invoices || parsed.invoices.length === 0);
        if (parsed && typeof parsed === 'object' && !isOldBlankDb) {
          seedData = parsed;
          const legacyKey = String(parsed.license?.licenseKey || '').trim().toUpperCase().replace(/\s+/g, '');
          if (!initialLicense.activated && parsed.license && parsed.license.activated && legacyKey.startsWith('MEH1-')) {
            initialLicense = {
              serverDeviceId: this.serverDeviceId,
              activated: true,
              activatedDeviceId: this.serverDeviceId,
              licenseKey: legacyKey,
              activatedAt: parsed.license.activatedAt || new Date().toISOString(),
            };
          }
        }
      } catch (err) {
        console.warn('[PostgreSQL Migration] Could not parse legacy database.json:', err.message);
      }
    }

    if (!seedData) {
      const def = this.defaultSeed || {};
      seedData = {
        version: 3,
        lastUpdated: new Date().toISOString(),
        settings: def.settings || getDefaultSettings(),
        financialYears: def.financialYears || getDefaultFinancialYears(),
        accounts: def.accounts || [],
        contacts: def.contacts || [],
        bankAccounts: def.bankAccounts || [],
        categories: def.categories || [],
        products: def.products || [],
        vouchers: def.vouchers || [],
        invoices: def.invoices || [],
        expenses: def.expenses || [],
        cheques: def.cheques || [],
        financialTransactions: def.financialTransactions || [],
        warehouses: def.warehouses || [],
        fabricLabels: def.fabricLabels || [],
        dispatchOrders: def.dispatchOrders || [],
        paymentApprovals: def.paymentApprovals || [],
        backups: [],
      };
    }

    const initialVersion = Number(seedData.version || 3);
    const settingsObj = seedData.settings || getDefaultSettings();
    const yearsArr = Array.isArray(seedData.financialYears) ? seedData.financialYears : getDefaultFinancialYears();

    await this.withTransaction(async (tx) => {
      await tx.query(
        `INSERT INTO company_state (id, version, last_updated, settings, financial_years, license)
         VALUES (1, $1, $2::timestamptz, $3::jsonb, $4::jsonb, $5::jsonb)`,
        [
          initialVersion,
          seedData.lastUpdated || new Date().toISOString(),
          JSON.stringify(settingsObj),
          JSON.stringify(yearsArr),
          JSON.stringify(initialLicense),
        ]
      );

      await tx.query(
        `INSERT INTO server_license (id, server_device_id, activated, activated_device_id, license_key, activated_at)
         VALUES (1, $1, $2, $3, $4, $5)
         ON CONFLICT (id) DO NOTHING`,
        [
          initialLicense.serverDeviceId,
          Boolean(initialLicense.activated),
          initialLicense.activatedDeviceId || '',
          initialLicense.licenseKey || '',
          initialLicense.activatedAt || '',
        ]
      );

      for (const col of COLLECTIONS) {
        const list = Array.isArray(seedData[col.key]) ? seedData[col.key] : [];
        for (let idx = 0; idx < list.length; idx++) {
          await this.upsertEntityRow(tx, col.table, list[idx], idx, initialVersion, false);
        }
      }

      await tx.query(
        `INSERT INTO sync_mutations (version, client_id, operation, entity_type, summary)
         VALUES ($1, $2, $3, $4, $5)`,
        [
          initialVersion,
          'server_init',
          fs.existsSync(this.legacyDbFile) ? 'migrate_json_to_postgres' : 'seed_initial_postgres',
          'database',
          `Initialized PostgreSQL database at version ${initialVersion}`,
        ]
      );
    });

    this.persistLicenseMirrorFiles(initialLicense);
    console.log(`[PostgreSQL] Initialized (${this.mode}) at version ${initialVersion} (${fs.existsSync(this.legacyDbFile) ? 'migrated from database.json' : 'fresh schema'})`);
  }

  async getLicenseRecord() {
    await this.init();
    const res = await this.query('SELECT * FROM server_license WHERE id = 1');
    if (res.rows.length === 0) {
      return {
        serverDeviceId: this.serverDeviceId,
        activated: false,
        activatedDeviceId: '',
        licenseKey: '',
        activatedAt: '',
      };
    }
    const r = res.rows[0];
    return {
      serverDeviceId: r.server_device_id || this.serverDeviceId,
      activated: Boolean(r.activated),
      activatedDeviceId: r.activated_device_id || '',
      licenseKey: r.license_key || '',
      activatedAt: r.activated_at || '',
    };
  }

  async saveLicenseRecord(record) {
    await this.init();
    return this.enqueueWrite(async () => {
      const normalized = {
        serverDeviceId: record.serverDeviceId || this.serverDeviceId,
        activated: Boolean(record.activated),
        activatedDeviceId: record.activatedDeviceId || '',
        licenseKey: record.licenseKey || '',
        activatedAt: record.activatedAt || new Date().toISOString(),
      };

      await this.withTransaction(async (tx) => {
        await tx.query(
          `INSERT INTO server_license (id, server_device_id, activated, activated_device_id, license_key, activated_at, updated_at)
           VALUES (1, $1, $2, $3, $4, $5, NOW())
           ON CONFLICT (id) DO UPDATE SET
             server_device_id = EXCLUDED.server_device_id,
             activated = EXCLUDED.activated,
             activated_device_id = EXCLUDED.activated_device_id,
             license_key = EXCLUDED.license_key,
             activated_at = EXCLUDED.activated_at,
             updated_at = NOW()`,
          [
            normalized.serverDeviceId,
            normalized.activated,
            normalized.activatedDeviceId,
            normalized.licenseKey,
            normalized.activatedAt,
          ]
        );
        await tx.query('UPDATE company_state SET license = $1::jsonb WHERE id = 1', [JSON.stringify(normalized)]);
      });

      this.persistLicenseMirrorFiles(normalized);
      return normalized;
    });
  }

  async getVersionInfo() {
    await this.init();
    const stateRes = await this.query('SELECT version, last_updated, settings FROM company_state WHERE id = 1');
    const mutRes = await this.query('SELECT COALESCE(MAX(seq_id), 0) AS max_seq FROM sync_mutations');
    const row = stateRes.rows[0] || { version: 1, last_updated: new Date(), settings: getDefaultSettings() };
    return {
      version: Number(row.version || 1),
      seqId: Number(mutRes.rows[0]?.max_seq || 0),
      lastUpdated: row.last_updated instanceof Date ? row.last_updated.toISOString() : String(row.last_updated),
      financialYear: row.settings?.financialYear || null,
    };
  }

  async getDatabaseSnapshot() {
    await this.init();
    const stateRes = await this.query('SELECT version, last_updated, settings, financial_years FROM company_state WHERE id = 1');
    const lic = await this.getLicenseRecord();
    const stateRow = stateRes.rows[0];
    const mutRes = await this.query('SELECT COALESCE(MAX(seq_id), 0) AS max_seq FROM sync_mutations');

    const db = {
      version: Number(stateRow?.version || 1),
      seqId: Number(mutRes.rows[0]?.max_seq || 0),
      lastUpdated: stateRow?.last_updated instanceof Date ? stateRow.last_updated.toISOString() : String(stateRow?.last_updated || new Date().toISOString()),
      settings: stateRow?.settings || getDefaultSettings(),
      financialYears: Array.isArray(stateRow?.financial_years) ? stateRow.financial_years : getDefaultFinancialYears(),
      accounts: [],
      contacts: [],
      bankAccounts: [],
      categories: [],
      products: [],
      invoices: [],
      vouchers: [],
      expenses: [],
      cheques: [],
      financialTransactions: [],
      warehouses: [],
      fabricLabels: [],
      dispatchOrders: [],
      paymentApprovals: [],
      backups: [],
      license: lic,
    };

    for (const col of COLLECTIONS) {
      const res = await this.query(
        `SELECT payload FROM ${col.table} WHERE is_deleted = FALSE ORDER BY sort_order ASC, updated_at DESC`
      );
      db[col.key] = res.rows.map((r) => r.payload);
    }

    return db;
  }

  /**
   * Ordered, ACID-safe, conflict-merging sync update ("با تقدم و تأخر")
   * If baseVersion < currentVersion, items added/updated by other concurrent clients
   * after baseVersion are preserved unless explicitly deleted by deletedIds[col].
   */
  async applyDatabaseUpdate(incoming = {}, options = {}) {
    await this.init();
    const senderClientId = String(options.senderClientId || incoming.senderClientId || 'unknown_client');
    const clientTimestamp = incoming.clientTimestamp || options.clientTimestamp || null;
    const baseVersion = incoming.baseVersion !== undefined && incoming.baseVersion !== null ? Number(incoming.baseVersion) : null;
    const forceReplace = Boolean(incoming.forceReplace);
    const deletedIdsMap = incoming.deletedIds && typeof incoming.deletedIds === 'object' ? incoming.deletedIds : {};
    const dirtyIdsMap = incoming.dirtyIds && typeof incoming.dirtyIds === 'object' ? incoming.dirtyIds : {};
    const dirtySettings = incoming.dirtySettings === undefined ? true : Boolean(incoming.dirtySettings);
    const dirtyFinancialYears = incoming.dirtyFinancialYears === undefined ? true : Boolean(incoming.dirtyFinancialYears);

    return this.enqueueWrite(async () => {
      let resultMeta = { version: 1, seqId: 0, lastUpdated: new Date().toISOString(), mergedConcurrent: false };

      await this.withTransaction(async (tx) => {
        const stateRes = await tx.query('SELECT version, settings, financial_years, last_updated FROM company_state WHERE id = 1');
        const currentRow = stateRes.rows[0] || {
          version: 1,
          settings: getDefaultSettings(),
          financial_years: getDefaultFinancialYears(),
        };
        const currentVersion = Number(currentRow.version || 1);
        const newVersion = currentVersion + 1;
        const nowIso = new Date().toISOString();
        const isConcurrent = !forceReplace && baseVersion !== null && Number.isFinite(baseVersion) && baseVersion < currentVersion;
        resultMeta.mergedConcurrent = isConcurrent;

        // Merge top-level settings & financialYears chronologically
        let nextSettings = currentRow.settings || getDefaultSettings();
        if (incoming.settings && typeof incoming.settings === 'object') {
          if (!isConcurrent || dirtySettings) {
            nextSettings = { ...nextSettings, ...incoming.settings };
          }
        }

        let nextFinancialYears = Array.isArray(currentRow.financial_years) ? currentRow.financial_years : getDefaultFinancialYears();
        if (Array.isArray(incoming.financialYears)) {
          if (!isConcurrent || dirtyFinancialYears) {
            nextFinancialYears = incoming.financialYears;
          } else {
            // Merge financial years by year key
            const fyMap = new Map();
            nextFinancialYears.forEach((fy) => fyMap.set(fy.year, fy));
            incoming.financialYears.forEach((fy) => {
              if (!fyMap.has(fy.year)) fyMap.set(fy.year, fy);
            });
            nextFinancialYears = Array.from(fyMap.values());
          }
        }

        await tx.query(
          `UPDATE company_state
           SET version = $1, last_updated = $2::timestamptz, settings = $3::jsonb, financial_years = $4::jsonb
           WHERE id = 1`,
          [newVersion, nowIso, JSON.stringify(nextSettings), JSON.stringify(nextFinancialYears)]
        );

        let changedItemsCount = 0;

        for (const col of COLLECTIONS) {
          if (!Array.isArray(incoming[col.key])) continue;
          const incomingList = incoming[col.key];
          const explicitDeletedIds = new Set(Array.isArray(deletedIdsMap[col.key]) ? deletedIdsMap[col.key].map(String) : []);
          const explicitDirtyIds = new Set(Array.isArray(dirtyIdsMap[col.key]) ? dirtyIdsMap[col.key].map(String) : []);

          const existingRowsRes = await tx.query(
            `SELECT id, version, is_deleted, sort_order, payload FROM ${col.table}`
          );
          const existingMap = new Map();
          for (const r of existingRowsRes.rows) {
            existingMap.set(String(r.id), {
              version: Number(r.version || 0),
              isDeleted: Boolean(r.is_deleted),
              sortOrder: Number(r.sort_order || 0),
              payload: r.payload,
              serialized: JSON.stringify(r.payload),
            });
          }

          const incomingIds = new Set();

          for (let idx = 0; idx < incomingList.length; idx++) {
            const item = incomingList[idx];
            if (!item || typeof item !== 'object') continue;
            const id = String(item.id || `${col.key}-${Date.now()}-${idx}`);
            incomingIds.add(id);

            const existing = existingMap.get(id);
            const itemSerialized = JSON.stringify(item);

            if (!existing) {
              // New record from this client
              await this.upsertEntityRow(tx, col.table, item, idx, newVersion, false);
              changedItemsCount++;
            } else if (existing.isDeleted && isConcurrent && !explicitDirtyIds.has(id)) {
              // Another client deleted this item after baseVersion -> respect deletion chronologically
              continue;
            } else if (isConcurrent && existing.version > baseVersion && !explicitDirtyIds.has(id)) {
              // Another client modified this item more recently and this client didn't explicitly edit it -> preserve server's newer version
              continue;
            } else if (existing.serialized !== itemSerialized || existing.sortOrder !== idx || existing.isDeleted) {
              await this.upsertEntityRow(tx, col.table, item, idx, existing.serialized !== itemSerialized || existing.isDeleted ? newVersion : existing.version, false);
              if (existing.serialized !== itemSerialized || existing.isDeleted) changedItemsCount++;
            }
          }

          // Handle deletions safely
          for (const [existingId, existing] of existingMap.entries()) {
            if (existing.isDeleted) continue;
            if (explicitDeletedIds.has(existingId)) {
              await this.upsertEntityRow(tx, col.table, existing.payload, existing.sortOrder, newVersion, true);
              changedItemsCount++;
              continue;
            }
            if (!incomingIds.has(existingId)) {
              if (forceReplace || !isConcurrent || existing.version <= (baseVersion || 0)) {
                await this.upsertEntityRow(tx, col.table, existing.payload, existing.sortOrder, newVersion, true);
                changedItemsCount++;
              }
              // Otherwise: created by another client AFTER baseVersion -> KEEP IT!
            }
          }
        }

        const mutRes = await tx.query(
          `INSERT INTO sync_mutations (version, client_id, operation, entity_type, client_timestamp, server_timestamp, summary)
           VALUES ($1, $2, $3, $4, $5::timestamptz, $6::timestamptz, $7)
           RETURNING seq_id`,
          [
            newVersion,
            senderClientId,
            isConcurrent ? 'concurrent_merge_sync' : (forceReplace ? 'full_replace' : 'sync_update'),
            'database',
            clientTimestamp || nowIso,
            nowIso,
            `v${newVersion} from ${senderClientId} (base=${baseVersion ?? 'none'}, merged=${isConcurrent}, changes=${changedItemsCount})`,
          ]
        );

        resultMeta = {
          version: newVersion,
          seqId: Number(mutRes.rows[0]?.seq_id || 0),
          lastUpdated: nowIso,
          mergedConcurrent: isConcurrent,
        };
      });

      const snapshot = await this.getDatabaseSnapshot();
      return {
        ...resultMeta,
        data: snapshot,
      };
    });
  }

  /**
   * Granular ordered mutation for single-entity chronological operations
   */
  async mutateEntity({ collection, action, item, id, clientId, clientTimestamp }) {
    await this.init();
    const colDef = COLLECTIONS.find((c) => c.key === collection);
    if (!colDef) {
      throw new Error(`Unknown collection: ${collection}`);
    }

    return this.enqueueWrite(async () => {
      let resultMeta = { version: 1, seqId: 0, lastUpdated: new Date().toISOString() };
      const targetId = String(id || item?.id || '');
      if (!targetId) throw new Error('Entity id is required');

      await this.withTransaction(async (tx) => {
        const stateRes = await tx.query('SELECT version FROM company_state WHERE id = 1');
        const newVersion = Number(stateRes.rows[0]?.version || 1) + 1;
        const nowIso = new Date().toISOString();

        await tx.query('UPDATE company_state SET version = $1, last_updated = $2::timestamptz WHERE id = 1', [
          newVersion,
          nowIso,
        ]);

        if (action === 'delete') {
          const prevRes = await tx.query(`SELECT payload, sort_order FROM ${colDef.table} WHERE id = $1`, [targetId]);
          const prevPayload = prevRes.rows[0]?.payload || { id: targetId };
          const sortOrder = Number(prevRes.rows[0]?.sort_order || 0);
          await this.upsertEntityRow(tx, colDef.table, prevPayload, sortOrder, newVersion, true);
        } else {
          const existingRes = await tx.query(`SELECT sort_order FROM ${colDef.table} WHERE id = $1`, [targetId]);
          const minOrderRes = await tx.query(`SELECT COALESCE(MIN(sort_order), 0) AS min_ord FROM ${colDef.table}`);
          const sortOrder = existingRes.rows[0] ? Number(existingRes.rows[0].sort_order) : Number(minOrderRes.rows[0].min_ord) - 1;
          await this.upsertEntityRow(tx, colDef.table, { ...item, id: targetId }, sortOrder, newVersion, false);
        }

        const mutRes = await tx.query(
          `INSERT INTO sync_mutations (version, client_id, operation, entity_type, entity_id, client_timestamp, server_timestamp, summary)
           VALUES ($1, $2, $3, $4, $5, $6::timestamptz, $7::timestamptz, $8)
           RETURNING seq_id`,
          [
            newVersion,
            String(clientId || 'unknown_client'),
            action === 'delete' ? 'entity_delete' : 'entity_upsert',
            collection,
            targetId,
            clientTimestamp || nowIso,
            nowIso,
            `${action} ${collection}:${targetId}`,
          ]
        );

        resultMeta = {
          version: newVersion,
          seqId: Number(mutRes.rows[0]?.seq_id || 0),
          lastUpdated: nowIso,
        };
      });

      const snapshot = await this.getDatabaseSnapshot();
      return { ...resultMeta, data: snapshot };
    });
  }

  async resetTransactionalData(defaultAccounts = [], senderClientId = 'system_reset') {
    await this.init();
    return this.enqueueWrite(async () => {
      let resultMeta = { version: 1, seqId: 0, lastUpdated: new Date().toISOString() };

      await this.withTransaction(async (tx) => {
        const stateRes = await tx.query('SELECT version FROM company_state WHERE id = 1');
        const newVersion = Number(stateRes.rows[0]?.version || 1) + 1;
        const nowIso = new Date().toISOString();

        await tx.query('UPDATE company_state SET version = $1, last_updated = $2::timestamptz WHERE id = 1', [
          newVersion,
          nowIso,
        ]);

        for (const col of COLLECTIONS) {
          if (col.key === 'backups') continue; // keep safety snapshots on server
          await tx.query(`UPDATE ${col.table} SET is_deleted = TRUE, version = $1, updated_at = NOW() WHERE is_deleted = FALSE`, [
            newVersion,
          ]);
        }

        if (Array.isArray(defaultAccounts) && defaultAccounts.length > 0) {
          for (let i = 0; i < defaultAccounts.length; i++) {
            await this.upsertEntityRow(tx, 'chart_of_accounts', defaultAccounts[i], i, newVersion, false);
          }
        }

        const mutRes = await tx.query(
          `INSERT INTO sync_mutations (version, client_id, operation, entity_type, server_timestamp, summary)
           VALUES ($1, $2, 'reset_data', 'database', $3::timestamptz, $4)
           RETURNING seq_id`,
          [newVersion, String(senderClientId), nowIso, `Database reset to zero by ${senderClientId}`]
        );

        resultMeta = {
          version: newVersion,
          seqId: Number(mutRes.rows[0]?.seq_id || 0),
          lastUpdated: nowIso,
        };
      });

      const snapshot = await this.getDatabaseSnapshot();
      return { ...resultMeta, data: snapshot };
    });
  }

  async getSyncLog(limit = 50) {
    await this.init();
    const res = await this.query(
      `SELECT seq_id, version, client_id, operation, entity_type, entity_id, client_timestamp, server_timestamp, summary
       FROM sync_mutations ORDER BY seq_id DESC LIMIT $1`,
      [Math.min(200, Math.max(1, Number(limit) || 50))]
    );
    return res.rows;
  }

  async logBotBackupAttempt({
    platform,
    targetChatId,
    status,
    triggerSource = 'manual',
    message = '',
    fileSizeKb = 0,
    dbVersion = 0,
  }) {
    await this.init();
    try {
      const res = await this.query(
        `INSERT INTO bot_backup_logs (platform, target_chat_id, status, trigger_source, message, file_size_kb, db_version)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id, platform, target_chat_id, status, trigger_source, message, file_size_kb, db_version, created_at`,
        [
          String(platform || 'telegram'),
          String(targetChatId || ''),
          String(status || 'unknown'),
          String(triggerSource || 'manual'),
          String(message || ''),
          Number(fileSizeKb || 0),
          Number(dbVersion || 0),
        ]
      );
      return res.rows[0];
    } catch (err) {
      console.error('[PostgreSQL Bot Backup Log] Error:', err.message);
      return null;
    }
  }

  async getBotBackupLogs(limit = 50) {
    await this.init();
    const res = await this.query(
      `SELECT id, platform, target_chat_id, status, trigger_source, message, file_size_kb, db_version, created_at
       FROM bot_backup_logs ORDER BY id DESC LIMIT $1`,
      [Math.min(200, Math.max(1, Number(limit) || 50))]
    );
    return res.rows;
  }

  async dispatchBotBackup({ platform, botToken, chatId, backupJSONString, companyName, triggerSource = 'manual' }) {
    await this.init();
    const cleanToken = String(botToken || '').trim();
    const cleanChatId = String(chatId || '').trim();
    const jsonPayload = String(backupJSONString || '');
    const sizeKb = Number((Buffer.byteLength(jsonPayload, 'utf8') / 1024).toFixed(1));
    const versionInfo = await this.getVersionInfo();

    if (!platform || !cleanToken || !cleanChatId || !jsonPayload) {
      const errMsg = 'پارامترهای ارسالی ناقص است.';
      await this.logBotBackupAttempt({
        platform: platform || 'unknown',
        targetChatId: cleanChatId,
        status: 'failed',
        triggerSource,
        message: errMsg,
        fileSizeKb: sizeKb,
        dbVersion: versionInfo.version,
      });
      return { ok: false, description: errMsg };
    }

    if (!['telegram', 'bale'].includes(platform) || !/^[0-9A-Za-z:_-]{10,128}$/.test(cleanToken) || !/^[0-9A-Za-z_@-]{1,64}$/.test(cleanChatId)) {
      return { ok: false, description: 'پلتفرم، توکن ربات یا شناسه چت نامعتبر است.' };
    }

    const safeCompany = String(companyName || 'Hesabdari_Meh').replace(/\s+/g, '_');
    const isSqlPayload =
      jsonPayload.trimStart().startsWith('--') || jsonPayload.toUpperCase().includes('CREATE TABLE IF NOT EXISTS');
    const finalPayload = isSqlPayload ? jsonPayload : await this.generateSqlBackup();
    const finalSizeKb = Number((Buffer.byteLength(finalPayload, 'utf8') / 1024).toFixed(1));
    const fileName = `backup_${safeCompany}_${new Date().toISOString().slice(0, 10)}.sql`;
    const caption = `🛡️ پشتیبان کامل PostgreSQL (.sql) سیستم حسابداری مِه\n🏢 فروشگاه/شرکت: ${
      companyName || 'حسابداری مِه'
    }\n📅 تاریخ: ${new Date().toLocaleDateString('fa-IR')}\n⏰ ساعت: ${new Date().toLocaleTimeString(
      'fa-IR'
    )}\n🔢 نسخه دیتابیس: v${versionInfo.version}\n💾 حجم فایل SQL: ${finalSizeKb} KB`;

    const apiUrl =
      platform === 'bale'
        ? `https://tapi.bale.ai/bot${cleanToken}/sendDocument`
        : `https://api.telegram.org/bot${cleanToken}/sendDocument`;

    try {
      const formData = new FormData();
      formData.append('chat_id', cleanChatId);
      formData.append('caption', caption);
      const blob = new Blob([finalPayload], { type: 'application/sql; charset=utf-8' });
      formData.append('document', blob, fileName);

      const response = await fetch(apiUrl, {
        method: 'POST',
        body: formData,
        redirect: 'manual',
        signal: AbortSignal.timeout(20000),
      });
      const data = await response.json();

      await this.logBotBackupAttempt({
        platform,
        targetChatId: cleanChatId,
        status: data && data.ok ? 'success' : 'failed',
        triggerSource,
        message: data && data.ok ? 'ارسال موفق فایل پشتیبان' : data?.description || 'خطای پیام‌رسان',
        fileSizeKb: sizeKb,
        dbVersion: versionInfo.version,
      });

      return data;
    } catch (err) {
      const errMsg = err?.message || 'خطا در ارتباط سرور با پیام‌رسان';
      await this.logBotBackupAttempt({
        platform,
        targetChatId: cleanChatId,
        status: 'failed',
        triggerSource,
        message: errMsg,
        fileSizeKb: sizeKb,
        dbVersion: versionInfo.version,
      });
      return { ok: false, description: errMsg };
    }
  }

  async dispatchBotDocument({
    platform,
    botToken,
    chatId,
    caption,
    documentContent,
    documentBase64,
    imageBase64,
    fileName,
    mimeType = 'text/html',
    replyMarkup,
    triggerSource = 'dispatch_workflow',
  }) {
    await this.init();
    const cleanToken = String(botToken || '').trim();
    const cleanChatId = String(chatId || '').trim();
    const textCaption = String(caption || '').trim();
    const docText = documentContent ? String(documentContent) : '';
    const imgB64 = imageBase64 ? String(imageBase64).replace(/^data:[^;]+;base64,/, '').trim() : '';
    const docB64 = documentBase64 ? String(documentBase64).replace(/^data:[^;]+;base64,/, '').trim() : '';

    if (!platform || !cleanToken || !cleanChatId || (!textCaption && !docText && !imgB64 && !docB64)) {
      return { ok: false, description: 'پارامترهای ارسال پیام یا فایل به ربات ناقص است.' };
    }

    if (
      !['telegram', 'bale'].includes(platform) ||
      !/^[0-9A-Za-z:_-]{10,128}$/.test(cleanToken) ||
      !/^[0-9A-Za-z_@-]{1,64}$/.test(cleanChatId)
    ) {
      return { ok: false, description: 'پلتفرم، توکن ربات یا شناسه چت نامعتبر است.' };
    }

    const MAX_BINARY_BYTES = 10 * 1024 * 1024;
    const safeFileName = String(fileName || (imgB64 ? 'image.png' : docB64 ? 'document.pdf' : 'document.html'))
      .replace(/[^a-zA-Z0-9._-]/g, '_')
      .slice(0, 120);

    let mediaBuffer = null;
    let resolvedMime = String(mimeType || '').toLowerCase();
    let isPhoto = false;

    if (imgB64) {
      mediaBuffer = Buffer.from(imgB64, 'base64');
      if (mediaBuffer.length === 0 || mediaBuffer.length > MAX_BINARY_BYTES) {
        return { ok: false, description: 'حجم فایل تصویر نامعتبر یا بیش از ۱۰ مگابایت است.' };
      }
      const isJpeg = mediaBuffer[0] === 0xff && mediaBuffer[1] === 0xd8;
      resolvedMime = isJpeg ? 'image/jpeg' : 'image/png';
      isPhoto = true;
    } else if (docB64) {
      mediaBuffer = Buffer.from(docB64, 'base64');
      if (mediaBuffer.length === 0 || mediaBuffer.length > MAX_BINARY_BYTES) {
        return { ok: false, description: 'حجم فایل پیوست نامعتبر یا بیش از ۱۰ مگابایت است.' };
      }
      if (!['application/pdf', 'text/html', 'text/plain', 'image/png', 'image/jpeg'].includes(resolvedMime)) {
        resolvedMime = 'application/pdf';
      }
    }

    const sizeKb = Number(
      ((mediaBuffer ? mediaBuffer.length : Buffer.byteLength(docText || textCaption, 'utf8')) / 1024).toFixed(1)
    );
    const versionInfo = await this.getVersionInfo();

    const baseUrl =
      platform === 'bale'
        ? `https://tapi.bale.ai/bot${cleanToken}`
        : `https://api.telegram.org/bot${cleanToken}`;

    const splitCaption = (raw, firstMax = 1000, chunkMax = 3800) => {
      const full = String(raw || '').trim();
      if (!full) return { first: '', restChunks: [] };
      if (full.length <= firstMax) return { first: full, restChunks: [] };
      let cut = full.lastIndexOf('\n', firstMax);
      if (cut < 250) cut = firstMax;
      const first = full.slice(0, cut).trim();
      let remainder = full.slice(cut).trim();
      const restChunks = [];
      while (remainder.length > 0) {
        if (remainder.length <= chunkMax) {
          restChunks.push(remainder);
          break;
        }
        let c = remainder.lastIndexOf('\n', chunkMax);
        if (c < 400) c = chunkMax;
        restChunks.push(remainder.slice(0, c).trim());
        remainder = remainder.slice(c).trim();
      }
      return { first, restChunks };
    };

    const sendPlainMessage = async (text, markup) => {
      const body = { chat_id: cleanChatId, text: String(text || '').slice(0, 4096) };
      if (markup && typeof markup === 'object') body.reply_markup = markup;
      const response = await fetch(`${baseUrl}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        redirect: 'manual',
        signal: AbortSignal.timeout(20000),
      });
      return await response.json();
    };

    try {
      let data;
      if (isPhoto && mediaBuffer) {
        const { first, restChunks } = splitCaption(textCaption, 980);
        const formData = new FormData();
        formData.append('chat_id', cleanChatId);
        if (first) formData.append('caption', first);
        if (replyMarkup && restChunks.length === 0) {
          formData.append('reply_markup', JSON.stringify(replyMarkup));
        }
        const photoExtName = resolvedMime === 'image/jpeg' ? safeFileName.replace(/\.png$/i, '.jpg') : safeFileName;
        const blob = new Blob([mediaBuffer], { type: resolvedMime });
        formData.append('photo', blob, photoExtName);
        const response = await fetch(`${baseUrl}/sendPhoto`, {
          method: 'POST',
          body: formData,
          redirect: 'manual',
          signal: AbortSignal.timeout(25000),
        });
        data = await response.json();

        if (data && data.ok && restChunks.length > 0) {
          for (let i = 0; i < restChunks.length; i++) {
            await sendPlainMessage(restChunks[i], i === restChunks.length - 1 ? replyMarkup : undefined);
          }
        }
      } else if (mediaBuffer || docText) {
        const { first, restChunks } = splitCaption(textCaption, 980);
        const formData = new FormData();
        formData.append('chat_id', cleanChatId);
        if (first) formData.append('caption', first);
        if (replyMarkup && restChunks.length === 0) {
          formData.append('reply_markup', JSON.stringify(replyMarkup));
        }
        const blob = mediaBuffer
          ? new Blob([mediaBuffer], { type: resolvedMime })
          : new Blob([docText], { type: resolvedMime || 'text/html' });
        formData.append('document', blob, safeFileName);
        const response = await fetch(`${baseUrl}/sendDocument`, {
          method: 'POST',
          body: formData,
          redirect: 'manual',
          signal: AbortSignal.timeout(25000),
        });
        data = await response.json();

        if (data && data.ok && restChunks.length > 0) {
          for (let i = 0; i < restChunks.length; i++) {
            await sendPlainMessage(restChunks[i], i === restChunks.length - 1 ? replyMarkup : undefined);
          }
        }
      } else {
        const { first, restChunks } = splitCaption(textCaption, 3800);
        data = await sendPlainMessage(first, restChunks.length === 0 ? replyMarkup : undefined);
        if (data && data.ok && restChunks.length > 0) {
          for (let i = 0; i < restChunks.length; i++) {
            await sendPlainMessage(restChunks[i], i === restChunks.length - 1 ? replyMarkup : undefined);
          }
        }
      }

      if (triggerSource !== 'interactive_reply') {
        await this.logBotBackupAttempt({
          platform,
          targetChatId: cleanChatId,
          status: data && data.ok ? 'success' : 'failed',
          triggerSource,
          message: data && data.ok ? `ارسال موفق ${safeFileName}` : data?.description || 'خطای پیام‌رسان',
          fileSizeKb: sizeKb,
          dbVersion: versionInfo.version,
        });
      }

      return data;
    } catch (err) {
      const errMsg = err?.message || 'خطا در ارتباط سرور با پیام‌رسان';
      if (triggerSource !== 'interactive_reply') {
        await this.logBotBackupAttempt({
          platform,
          targetChatId: cleanChatId,
          status: 'failed',
          triggerSource,
          message: errMsg,
          fileSizeKb: sizeKb,
          dbVersion: versionInfo.version,
        });
      }
      return { ok: false, description: errMsg };
    }
  }

  // ==================== Server-side Bot PDF Cache & Role-Based Interactive Listener ====================

  getBotPdfCacheDir() {
    const dir = path.join(this.dataDir || path.join(process.cwd(), 'data'), 'bot-pdf-cache');
    try {
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    } catch {
      // Ignore if read-only
    }
    return dir;
  }

  sanitizeBotCacheKey(cacheKey) {
    return String(cacheKey || '')
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .slice(0, 80);
  }

  cacheBotPdf({ cacheKey, fileName, pdfBase64 }) {
    const safeKey = this.sanitizeBotCacheKey(cacheKey);
    const cleanB64 = String(pdfBase64 || '').replace(/^data:[^;]+;base64,/, '').trim();
    if (!safeKey || !cleanB64) return false;
    const buf = Buffer.from(cleanB64, 'base64');
    if (buf.length < 100 || buf.length > 10 * 1024 * 1024) return false;
    const safeFileName = String(fileName || `${safeKey}.pdf`).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);
    if (!this._botPdfMemoryCache) this._botPdfMemoryCache = new Map();
    const record = {
      fileName: safeFileName,
      pdfBase64: cleanB64,
      updatedAt: Date.now(),
    };
    this._botPdfMemoryCache.set(safeKey, record);
    try {
      const target = path.join(this.getBotPdfCacheDir(), `${safeKey}.json`);
      fs.writeFileSync(target, JSON.stringify(record), 'utf8');
    } catch {
      // Memory cache still holds it
    }
    return true;
  }

  getCachedBotPdf(cacheKey) {
    const safeKey = this.sanitizeBotCacheKey(cacheKey);
    if (!safeKey) return null;
    if (!this._botPdfMemoryCache) this._botPdfMemoryCache = new Map();
    if (this._botPdfMemoryCache.has(safeKey)) {
      return this._botPdfMemoryCache.get(safeKey);
    }
    try {
      const target = path.join(this.getBotPdfCacheDir(), `${safeKey}.json`);
      if (fs.existsSync(target)) {
        const parsed = JSON.parse(fs.readFileSync(target, 'utf8'));
        if (parsed && parsed.pdfBase64) {
          this._botPdfMemoryCache.set(safeKey, parsed);
          return parsed;
        }
      }
    } catch {
      // Ignore corrupt cache file
    }
    return null;
  }

  buildBotFallbackPdfBuffer(titleAscii, linesAscii) {
    try {
      const { jsPDF } = require('jspdf');
      const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
      doc.setFillColor(11, 70, 62);
      doc.rect(10, 10, 190, 16, 'F');
      doc.setTextColor(255, 255, 255);
      doc.setFontSize(12);
      doc.text(String(titleAscii || 'Hesabdari Meh Report').slice(0, 80), 15, 20);
      doc.setTextColor(23, 23, 23);
      doc.setFontSize(9);
      let y = 35;
      for (const line of linesAscii || []) {
        if (y > 280) {
          doc.addPage();
          y = 18;
        }
        doc.text(String(line || '').slice(0, 110), 14, y);
        y += 6;
      }
      const dataUri = doc.output('datauristring');
      const idx = dataUri.indexOf(',');
      return idx >= 0 ? dataUri.slice(idx + 1) : null;
    } catch {
      return null;
    }
  }

  computeContactBalancesFromSnapshot(db) {
    const contacts = db.contacts || [];
    const invoices = db.invoices || [];
    const ftxs = db.financialTransactions || [];
    const cheques = db.cheques || [];
    const vouchers = db.vouchers || [];

    const byId = new Map();
    for (const c of contacts) {
      const initAmt = Number(c.initialBalance || 0);
      const initDebit = c.initialBalanceType !== 'credit' ? initAmt : 0;
      const initCredit = c.initialBalanceType === 'credit' ? initAmt : 0;
      byId.set(c.id, {
        contact: c,
        totalDebit: initDebit,
        totalCredit: initCredit,
        salesTotal: 0,
        invoiceCount: 0,
      });
    }

    for (const inv of invoices) {
      const entry = byId.get(inv.contactId);
      if (!entry) continue;
      entry.invoiceCount += 1;
      const grand = Number(inv.grandTotal || 0);
      const cashSum = (inv.settlement?.cashPayments || []).reduce((s, p) => s + Number(p.amount || 0), 0);
      const bankSum = (inv.settlement?.bankPayments || []).reduce((s, p) => s + Number(p.amount || 0), 0);
      const chequeSum = (inv.settlement?.chequePayments || []).reduce((s, p) => s + Number(p.amount || 0), 0);
      const disc = Number(inv.settlement?.discountAmount || 0);
      const settled = cashSum + bankSum + chequeSum + disc;

      if (inv.type === 'sales') {
        entry.salesTotal += grand;
        entry.totalDebit += grand;
        entry.totalCredit += settled;
      } else if (inv.type === 'purchase_return') {
        entry.totalDebit += grand;
        entry.totalCredit += settled;
      } else if (inv.type === 'purchase' || inv.type === 'sales_return') {
        entry.totalCredit += grand;
        entry.totalDebit += settled;
      }
    }

    for (const ftx of ftxs) {
      if (!ftx.contactId) continue;
      const entry = byId.get(ftx.contactId);
      if (!entry) continue;
      const amt = Number(ftx.amount || 0);
      if (ftx.type === 'receipt') entry.totalCredit += amt;
      else if (ftx.type === 'payment') entry.totalDebit += amt;
    }

    for (const ch of cheques) {
      const entry = byId.get(ch.contactId);
      if (entry && ch.sourceRefType !== 'invoice') {
        const amt = Number(ch.amount || 0);
        if (ch.type === 'receive' && ch.status !== 'returned') {
          if (ch.status === 'bounced') {
            // Bounced cheque restores debit
          } else {
            entry.totalCredit += amt;
          }
        } else if (ch.type === 'pay' && ch.status !== 'returned') {
          entry.totalDebit += amt;
        }
      }
      if (ch.endorsedToContactId && ch.status === 'endorsed') {
        const endorsedEntry = byId.get(ch.endorsedToContactId);
        if (endorsedEntry) {
          endorsedEntry.totalDebit += Number(ch.amount || 0);
        }
      }
    }

    // Include purely manual vouchers referencing contactId (not auto-generated from invoices/ftx)
    const linkedVoucherIds = new Set();
    for (const inv of invoices) if (inv.voucherId) linkedVoucherIds.add(inv.voucherId);
    for (const ftx of ftxs) if (ftx.voucherId) linkedVoucherIds.add(ftx.voucherId);
    for (const exp of db.expenses || []) if (exp.voucherId) linkedVoucherIds.add(exp.voucherId);
    for (const v of vouchers) {
      if (linkedVoucherIds.has(v.id)) continue;
      for (const ln of v.lines || []) {
        if (!ln.contactId) continue;
        const entry = byId.get(ln.contactId);
        if (!entry) continue;
        entry.totalDebit += Number(ln.debit || 0);
        entry.totalCredit += Number(ln.credit || 0);
      }
    }

    return Array.from(byId.values()).map((e) => ({
      contact: e.contact,
      totalDebit: Math.round(e.totalDebit),
      totalCredit: Math.round(e.totalCredit),
      signedBalance: Math.round(e.totalDebit - e.totalCredit),
      salesTotal: Math.round(e.salesTotal),
      invoiceCount: e.invoiceCount,
    }));
  }

  /**
   * Resolve exact bot sender role & permissions directly from PostgreSQL on every command.
   * Priority:
   *  1) admin (configured admin chat IDs OR active app_user with role='admin')
   *  2) app_user (active app_user linked via telegram_chat_id / bale_chat_id)
   *  3) report_manager (listed in telegramReportManagerChatIds / baleReportManagerChatIds)
   *  4) customer (contact linked via telegramChatId / baleChatId)
   *  5) guest (unlinked sender — limited strictly to verified Tafsili invoice lookup + own chat ID)
   */
  async resolveBotActor(platform, chatId, db) {
    const cleanId = String(chatId || '').trim();
    const botCfg = db.settings?.botBackup || {};
    const parseList = (raw) =>
      String(raw || '')
        .split(/[\n,;]+/)
        .map((s) => s.trim())
        .filter(Boolean);

    const adminIds = parseList(platform === 'bale' ? botCfg.baleAdminChatIds : botCfg.telegramAdminChatIds);
    const managerIds = parseList(
      platform === 'bale' ? botCfg.baleReportManagerChatIds : botCfg.telegramReportManagerChatIds
    );

    const users = await this.listUsers();
    const matchedUser = users.find((u) => {
      const target = platform === 'bale' ? u.baleChatId : u.telegramChatId;
      return target && parseList(target).includes(cleanId);
    });

    if (matchedUser && !matchedUser.isActive) {
      return { tier: 'disabled', displayName: matchedUser.fullName, caps: {} };
    }

    if (adminIds.includes(cleanId) || (matchedUser && matchedUser.role === 'admin')) {
      return {
        tier: 'admin',
        displayName: matchedUser?.fullName || 'مدیر کل سامانه',
        user: matchedUser || null,
        caps: {
          reports: true,
          summary: true,
          invoices: true,
          warehouses: true,
          warehousesWithPrices: true,
          cheques: true,
          backup: true,
        },
      };
    }

    if (matchedUser) {
      const p = matchedUser.permissions || {};
      const secs = Array.isArray(p.sections) ? p.sections : [];
      const isReportMgr = managerIds.includes(cleanId);
      const canReports = Boolean(p.canExportReports || secs.includes('reports') || isReportMgr);
      const canInvoices = Boolean(secs.includes('invoices') || secs.includes('contacts'));
      const canWarehouses = Boolean(p.canManageWarehouses || secs.includes('warehouses'));
      const canCheques = Boolean(secs.includes('cheques') || p.canApprovePayments);
      const canBackup = Boolean(p.canManageBackupAndYearEnd);
      return {
        tier: 'app_user',
        displayName: matchedUser.fullName,
        user: matchedUser,
        caps: {
          reports: canReports,
          summary: canReports,
          invoices: canInvoices,
          warehouses: canWarehouses,
          warehousesWithPrices: Boolean(canReports || canInvoices),
          cheques: canCheques,
          backup: canBackup,
        },
      };
    }

    if (managerIds.includes(cleanId)) {
      return {
        tier: 'report_manager',
        displayName: 'مدیر مجاز گزارش‌ها',
        caps: {
          reports: true,
          summary: true,
          invoices: false,
          warehouses: false,
          warehousesWithPrices: false,
          cheques: false,
          backup: false,
        },
      };
    }

    const matchedContacts = (db.contacts || []).filter((c) => {
      const target = platform === 'bale' ? c.baleChatId : c.telegramChatId;
      return target && parseList(target).includes(cleanId);
    });
    if (matchedContacts.length > 0) {
      return {
        tier: 'customer',
        displayName: matchedContacts[0].name || 'مشتری گرامی',
        contacts: matchedContacts,
        caps: { customerSelf: true },
      };
    }

    return {
      tier: 'guest',
      displayName: 'کاربر مهمان',
      contacts: [],
      caps: { customerLookup: botCfg.allowCustomerInvoiceLookup !== false },
    };
  }

  buildInteractiveBotReplyMarkup(actor) {
    if (actor.tier === 'disabled') {
      return { remove_keyboard: true };
    }
    const rows = [];
    if (actor.tier === 'admin' || actor.tier === 'app_user' || actor.tier === 'report_manager') {
      if (actor.caps.reports) {
        rows.push([{ text: '📊 بدهکاران و بستانکاران' }, { text: '🟢 بدهکاران' }, { text: '🔴 بستانکاران' }]);
      }
      const midRow = [];
      if (actor.caps.summary) midRow.push({ text: '📈 خلاصه مالی' });
      if (actor.caps.invoices) midRow.push({ text: '🧾 جستجوی فاکتور' });
      if (midRow.length > 0) rows.push(midRow);

      const opsRow = [];
      if (actor.caps.warehouses) opsRow.push({ text: '📦 حواله‌ها و خروج' });
      if (actor.caps.cheques) opsRow.push({ text: '💳 هشدار چک‌ها' });
      if (actor.caps.backup) opsRow.push({ text: '💾 وضعیت بکاپ' });
      if (opsRow.length > 0) rows.push(opsRow);

      rows.push([{ text: 'ℹ️ راهنما و شناسه من' }]);
      return { keyboard: rows, resize_keyboard: true, is_persistent: true };
    }

    if (actor.tier === 'customer') {
      rows.push([{ text: '🧾 فاکتورهای من' }, { text: '💰 مانده حساب من' }]);
      rows.push([{ text: '📑 آخرین فاکتور (PDF)' }, { text: 'ℹ️ راهنما و شناسه من' }]);
      return { keyboard: rows, resize_keyboard: true, is_persistent: true };
    }

    if (actor.caps.customerLookup) {
      rows.push([{ text: '🧾 دریافت فاکتور با کد تفصیلی' }]);
    }
    rows.push([{ text: 'ℹ️ راهنما و شناسه من' }]);
    return { keyboard: rows, resize_keyboard: true, is_persistent: true };
  }

  /**
   * Server-side interactive polling listener (getUpdates) for Telegram & Bale.
   * Works cleanly behind NAT/LAN without needing public webhooks or open ports.
   * Enforces strict RBAC menus and permission checks on every incoming command.
   */
  startInteractiveBotListener() {
    if (this._interactiveBotTimer) return;
    this._botOffsets = { telegram: 0, bale: 0 };
    this._botVerifyFailures = new Map();
    this._interactivePollingBusy = false;

    const toLatinDigits = (s) =>
      String(s || '')
        .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 1776))
        .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 1632));

    const fmtNum = (n) => Number(n || 0).toLocaleString('fa-IR');

    const checkVerifyRateLimit = (key) => {
      const now = Date.now();
      const rec = this._botVerifyFailures.get(key);
      if (!rec || now - rec.firstAt > 15 * 60 * 1000) return true;
      return rec.count < 8;
    };

    const recordVerifyFailure = (key) => {
      const now = Date.now();
      const rec = this._botVerifyFailures.get(key);
      if (!rec || now - rec.firstAt > 15 * 60 * 1000) {
        this._botVerifyFailures.set(key, { count: 1, firstAt: now });
      } else {
        rec.count += 1;
      }
    };

    const handleCommand = async (platform, botToken, chatId, rawText, db) => {
      const botCfg = db.settings?.botBackup || {};
      const companyName = db.settings?.companyName || 'حسابداری مِه';
      const currency = db.settings?.currency || 'تومان';
      const text = String(rawText || '').trim();
      const normalized = toLatinDigits(text).trim();
      const lower = normalized.toLowerCase();

      const actor = await this.resolveBotActor(platform, chatId, db);
      const markup = this.buildInteractiveBotReplyMarkup(actor);

      const reply = (caption, extra = {}) =>
        this.dispatchBotDocument({
          platform,
          botToken,
          chatId,
          caption,
          replyMarkup: markup,
          triggerSource: 'interactive_reply',
          ...extra,
        });

      if (actor.tier === 'disabled') {
        await this.dispatchBotDocument({
          platform,
          botToken,
          chatId,
          caption: '⛔ حساب کاربری شما در سامانه غیرفعال شده است. امکان استفاده از ربات وجود ندارد.',
          replyMarkup: { remove_keyboard: true },
          triggerSource: 'interactive_reply',
        });
        return;
      }

      const sendDenied = async () => {
        await reply('⛔ شما مجوز دسترسی به این بخش یا گزارش را ندارید.\nبرای مشاهده گزینه‌های مجاز خود دکمه «راهنما و شناسه من» را بزنید.');
      };

      const sendRoleMenu = async () => {
        const tierLabel =
          actor.tier === 'admin'
            ? 'مدیر کل (دسترسی کامل)'
            : actor.tier === 'app_user'
            ? `کاربر سامانه — ${actor.displayName}`
            : actor.tier === 'report_manager'
            ? 'مدیر مجاز گزارش‌های مالی'
            : actor.tier === 'customer'
            ? `پورتال مشتری — ${actor.displayName}`
            : 'کاربر مهمان';

        const lines = [
          `👋 سلام! به ربات رسمی «${companyName}» خوش آمدید.`,
          `🪪 سطح دسترسی شما: ${tierLabel}`,
          `🔢 شناسه چت شما: ${chatId}`,
          '────────────────────',
        ];
        if (actor.tier === 'admin' || actor.tier === 'app_user' || actor.tier === 'report_manager') {
          if (actor.caps.reports) lines.push('• /debtors — گزارش PDF بدهکاران\n• /creditors — گزارش PDF بستانکاران\n• /report — گزارش کامل بدهکاران و بستانکاران (PDF)');
          if (actor.caps.summary) lines.push('• /summary — خلاصه لحظه‌ای نقد و بانک');
          if (actor.caps.invoices) lines.push('• /factor <کد_تفصیلی> — دریافت فاکتور مشتری (PDF)');
          if (actor.caps.warehouses) lines.push('• /dispatches — وضعیت حواله‌ها و خروج‌های اخیر');
          if (actor.caps.cheques) lines.push('• /cheques — چک‌های در جریان نزدیک به سررسید');
          if (actor.caps.backup) lines.push('• /backup — وضعیت آخرین پشتیبان‌گیری');
        } else if (actor.tier === 'customer') {
          lines.push('• دکمه «فاکتورهای من» — لیست فاکتورهای شما');
          lines.push('• دکمه «مانده حساب من» — مانده و گردش حساب شما');
          lines.push('• دکمه «آخرین فاکتور (PDF)» — دریافت فایل PDF آخرین فاکتور');
          lines.push('• یا ارسال: /factor <شماره_فاکتور>');
        } else if (actor.caps.customerLookup) {
          lines.push('جهت دریافت فاکتور خود، کد تفصیلی و ۴ رقم آخر شماره موبایل را ارسال کنید:');
          lines.push('مثال: /factor 1001 4567');
          lines.push('یا برای اتصال مستقیم حساب، شناسه چت بالا را به واحد حسابداری بدهید.');
        } else {
          lines.push('برای فعال‌سازی دسترسی، شناسه چت بالا را در اختیار واحد حسابداری قرار دهید.');
        }
        await reply(lines.join('\n'));
      };

      // 1) Menu / Help
      if (
        lower === '/start' ||
        lower === '/help' ||
        lower === '/menu' ||
        text.includes('راهنما') ||
        text === 'منو'
      ) {
        await sendRoleMenu();
        return;
      }

      // 2) Debtors / Creditors / Combined PDF Report (RBAC enforced)
      const isDebtorsCmd = lower === '/debtors' || text === 'بدهکاران' || text.includes('فقط بدهکاران') || text === '🟢 بدهکاران';
      const isCreditorsCmd = lower === '/creditors' || text === 'بستانکاران' || text.includes('فقط بستانکاران') || text === '🔴 بستانکاران';
      const isCombinedCmd =
        lower === '/report' ||
        text === 'گزارش' ||
        text === 'تراز اشخاص' ||
        text.includes('بدهکاران و بستانکاران');

      if (isDebtorsCmd || isCreditorsCmd || isCombinedCmd) {
        if (!actor.caps.reports) {
          await sendDenied();
          return;
        }
        const mode = isDebtorsCmd ? 'debtors' : isCreditorsCmd ? 'creditors' : 'combined';
        const balances = this.computeContactBalancesFromSnapshot(db);
        const filtered = balances
          .filter((b) => {
            if (mode === 'debtors') return b.signedBalance > 0;
            if (mode === 'creditors') return b.signedBalance < 0;
            return b.signedBalance !== 0;
          })
          .sort((a, b) => (mode === 'creditors' ? a.signedBalance - b.signedBalance : b.signedBalance - a.signedBalance));

        const totalDebtors = filtered.filter((x) => x.signedBalance > 0).reduce((s, x) => s + x.signedBalance, 0);
        const totalCreditors = filtered.filter((x) => x.signedBalance < 0).reduce((s, x) => s + Math.abs(x.signedBalance), 0);

        const modeTitle =
          mode === 'debtors'
            ? 'لیست بدهکاران (مطالبات ما)'
            : mode === 'creditors'
            ? 'لیست بستانکاران (بدهی ما)'
            : 'گزارش کامل بدهکاران و بستانکاران';

        const topLines = filtered
          .slice(0, 30)
          .map((r, i) => {
            const label = r.signedBalance > 0 ? 'بدهکار' : 'بستانکار';
            const icon = r.signedBalance > 0 ? '🟢' : '🔴';
            const codePart = r.contact.code ? ` (${r.contact.code})` : '';
            return `${i + 1}. ${icon} ${r.contact.name}${codePart}: ${fmtNum(Math.abs(r.signedBalance))} ${currency} (${label})`;
          })
          .join('\n');

        const cached = this.getCachedBotPdf(`debtors_creditors_${mode}`);
        let pdfBase64 = cached?.pdfBase64;
        let pdfFileName = cached?.fileName || `debtors_creditors_${mode}.pdf`;
        let usedFallbackPdf = false;
        if (!pdfBase64) {
          usedFallbackPdf = true;
          const asciiLines = [
            `Mode: ${mode} | Date: ${new Date().toISOString().slice(0, 10)}`,
            `Total Debtors: ${totalDebtors.toLocaleString('en-US')}`,
            `Total Creditors: ${totalCreditors.toLocaleString('en-US')}`,
            '---------------------------------------------------------------',
            ...filtered.slice(0, 60).map((r, idx) => {
              const typeTag = r.signedBalance > 0 ? 'DEBTOR' : 'CREDITOR';
              return `${idx + 1}. Code:${r.contact.code || '-'} | Bal:${Math.abs(r.signedBalance).toLocaleString('en-US')} | ${typeTag} | Phone:${r.contact.mobile || r.contact.phone || '-'}`;
            }),
          ];
          pdfBase64 = this.buildBotFallbackPdfBuffer(`Hesabdari Meh - ${mode.toUpperCase()} Report`, asciiLines);
        }

        const caption =
          `📊 ${modeTitle}\n` +
          `🏢 ${companyName}\n` +
          `🟢 جمع کل بدهکاران: ${fmtNum(totalDebtors)} ${currency}\n` +
          `🔴 جمع کل بستانکاران: ${fmtNum(totalCreditors)} ${currency}\n` +
          `📌 تراز خالص اشخاص: ${fmtNum(Math.abs(totalDebtors - totalCreditors))} ${currency} (${totalDebtors >= totalCreditors ? 'مطالبه خالص' : 'بدهی خالص'})\n` +
          `────────────────────\n` +
          `${topLines || 'رکوردی با مانده غیرصفر یافت نشد.'}` +
          `${filtered.length > 30 ? `\n... و ${filtered.length - 30} مورد دیگر در پیوست` : ''}` +
          `${usedFallbackPdf ? '\nℹ️ نکته: برای دریافت نسخه PDF تمام‌فارسی با قالب برند، یک بار از بخش گزارش بدهکاران/بستانکاران دکمه ارسال را بزنید.' : ''}`;

        await reply(caption, {
          documentBase64: pdfBase64 || undefined,
          fileName: pdfFileName,
          mimeType: 'application/pdf',
        });
        return;
      }

      // 3) Financial Summary (Admin / Report Users only)
      if (lower === '/summary' || text.includes('خلاصه مالی')) {
        if (!actor.caps.summary) {
          await sendDenied();
          return;
        }
        const sum = await this.getFinancialSummaryForBot();
        await reply(
          `📈 خلاصه لحظه‌ای مالی — ${sum.companyName}\n` +
            `────────────────────\n` +
            `💵 موجودی صندوق‌ها: ${fmtNum(sum.cashBalance)} ${sum.currency}\n` +
            `🏦 موجودی بانک‌ها: ${fmtNum(sum.bankBalance)} ${sum.currency}\n` +
            `💳 چک‌های در جریان: ${fmtNum(sum.pendingCheques)} فقره\n` +
            `👥 اشخاص: ${fmtNum(sum.totalContacts)} | 🧾 فاکتورها: ${fmtNum(sum.totalInvoices)} | 📦 کالاها: ${fmtNum(sum.totalProducts)}`
        );
        return;
      }

      // 4) Warehouse Dispatches Status (Admin / Warehouse Users — NO PRICES if warehouse-only!)
      if (lower === '/dispatches' || text.includes('حواله‌ها و خروج')) {
        if (!actor.caps.warehouses) {
          await sendDenied();
          return;
        }
        const recent = (db.dispatchOrders || []).slice(0, 8);
        const statusMap = {
          pending_warehouse: 'در انتظار خروج',
          scanning: 'در حال اسکن بارکد',
          warehouse_finalized: 'نهایی‌شده در انبار',
          invoiced: 'فاکتور صادر شده',
          cancelled: 'لغو شده',
        };
        const lines = recent.map((d) => {
          const wt = (d.scannedRolls || []).reduce((s, r) => s + Number(r.weightKg || 0), 0);
          return `• حواله #${d.dispatchNumber} | ${d.contactName} | ${statusMap[d.status] || d.status} | ${(d.scannedRolls || []).length} طاقه (${wt.toFixed(2)} kg)`;
        });
        await reply(
          `📦 آخرین حواله‌ها و خروج‌های انبار (بدون فی)\n────────────────────\n` +
            (lines.length > 0 ? lines.join('\n') : 'حواله‌ای ثبت نشده است.')
        );
        return;
      }

      // 5) Pending Cheques Alerts (Admin / Cheque or Payment Approval Users)
      if (lower === '/cheques' || text.includes('هشدار چک')) {
        if (!actor.caps.cheques) {
          await sendDenied();
          return;
        }
        const pending = (db.cheques || []).filter((c) => c.status === 'pending').slice(0, 12);
        const lines = pending.map((c) => {
          const typeLabel = c.type === 'receive' ? 'دریافتی' : 'پرداختی';
          return `• ${typeLabel} #${c.chequeNumber} | ${c.contactName} | ${fmtNum(c.amount)} ${currency} | سررسید: ${c.dueDate}`;
        });
        await reply(
          `💳 چک‌های در جریان (${pending.length} فقره)\n────────────────────\n` +
            (lines.length > 0 ? lines.join('\n') : 'چک در جریانی ثبت نشده است.')
        );
        return;
      }

      // 6) Backup Status (Admin / Backup Managers)
      if (lower === '/backup' || text.includes('وضعیت بکاپ')) {
        if (!actor.caps.backup) {
          await sendDenied();
          return;
        }
        const lastTs = Number(botCfg.lastSentTimestamp || 0);
        const lastStr = lastTs > 0 ? new Date(lastTs).toLocaleString('fa-IR') : 'هنوز ارسال نشده';
        await reply(
          `💾 وضعیت پشتیبان‌گیری خودکار\n────────────────────\n` +
            `وضعیت زمان‌بند: ${botCfg.enabled ? 'فعال' : 'غیرفعال'}\n` +
            `بازه ارسال: هر ${botCfg.intervalHours || 6} ساعت\n` +
            `آخرین ارسال موفق: ${lastStr}`
        );
        return;
      }

      // Helper to deliver an invoice PDF + Persian summary
      const sendInvoiceReply = async (inv, contact) => {
        const balances = this.computeContactBalancesFromSnapshot(db);
        const bRow = balances.find((b) => b.contact.id === contact.id);
        const bal = bRow?.signedBalance || 0;
        const balLabel = bal > 0 ? 'بدهکار' : bal < 0 ? 'بستانکار' : 'تسویه';
        const itemsText = (inv.items || [])
          .map((it) => {
            const rollCount = it.fabricDetails?.rollCount ? ` (${it.fabricDetails.rollCount} طاقه)` : '';
            return `• ${it.productTitle}${rollCount}: ${Number(it.quantity).toFixed(2)} ${it.unit} × ${fmtNum(it.unitPrice)} = ${fmtNum(it.totalPrice)} ${currency}`;
          })
          .join('\n');

        const cached = this.getCachedBotPdf(`invoice_${inv.invoiceNumber}`);
        let pdfBase64 = cached?.pdfBase64;
        const pdfFileName = cached?.fileName || `invoice_${inv.invoiceNumber}.pdf`;
        let usedFallbackPdf = false;
        if (!pdfBase64) {
          usedFallbackPdf = true;
          const asciiLines = [
            `Invoice #: ${inv.invoiceNumber} | Date: ${toLatinDigits(inv.date)}`,
            `Customer Code: ${contact.code || '-'} | Phone: ${contact.mobile || contact.phone || '-'}`,
            '---------------------------------------------------------------',
            ...(inv.items || []).map(
              (it, idx) =>
                `${idx + 1}. Qty:${Number(it.quantity).toFixed(2)} x ${Number(it.unitPrice).toLocaleString('en-US')} = ${Number(it.totalPrice).toLocaleString('en-US')}`
            ),
            '---------------------------------------------------------------',
            `Grand Total: ${Number(inv.grandTotal || 0).toLocaleString('en-US')}`,
            `Account Balance: ${Math.abs(bal).toLocaleString('en-US')} (${bal > 0 ? 'DEBTOR' : bal < 0 ? 'CREDITOR' : 'SETTLED'})`,
          ];
          pdfBase64 = this.buildBotFallbackPdfBuffer(`Invoice #${inv.invoiceNumber} - Hesabdari Meh`, asciiLines);
        }

        const caption =
          `🧾 فاکتور فروش #${inv.invoiceNumber}\n` +
          `🏢 ${companyName}\n` +
          `👤 مشتری: ${contact.name}${contact.code ? ` (کد تفصیلی: ${contact.code})` : ''}\n` +
          `📅 تاریخ: ${inv.date}${inv.dispatchNumber ? ` | بیجک انبار #${inv.dispatchNumber}` : ''}\n` +
          `────────────────────\n` +
          `${itemsText}\n` +
          `────────────────────\n` +
          `💰 جمع کل فاکتور: ${fmtNum(inv.grandTotal)} ${currency}\n` +
          `📌 مانده فعلی حساب: ${fmtNum(Math.abs(bal))} ${currency} (${balLabel})` +
          `${usedFallbackPdf ? '\nℹ️ برای نسخه PDF تمام‌فارسی، واحد حسابداری فاکتور را از سامانه بازارسال کند.' : ''}`;

        await reply(caption, {
          documentBase64: pdfBase64 || undefined,
          fileName: pdfFileName,
          mimeType: 'application/pdf',
        });
      };

      // 7) Customer Self-Service Commands (linked customer only)
      if (actor.tier === 'customer' && (text.includes('مانده حساب من') || lower === '/balance')) {
        const balances = this.computeContactBalancesFromSnapshot(db);
        const parts = [];
        for (const c of actor.contacts) {
          const row = balances.find((b) => b.contact.id === c.id);
          const bal = row?.signedBalance || 0;
          const label = bal > 0 ? 'بدهکار (مانده قابل پرداخت)' : bal < 0 ? 'بستانکار (طلب شما)' : 'تسویه کامل';
          parts.push(
            `👤 ${c.name}${c.code ? ` (کد تفصیلی: ${c.code})` : ''}\n` +
              `• جمع خرید/بدهکار: ${fmtNum(row?.totalDebit || 0)} ${currency}\n` +
              `• جمع پرداختی/بستانکار: ${fmtNum(row?.totalCredit || 0)} ${currency}\n` +
              `• وضعیت فعلی: ${fmtNum(Math.abs(bal))} ${currency} — ${label}\n` +
              `• تعداد کل فاکتورها: ${fmtNum(row?.invoiceCount || 0)}`
          );
        }
        await reply(`💰 صورت‌حساب شما در «${companyName}»\n────────────────────\n${parts.join('\n\n')}`);
        return;
      }

      if (actor.tier === 'customer' && (text.includes('فاکتورهای من') || lower === '/myinvoices')) {
        const myIds = new Set(actor.contacts.map((c) => c.id));
        const myInvoices = (db.invoices || [])
          .filter((i) => myIds.has(i.contactId) && i.type === 'sales')
          .sort((a, b) => Number(b.invoiceNumber || 0) - Number(a.invoiceNumber || 0))
          .slice(0, 10);
        if (myInvoices.length === 0) {
          await reply('🧾 هنوز فاکتور فروشی برای حساب شما ثبت نشده است.');
          return;
        }
        const lines = myInvoices.map(
          (inv) => `• فاکتور #${inv.invoiceNumber} | ${inv.date} | ${fmtNum(inv.grandTotal)} ${currency}`
        );
        await reply(
          `🧾 آخرین فاکتورهای شما:\n────────────────────\n${lines.join('\n')}\n\n` +
            `برای دریافت فایل PDF هر فاکتور، دستور زیر را بفرستید:\n/factor ${myInvoices[0].invoiceNumber}`
        );
        return;
      }

      if (actor.tier === 'customer' && text.includes('آخرین فاکتور')) {
        const myIds = new Set(actor.contacts.map((c) => c.id));
        const latestInv = (db.invoices || [])
          .filter((i) => myIds.has(i.contactId) && i.type === 'sales')
          .sort((a, b) => Number(b.invoiceNumber || 0) - Number(a.invoiceNumber || 0))[0];
        if (!latestInv) {
          await reply('🧾 هنوز فاکتور فروشی برای حساب شما ثبت نشده است.');
          return;
        }
        const ownerContact = actor.contacts.find((c) => c.id === latestInv.contactId) || actor.contacts[0];
        await sendInvoiceReply(latestInv, ownerContact);
        return;
      }

      // Prompt buttons for invoice lookup
      if (text.includes('دریافت فاکتور با کد تفصیلی') || text === '🧾 جستجوی فاکتور') {
        if (actor.tier === 'admin' || actor.caps.invoices) {
          await reply('🧾 برای جستجوی فاکتور مشتری، کد تفصیلی را ارسال کنید:\nمثال: /factor 1001');
        } else if (actor.caps.customerLookup) {
          await reply('🧾 لطفاً کد تفصیلی خود و ۴ رقم آخر شماره موبایل ثبت‌شده را ارسال کنید:\nمثال: /factor 1001 4567');
        } else {
          await sendDenied();
        }
        return;
      }

      // 8) /factor <code_or_invoice_no> [mobile_last4]
      const factorMatch = normalized.match(/^(?:\/factor|\/invoice|فاکتور)\s+([^\s]+)(?:\s+([^\s]+))?/i);
      if (factorMatch) {
        const arg1 = factorMatch[1].trim();
        const arg2 = (factorMatch[2] || '').replace(/\D/g, '');

        // Linked customer asking for their OWN invoice by invoice number or own code
        if (actor.tier === 'customer') {
          const myIds = new Set(actor.contacts.map((c) => c.id));
          const byNum = (db.invoices || []).find(
            (i) => myIds.has(i.contactId) && i.type === 'sales' && String(i.invoiceNumber) === arg1
          );
          if (byNum) {
            const ownerContact = actor.contacts.find((c) => c.id === byNum.contactId) || actor.contacts[0];
            await sendInvoiceReply(byNum, ownerContact);
            return;
          }
          const byCode = actor.contacts.find(
            (c) => String(c.code || '').trim().toLowerCase() === arg1.toLowerCase()
          );
          if (byCode) {
            const latest = (db.invoices || [])
              .filter((i) => i.contactId === byCode.id && i.type === 'sales')
              .sort((a, b) => Number(b.invoiceNumber || 0) - Number(a.invoiceNumber || 0))[0];
            if (!latest) {
              await reply('🧾 فاکتور فروشی برای این کد تفصیلی یافت نشد.');
              return;
            }
            await sendInvoiceReply(latest, byCode);
            return;
          }
          await reply('⛔ تنها فاکتورهای متعلق به حساب خودتان قابل دریافت است.');
          return;
        }

        // Admin / authorized app user with invoice permission
        if (actor.tier === 'admin' || actor.caps.invoices) {
          const contact = (db.contacts || []).find(
            (c) => String(c.code || '').trim().toLowerCase() === arg1.toLowerCase()
          );
          if (contact) {
            const latest = (db.invoices || [])
              .filter((i) => i.contactId === contact.id && i.type === 'sales')
              .sort((a, b) => Number(b.invoiceNumber || 0) - Number(a.invoiceNumber || 0))[0];
            if (!latest) {
              await reply(`🧾 مشتری «${contact.name}» فاکتور فروشی ندارد.`);
              return;
            }
            await sendInvoiceReply(latest, contact);
            return;
          }
          const byNum = (db.invoices || []).find(
            (i) => i.type === 'sales' && String(i.invoiceNumber) === arg1
          );
          if (byNum) {
            const owner = (db.contacts || []).find((c) => c.id === byNum.contactId) || {
              id: byNum.contactId,
              name: byNum.contactName,
              code: '',
            };
            await sendInvoiceReply(byNum, owner);
            return;
          }
          await reply('❌ فاکتور یا مشتری با این کد تفصیلی یافت نشد.');
          return;
        }

        // Guest customer lookup with strict security verification
        if (botCfg.allowCustomerInvoiceLookup === false) {
          await sendDenied();
          return;
        }
        const rateKey = `${platform}:${chatId}`;
        if (!checkVerifyRateLimit(rateKey)) {
          await reply('⏳ تعداد تلاش‌های ناموفق بیش از حد مجاز است. لطفاً ۱۵ دقیقه دیگر دوباره امتحان کنید.');
          return;
        }

        const contact = (db.contacts || []).find(
          (c) => String(c.code || '').trim().toLowerCase() === arg1.toLowerCase()
        );
        if (!contact) {
          recordVerifyFailure(rateKey);
          await reply('❌ کد تفصیلی یا شماره موبایل صحیح نیست.');
          return;
        }

        const needMobile = botCfg.requireCustomerMobileVerification !== false;
        if (needMobile) {
          const digitsMobile = toLatinDigits(contact.mobile || '').replace(/\D/g, '');
          const digitsPhone = toLatinDigits(contact.phone || '').replace(/\D/g, '');
          const matched =
            arg2.length >= 4 &&
            ((digitsMobile.length >= 4 && digitsMobile.endsWith(arg2)) ||
              (digitsPhone.length >= 4 && digitsPhone.endsWith(arg2)));
          if (!matched) {
            recordVerifyFailure(rateKey);
            await reply(
              '🔒 برای حفظ محرمانگی اطلاعات، وارد کردن ۴ رقم آخر شماره موبایل ثبت‌شده الزامی است.\nمثال: /factor 1001 4567'
            );
            return;
          }
        }

        const latest = (db.invoices || [])
          .filter((i) => i.contactId === contact.id && i.type === 'sales')
          .sort((a, b) => Number(b.invoiceNumber || 0) - Number(a.invoiceNumber || 0))[0];
        if (!latest) {
          await reply('🧾 هنوز فاکتور فروشی برای کد تفصیلی شما ثبت نشده است.');
          return;
        }
        await sendInvoiceReply(latest, contact);
        return;
      }

      // Unknown command fallback: show tailored menu safely
      await sendRoleMenu();
    };

    const pollPlatform = async (platform, botToken, db) => {
      const cleanToken = String(botToken || '').trim();
      if (!cleanToken || !/^[0-9A-Za-z:_-]{10,128}$/.test(cleanToken)) return;
      const baseUrl =
        platform === 'bale'
          ? `https://tapi.bale.ai/bot${cleanToken}`
          : `https://api.telegram.org/bot${cleanToken}`;
      const offset = Number(this._botOffsets[platform] || 0);
      try {
        const res = await fetch(`${baseUrl}/getUpdates?offset=${offset}&timeout=0&limit=10`, {
          method: 'GET',
          redirect: 'manual',
          signal: AbortSignal.timeout(8000),
        });
        if (!res.ok) return;
        const data = await res.json();
        if (!data || !data.ok || !Array.isArray(data.result)) return;

        for (const upd of data.result) {
          const nextOffset = Number(upd.update_id || 0) + 1;
          if (nextOffset > this._botOffsets[platform]) {
            this._botOffsets[platform] = nextOffset;
          }
          const msg = upd.message || upd.edited_message;
          if (!msg || !msg.text || !msg.chat || msg.chat.id === undefined) continue;
          const chatId = String(msg.chat.id);
          await handleCommand(platform, cleanToken, chatId, msg.text, db);
        }
      } catch {
        // Silent retry on transient offline/LAN state
      }
    };

    const tick = async () => {
      if (this._interactivePollingBusy) return;
      this._interactivePollingBusy = true;
      try {
        const db = await this.getDatabaseSnapshot();
        const botCfg = db.settings?.botBackup;
        if (!botCfg || !botCfg.interactiveBotEnabled) return;

        if (botCfg.telegramEnabled && botCfg.telegramBotToken?.trim()) {
          await pollPlatform('telegram', botCfg.telegramBotToken, db);
        }
        if (botCfg.baleEnabled && botCfg.baleBotToken?.trim()) {
          await pollPlatform('bale', botCfg.baleBotToken, db);
        }
      } catch {
        // Never crash background loop
      } finally {
        this._interactivePollingBusy = false;
      }
    };

    const initial = setTimeout(tick, 4000);
    if (initial.unref) initial.unref();
    this._interactiveBotTimer = setInterval(tick, 5000);
    if (this._interactiveBotTimer.unref) this._interactiveBotTimer.unref();
  }

  /**
   * Server-side background bot backup scheduler backed directly by PostgreSQL
   * Ensures scheduled backups execute and log to PostgreSQL even if all browsers close.
   */
  startBotBackupScheduler(onUpdatedCallback) {
    if (this.schedulerTimer) return;

    const runCheck = async () => {
      try {
        const db = await this.getDatabaseSnapshot();
        const botCfg = db.settings?.botBackup;
        if (!botCfg || !botCfg.enabled) return;

        const intervalMs = Math.max(1, Number(botCfg.intervalHours) || 6) * 60 * 60 * 1000;
        const lastSent = Number(botCfg.lastSentTimestamp || 0);
        const now = Date.now();
        if (now - lastSent < intervalMs) return;

        const exportPayload = buildPostgresSqlDumpFromSnapshot(db);

        let anyDispatched = false;
        const companyName = db.settings?.companyName || 'حسابداری مِه';

        if (botCfg.telegramEnabled && botCfg.telegramBotToken?.trim()) {
          const ids = String(botCfg.telegramAdminChatIds || '')
            .split(/[\n,;]+/)
            .map((s) => s.trim())
            .filter(Boolean);
          for (const chatId of ids) {
            await this.dispatchBotBackup({
              platform: 'telegram',
              botToken: botCfg.telegramBotToken,
              chatId,
              backupJSONString: exportPayload,
              companyName,
              triggerSource: 'server_scheduler',
            });
            anyDispatched = true;
          }
        }

        if (botCfg.baleEnabled && botCfg.baleBotToken?.trim()) {
          const ids = String(botCfg.baleAdminChatIds || '')
            .split(/[\n,;]+/)
            .map((s) => s.trim())
            .filter(Boolean);
          for (const chatId of ids) {
            await this.dispatchBotBackup({
              platform: 'bale',
              botToken: botCfg.baleBotToken,
              chatId,
              backupJSONString: exportPayload,
              companyName,
              triggerSource: 'server_scheduler',
            });
            anyDispatched = true;
          }
        }

        if (anyDispatched) {
          const updated = await this.applyDatabaseUpdate(
            {
              baseVersion: db.version,
              dirtySettings: true,
              dirtyFinancialYears: false,
              settings: {
                ...db.settings,
                botBackup: {
                  ...botCfg,
                  lastSentTimestamp: Date.now(),
                },
              },
            },
            { senderClientId: 'server_bot_scheduler' }
          );
          if (typeof onUpdatedCallback === 'function') {
            onUpdatedCallback(updated);
          }
        }
      } catch (err) {
        console.warn('[PostgreSQL Bot Scheduler] Check skipped:', err.message);
      }
    };

    // Check every 5 minutes in production; first check after 30s
    const initial = setTimeout(runCheck, 30000);
    if (initial.unref) initial.unref();
    this.schedulerTimer = setInterval(runCheck, 5 * 60 * 1000);
    if (this.schedulerTimer.unref) this.schedulerTimer.unref();
  }

  /**
   * Live financial summary query directly from PostgreSQL for Telegram & Bale Bot Webhook
   */
  async getFinancialSummaryForBot() {
    const db = await this.getDatabaseSnapshot();
    const currency = db.settings?.currency || 'تومان';
    let cashBalance = 0;
    let bankBalance = 0;

    for (const bank of db.bankAccounts || []) {
      let bal = Number(bank.initialBalance || 0);
      for (const inv of db.invoices || []) {
        const isIn = inv.type === 'sales' || inv.type === 'purchase_return';
        if (bank.type === 'cash') {
          for (const c of inv.settlement?.cashPayments || []) {
            if (c.cashId === bank.id || c.cashTitle === bank.title) {
              bal += isIn ? Number(c.amount || 0) : -Number(c.amount || 0);
            }
          }
        } else {
          for (const b of inv.settlement?.bankPayments || []) {
            if (b.bankId === bank.id || b.bankTitle === bank.title) {
              bal += isIn ? Number(b.amount || 0) : -Number(b.amount || 0);
            }
          }
        }
      }
      for (const exp of db.expenses || []) {
        if (exp.sourceAccountId === bank.id || (!exp.sourceAccountId && exp.sourceAccountTitle === bank.title)) {
          bal -= Number(exp.amount || 0);
        }
      }
      for (const ftx of db.financialTransactions || []) {
        if ((ftx.type === 'receipt' || ftx.type === 'transfer') && ftx.destinationAccountId === bank.id) {
          bal += Number(ftx.amount || 0);
        }
        if ((ftx.type === 'payment' || ftx.type === 'transfer') && ftx.sourceAccountId === bank.id) {
          bal -= Number(ftx.amount || 0);
        }
      }
      if (bank.type === 'cash') cashBalance += bal;
      else bankBalance += bal;
    }

    const pendingCheques = (db.cheques || []).filter((c) => c.status === 'pending').length;
    const totalContacts = (db.contacts || []).length;
    const totalInvoices = (db.invoices || []).length;
    const totalProducts = (db.products || []).length;

    return {
      companyName: db.settings?.companyName || 'حسابداری مِه',
      currency,
      version: db.version,
      cashBalance,
      bankBalance,
      pendingCheques,
      totalContacts,
      totalInvoices,
      totalProducts,
    };
  }

  // ==================== PostgreSQL SQL-Only Backup & Safe Restore ====================

  async generateSqlBackup() {
    await this.init();
    const snapshot = await this.getDatabaseSnapshot();
    return buildPostgresSqlDumpFromSnapshot(snapshot);
  }

  async restoreFromSqlDump(sqlText, senderClientId = 'sql_restore') {
    await this.init();
    const parsedState = parsePostgresSqlDumpSafe(sqlText);
    return await this.applyDatabaseUpdate(parsedState, {
      senderClientId,
      clientTimestamp: new Date().toISOString(),
    });
  }

  // ==================== Encrypted Multi-User Auth, RBAC & Audit Log ====================

  formatPublicUser(row) {
    if (!row) return null;
    const perms =
      typeof row.permissions === 'string'
        ? JSON.parse(row.permissions)
        : row.permissions || getDefaultPermissionsForRole(row.role);
    return {
      id: row.id,
      username: row.username,
      fullName: row.full_name,
      role: row.role,
      isActive: Boolean(row.is_active),
      permissions: sanitizePermissions(row.role, perms),
      telegramChatId: row.telegram_chat_id || undefined,
      baleChatId: row.bale_chat_id || undefined,
      createdAt: row.created_at,
      lastLoginAt: row.last_login_at || undefined,
    };
  }

  async getAuthStatus() {
    await this.init();
    const res = await this.query('SELECT COUNT(*)::int AS cnt FROM app_users');
    const userCount = Number(res.rows[0]?.cnt || 0);
    return { hasUsers: userCount > 0, userCount };
  }

  async bootstrapAdmin({ username, fullName, password }) {
    await this.init();
    const cleanUsername = String(username || '').trim().toLowerCase();
    const cleanFullName = String(fullName || '').trim() || 'مدیر کل سیستم';
    const cleanPassword = String(password || '');

    if (!/^[a-z0-9_.-]{3,32}$/.test(cleanUsername)) {
      throw new Error('نام کاربری باید ۳ تا ۳۲ کاراکتر انگلیسی، عدد یا _ و . باشد.');
    }
    if (cleanPassword.length < 8) {
      throw new Error('رمز عبور مدیر کل باید حداقل ۸ کاراکتر باشد.');
    }

    const status = await this.getAuthStatus();
    if (status.hasUsers) {
      const err = new Error('مدیر کل قبلاً تعریف شده است.');
      err.statusCode = 409;
      throw err;
    }

    const id = `usr-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
    const passwordHash = hashPasswordScrypt(cleanPassword);
    const permissions = getDefaultPermissionsForRole('admin');
    const createdAt = new Date().toISOString();

    await this.query(
      `INSERT INTO app_users (id, username, full_name, role, password_hash, is_active, permissions, created_at, last_login_at)
       VALUES ($1, $2, $3, 'admin', $4, TRUE, $5::jsonb, $6, $6)`,
      [id, cleanUsername, cleanFullName, passwordHash, JSON.stringify(permissions), createdAt]
    );

    const token = await this.createSessionForUser(id, 7);
    const user = {
      id,
      username: cleanUsername,
      fullName: cleanFullName,
      role: 'admin',
      isActive: true,
      permissions,
      createdAt,
      lastLoginAt: createdAt,
    };
    return { token, user };
  }

  async createSessionForUser(userId, ttlDays = 7) {
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = sha256HexNode(rawToken);
    const now = Date.now();
    const safeDays = Number.isFinite(Number(ttlDays)) && Number(ttlDays) > 0 ? Math.min(90, Number(ttlDays)) : 7;
    const expiresAt = now + safeDays * 24 * 60 * 60 * 1000;
    await this.query(
      `INSERT INTO user_sessions (token_hash, user_id, expires_at, created_at)
       VALUES ($1, $2, $3, $4)`,
      [tokenHash, String(userId), expiresAt, now]
    );
    return rawToken;
  }

  async authenticateUser({ username, password, persistSession = false }) {
    await this.init();
    const cleanUsername = String(username || '').trim().toLowerCase();
    const cleanPassword = String(password || '');
    if (!cleanUsername || !cleanPassword) {
      return null;
    }

    const res = await this.query(
      `SELECT id, username, full_name, role, password_hash, is_active, permissions, telegram_chat_id, bale_chat_id, created_at, last_login_at
       FROM app_users WHERE LOWER(username) = $1 LIMIT 1`,
      [cleanUsername]
    );
    const row = res.rows[0];
    if (!row || !row.is_active) {
      return null;
    }

    const ok = verifyPasswordScrypt(cleanPassword, row.password_hash);
    if (!ok) {
      return null;
    }

    const nowIso = new Date().toISOString();
    await this.query('UPDATE app_users SET last_login_at = $1 WHERE id = $2', [nowIso, row.id]);
    const token = await this.createSessionForUser(row.id, persistSession ? 30 : 7);
    const user = this.formatPublicUser({ ...row, last_login_at: nowIso });
    return { token, user };
  }

  async verifySessionToken(rawToken) {
    await this.init();
    const token = String(rawToken || '').trim();
    if (!token) return null;
    const tokenHash = sha256HexNode(token);
    const now = Date.now();
    const res = await this.query(
      `SELECT u.id, u.username, u.full_name, u.role, u.is_active, u.permissions, u.telegram_chat_id, u.bale_chat_id, u.created_at, u.last_login_at, s.expires_at
       FROM user_sessions s
       JOIN app_users u ON u.id = s.user_id
       WHERE s.token_hash = $1 LIMIT 1`,
      [tokenHash]
    );
    const row = res.rows[0];
    if (!row) return null;
    if (Number(row.expires_at) < now || !row.is_active) {
      await this.query('DELETE FROM user_sessions WHERE token_hash = $1', [tokenHash]);
      return null;
    }
    return this.formatPublicUser(row);
  }

  async revokeSessionToken(rawToken) {
    await this.init();
    const token = String(rawToken || '').trim();
    if (!token) return;
    const tokenHash = sha256HexNode(token);
    await this.query('DELETE FROM user_sessions WHERE token_hash = $1', [tokenHash]);
  }

  async listUsers() {
    await this.init();
    const res = await this.query(
      `SELECT id, username, full_name, role, is_active, permissions, telegram_chat_id, bale_chat_id, created_at, last_login_at
       FROM app_users ORDER BY created_at ASC`
    );
    return res.rows.map((r) => this.formatPublicUser(r));
  }

  async createUser({ username, fullName, password, role = 'accountant', permissions, isActive = true, telegramChatId, baleChatId }) {
    await this.init();
    const cleanUsername = String(username || '').trim().toLowerCase();
    const cleanFullName = String(fullName || '').trim();
    const cleanPassword = String(password || '');
    const cleanTgId = telegramChatId ? String(telegramChatId).trim().slice(0, 128) : null;
    const cleanBaleId = baleChatId ? String(baleChatId).trim().slice(0, 128) : null;

    if (!/^[a-z0-9_.-]{3,32}$/.test(cleanUsername)) {
      throw new Error('نام کاربری باید ۳ تا ۳۲ کاراکتر انگلیسی، عدد یا _ و . باشد.');
    }
    if (!cleanFullName) {
      throw new Error('نام و نام خانوادگی کاربر الزامی است.');
    }
    if (cleanPassword.length < 8) {
      throw new Error('رمز عبور باید حداقل ۸ کاراکتر باشد.');
    }

    const dup = await this.query('SELECT id FROM app_users WHERE LOWER(username) = $1 LIMIT 1', [cleanUsername]);
    if (dup.rows.length > 0) {
      throw new Error('این نام کاربری قبلاً ثبت شده است.');
    }

    const normalizedRole = ['admin', 'accountant', 'warehouse', 'sales', 'viewer'].includes(role) ? role : 'viewer';
    const cleanPerms = sanitizePermissions(normalizedRole, permissions);
    const id = `usr-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
    const passwordHash = hashPasswordScrypt(cleanPassword);
    const createdAt = new Date().toISOString();

    await this.query(
      `INSERT INTO app_users (id, username, full_name, role, password_hash, is_active, permissions, telegram_chat_id, bale_chat_id, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10)`,
      [id, cleanUsername, cleanFullName, normalizedRole, passwordHash, Boolean(isActive), JSON.stringify(cleanPerms), cleanTgId, cleanBaleId, createdAt]
    );

    return {
      id,
      username: cleanUsername,
      fullName: cleanFullName,
      role: normalizedRole,
      isActive: Boolean(isActive),
      permissions: cleanPerms,
      telegramChatId: cleanTgId || undefined,
      baleChatId: cleanBaleId || undefined,
      createdAt,
    };
  }

  async updateUser(id, { fullName, password, role, permissions, isActive, telegramChatId, baleChatId }) {
    await this.init();
    const existingRes = await this.query(
      `SELECT id, username, full_name, role, is_active, permissions, telegram_chat_id, bale_chat_id, created_at, last_login_at
       FROM app_users WHERE id = $1 LIMIT 1`,
      [String(id)]
    );
    const existing = existingRes.rows[0];
    if (!existing) {
      throw new Error('کاربر مورد نظر یافت نشد.');
    }

    const nextRole = role && ['admin', 'accountant', 'warehouse', 'sales', 'viewer'].includes(role)
      ? role
      : existing.role;
    const nextActive = typeof isActive === 'boolean' ? isActive : Boolean(existing.is_active);

    // Ensure at least one active admin remains
    if (existing.role === 'admin' && (nextRole !== 'admin' || !nextActive)) {
      const adminsRes = await this.query(
        `SELECT COUNT(*)::int AS cnt FROM app_users WHERE role = 'admin' AND is_active = TRUE AND id <> $1`,
        [String(id)]
      );
      if (Number(adminsRes.rows[0]?.cnt || 0) === 0) {
        throw new Error('حداقل یک مدیر کل فعال باید در سامانه وجود داشته باشد.');
      }
    }

    const nextFullName = String(fullName || existing.full_name).trim();
    const nextPerms = sanitizePermissions(nextRole, permissions || existing.permissions);
    const nextTgId =
      telegramChatId !== undefined
        ? (String(telegramChatId || '').trim().slice(0, 128) || null)
        : existing.telegram_chat_id;
    const nextBaleId =
      baleChatId !== undefined
        ? (String(baleChatId || '').trim().slice(0, 128) || null)
        : existing.bale_chat_id;

    if (password && String(password).trim().length > 0) {
      const passwordHash = hashPasswordScrypt(String(password));
      await this.query(
        `UPDATE app_users
         SET full_name = $1, role = $2, password_hash = $3, is_active = $4, permissions = $5::jsonb, telegram_chat_id = $6, bale_chat_id = $7
         WHERE id = $8`,
        [nextFullName, nextRole, passwordHash, nextActive, JSON.stringify(nextPerms), nextTgId, nextBaleId, String(id)]
      );
    } else {
      await this.query(
        `UPDATE app_users
         SET full_name = $1, role = $2, is_active = $3, permissions = $4::jsonb, telegram_chat_id = $5, bale_chat_id = $6
         WHERE id = $7`,
        [nextFullName, nextRole, nextActive, JSON.stringify(nextPerms), nextTgId, nextBaleId, String(id)]
      );
    }

    if (!nextActive) {
      await this.query('DELETE FROM user_sessions WHERE user_id = $1', [String(id)]);
    }

    const updatedRes = await this.query(
      `SELECT id, username, full_name, role, is_active, permissions, telegram_chat_id, bale_chat_id, created_at, last_login_at
       FROM app_users WHERE id = $1 LIMIT 1`,
      [String(id)]
    );
    return this.formatPublicUser(updatedRes.rows[0]);
  }

  async deleteUser(id, requestingUserId) {
    await this.init();
    if (String(id) === String(requestingUserId)) {
      throw new Error('نمی‌توانید حساب کاربری فعال خودتان را حذف کنید.');
    }
    const existingRes = await this.query('SELECT id, role FROM app_users WHERE id = $1 LIMIT 1', [String(id)]);
    const existing = existingRes.rows[0];
    if (!existing) {
      throw new Error('کاربر مورد نظر یافت نشد.');
    }
    if (existing.role === 'admin') {
      const adminsRes = await this.query(
        `SELECT COUNT(*)::int AS cnt FROM app_users WHERE role = 'admin' AND is_active = TRUE AND id <> $1`,
        [String(id)]
      );
      if (Number(adminsRes.rows[0]?.cnt || 0) === 0) {
        throw new Error('امکان حذف آخرین مدیر کل سامانه وجود ندارد.');
      }
    }
    await this.query('DELETE FROM user_sessions WHERE user_id = $1', [String(id)]);
    await this.query('DELETE FROM app_users WHERE id = $1', [String(id)]);
    return { deleted: true };
  }

  async appendAuditLog({
    userId,
    username,
    fullName,
    role,
    actionType,
    module: mod,
    entityLabel,
    details,
    shamsiDate,
    shamsiTime,
  }) {
    await this.init();
    const id = `aud-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    const timestamp = Date.now();
    const now = new Date();
    const finalDate = String(shamsiDate || now.toLocaleDateString('fa-IR'));
    const finalTime = String(
      shamsiTime || now.toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    );

    await this.query(
      `INSERT INTO user_audit_logs (id, user_id, username, full_name, role, action_type, module, entity_label, details, shamsi_date, shamsi_time, timestamp)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [
        id,
        String(userId || 'system'),
        String(username || 'system'),
        String(fullName || 'مدیر سیستم'),
        String(role || 'admin'),
        String(actionType || 'update'),
        String(mod || 'settings'),
        String(entityLabel || '').slice(0, 200),
        String(details || '').slice(0, 1000),
        finalDate,
        finalTime,
        timestamp,
      ]
    );

    return {
      id,
      userId: String(userId || 'system'),
      username: String(username || 'system'),
      fullName: String(fullName || 'مدیر سیستم'),
      role: String(role || 'admin'),
      actionType: String(actionType || 'update'),
      module: String(mod || 'settings'),
      entityLabel: String(entityLabel || ''),
      details: String(details || ''),
      shamsiDate: finalDate,
      shamsiTime: finalTime,
      timestamp,
    };
  }

  async listAuditLogs({ userId, actionType, module: mod, search, limit = 200 } = {}) {
    await this.init();
    const clauses = [];
    const params = [];

    if (userId && userId !== 'all') {
      params.push(String(userId));
      clauses.push(`user_id = $${params.length}`);
    }
    if (actionType && actionType !== 'all') {
      params.push(String(actionType));
      clauses.push(`action_type = $${params.length}`);
    }
    if (mod && mod !== 'all') {
      params.push(String(mod));
      clauses.push(`module = $${params.length}`);
    }
    if (search && String(search).trim()) {
      params.push(`%${String(search).trim()}%`);
      const idx = params.length;
      clauses.push(`(username ILIKE $${idx} OR full_name ILIKE $${idx} OR entity_label ILIKE $${idx} OR details ILIKE $${idx})`);
    }

    const maxRows = Math.min(500, Math.max(1, Number(limit) || 200));
    params.push(maxRows);
    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';

    const res = await this.query(
      `SELECT id, user_id, username, full_name, role, action_type, module, entity_label, details, shamsi_date, shamsi_time, timestamp
       FROM user_audit_logs
       ${whereSql}
       ORDER BY timestamp DESC
       LIMIT $${params.length}`,
      params
    );

    return res.rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      username: r.username,
      fullName: r.full_name,
      role: r.role,
      actionType: r.action_type,
      module: r.module,
      entityLabel: r.entity_label,
      details: r.details,
      shamsiDate: r.shamsi_date,
      shamsiTime: r.shamsi_time,
      timestamp: Number(r.timestamp || 0),
    }));
  }

  async close() {
    if (this.schedulerTimer) {
      clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
    if (this.pool) {
      await this.pool.end();
      this.pool = null;
    }
    if (this.pglite && !this.pglite.closed) {
      await this.pglite.close();
      this.pglite = null;
    }
    this.initialized = false;
    this.initPromise = null;
  }
}

module.exports = {
  UnifiedPostgresEngine,
  COLLECTIONS,
  generateDeterministicServerId,
  getDefaultSettings,
  getDefaultFinancialYears,
};
