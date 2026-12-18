/**
 * Unified PostgreSQL Database Engine for Persian Accounting System ("حسابداری مَه")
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
  const companyName = String(snapshot.settings?.companyName || 'حسابداری مه').replace(/[\r\n]/g, ' ');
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
    companyName: 'حسابداری مه',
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
        created_at TEXT NOT NULL,
        last_login_at TEXT
      );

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
          if (rawLic && typeof rawLic === 'object' && rawLic.activated) {
            license = {
              serverDeviceId: rawLic.serverDeviceId || this.serverDeviceId,
              activated: true,
              activatedDeviceId: rawLic.activatedDeviceId || rawLic.serverDeviceId || this.serverDeviceId,
              licenseKey: rawLic.licenseKey || 'SERVER-ACTIVATED',
              activatedAt: rawLic.activatedAt || new Date().toISOString(),
            };
            break;
          }
        } catch {
          // ignore
        }
      }
    }

    if (!license.activated) {
      try {
        const hasExistingUpdateBackups =
          fs.existsSync('/var/backups/accounting') &&
          fs.readdirSync('/var/backups/accounting').some((f) => f.endsWith('.tar.gz'));
        if (process.env.SERVER_ACTIVATED === 'true' || hasExistingUpdateBackups) {
          license = {
            serverDeviceId: this.serverDeviceId,
            activated: true,
            activatedDeviceId: this.serverDeviceId,
            licenseKey: 'SERVER-ACTIVATED',
            activatedAt: new Date().toISOString(),
          };
        }
      } catch {
        // ignore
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
          if (!initialLicense.activated && parsed.license && parsed.license.activated) {
            initialLicense = {
              serverDeviceId: parsed.license.serverDeviceId || this.serverDeviceId,
              activated: true,
              activatedDeviceId: parsed.license.activatedDeviceId || parsed.license.serverDeviceId || this.serverDeviceId,
              licenseKey: parsed.license.licenseKey || 'SERVER-ACTIVATED',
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
    const caption = `🛡️ پشتیبان کامل PostgreSQL (.sql) سیستم حسابداری مه\n🏢 فروشگاه/شرکت: ${
      companyName || 'حسابداری مه'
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
    fileName,
    mimeType = 'text/html',
    triggerSource = 'dispatch_workflow',
  }) {
    await this.init();
    const cleanToken = String(botToken || '').trim();
    const cleanChatId = String(chatId || '').trim();
    const textCaption = String(caption || '').trim();
    const docText = documentContent ? String(documentContent) : '';
    const sizeKb = Number((Buffer.byteLength(docText || textCaption, 'utf8') / 1024).toFixed(1));
    const versionInfo = await this.getVersionInfo();

    if (!platform || !cleanToken || !cleanChatId || (!textCaption && !docText)) {
      return { ok: false, description: 'پارامترهای ارسال پیام یا فایل به ربات ناقص است.' };
    }

    if (!['telegram', 'bale'].includes(platform) || !/^[0-9A-Za-z:_-]{10,128}$/.test(cleanToken) || !/^[0-9A-Za-z_@-]{1,64}$/.test(cleanChatId)) {
      return { ok: false, description: 'پلتفرم، توکن ربات یا شناسه چت نامعتبر است.' };
    }

    const baseUrl =
      platform === 'bale'
        ? `https://tapi.bale.ai/bot${cleanToken}`
        : `https://api.telegram.org/bot${cleanToken}`;

    try {
      let data;
      if (docText) {
        const formData = new FormData();
        formData.append('chat_id', cleanChatId);
        if (textCaption) formData.append('caption', textCaption.slice(0, 1024));
        const blob = new Blob([docText], { type: mimeType });
        formData.append('document', blob, fileName || 'document.html');
        const response = await fetch(`${baseUrl}/sendDocument`, {
          method: 'POST',
          body: formData,
          redirect: 'manual',
          signal: AbortSignal.timeout(20000),
        });
        data = await response.json();
      } else {
        const response = await fetch(`${baseUrl}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: cleanChatId,
            text: textCaption,
          }),
          redirect: 'manual',
          signal: AbortSignal.timeout(20000),
        });
        data = await response.json();
      }

      await this.logBotBackupAttempt({
        platform,
        targetChatId: cleanChatId,
        status: data && data.ok ? 'success' : 'failed',
        triggerSource,
        message: data && data.ok ? `ارسال موفق ${fileName || 'پیام/سند'}` : data?.description || 'خطای پیام‌رسان',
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
        const companyName = db.settings?.companyName || 'حسابداری مه';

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
      companyName: db.settings?.companyName || 'حسابداری مه',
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

    const token = await this.createSessionForUser(id);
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

  async createSessionForUser(userId) {
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = sha256HexNode(rawToken);
    const now = Date.now();
    const expiresAt = now + 7 * 24 * 60 * 60 * 1000; // 7 days
    await this.query(
      `INSERT INTO user_sessions (token_hash, user_id, expires_at, created_at)
       VALUES ($1, $2, $3, $4)`,
      [tokenHash, String(userId), expiresAt, now]
    );
    return rawToken;
  }

  async authenticateUser({ username, password }) {
    await this.init();
    const cleanUsername = String(username || '').trim().toLowerCase();
    const cleanPassword = String(password || '');
    if (!cleanUsername || !cleanPassword) {
      return null;
    }

    const res = await this.query(
      `SELECT id, username, full_name, role, password_hash, is_active, permissions, created_at, last_login_at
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
    const token = await this.createSessionForUser(row.id);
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
      `SELECT u.id, u.username, u.full_name, u.role, u.is_active, u.permissions, u.created_at, u.last_login_at, s.expires_at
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
      `SELECT id, username, full_name, role, is_active, permissions, created_at, last_login_at
       FROM app_users ORDER BY created_at ASC`
    );
    return res.rows.map((r) => this.formatPublicUser(r));
  }

  async createUser({ username, fullName, password, role = 'accountant', permissions, isActive = true }) {
    await this.init();
    const cleanUsername = String(username || '').trim().toLowerCase();
    const cleanFullName = String(fullName || '').trim();
    const cleanPassword = String(password || '');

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
      `INSERT INTO app_users (id, username, full_name, role, password_hash, is_active, permissions, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8)`,
      [id, cleanUsername, cleanFullName, normalizedRole, passwordHash, Boolean(isActive), JSON.stringify(cleanPerms), createdAt]
    );

    return {
      id,
      username: cleanUsername,
      fullName: cleanFullName,
      role: normalizedRole,
      isActive: Boolean(isActive),
      permissions: cleanPerms,
      createdAt,
    };
  }

  async updateUser(id, { fullName, password, role, permissions, isActive }) {
    await this.init();
    const existingRes = await this.query(
      `SELECT id, username, full_name, role, is_active, permissions, created_at, last_login_at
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

    if (password && String(password).trim().length > 0) {
      const passwordHash = hashPasswordScrypt(String(password));
      await this.query(
        `UPDATE app_users
         SET full_name = $1, role = $2, password_hash = $3, is_active = $4, permissions = $5::jsonb
         WHERE id = $6`,
        [nextFullName, nextRole, passwordHash, nextActive, JSON.stringify(nextPerms), String(id)]
      );
    } else {
      await this.query(
        `UPDATE app_users
         SET full_name = $1, role = $2, is_active = $3, permissions = $4::jsonb
         WHERE id = $5`,
        [nextFullName, nextRole, nextActive, JSON.stringify(nextPerms), String(id)]
      );
    }

    if (!nextActive) {
      await this.query('DELETE FROM user_sessions WHERE user_id = $1', [String(id)]);
    }

    const updatedRes = await this.query(
      `SELECT id, username, full_name, role, is_active, permissions, created_at, last_login_at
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
