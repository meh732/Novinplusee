/**
 * PostgreSQL SQL Dump Generator & Safe Parser
 * Produces genuine psql-compatible PostgreSQL `.sql` backup files matching
 * `postgres-engine.cjs` schema, and safely parses `.sql` dumps back into
 * validated structured objects without ever executing untrusted raw SQL.
 */

export interface PostgresBackupSnapshotData {
  settings: any;
  chartOfAccounts?: any[];
  accounts?: any[];
  contacts?: any[];
  bankAccounts?: any[];
  productCategories?: any[];
  categories?: any[];
  products?: any[];
  invoices?: any[];
  vouchers?: any[];
  expenses?: any[];
  financialYears?: any[];
  cheques?: any[];
  financialTransactions?: any[];
  warehouses?: any[];
  fabricLabels?: any[];
  consumedBarcodes?: any[];
  dispatchOrders?: any[];
  paymentApprovals?: any[];
  exportDate?: string;
  shamsiDate?: string;
  version?: string | number;
}

export interface ParsedPostgresBackupResult {
  valid: boolean;
  error?: string;
  shamsiDate?: string;
  exportDate?: string;
  data?: {
    settings: any;
    chartOfAccounts: any[];
    contacts: any[];
    bankAccounts: any[];
    productCategories: any[];
    products: any[];
    invoices: any[];
    vouchers: any[];
    expenses: any[];
    financialYears: any[];
    cheques: any[];
    financialTransactions: any[];
    warehouses: any[];
    fabricLabels: any[];
    consumedBarcodes: any[];
    dispatchOrders: any[];
    paymentApprovals: any[];
  };
}

const ALLOWED_TABLES = new Set([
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

function sqlQuote(val: unknown): string {
  const s = String(val ?? '');
  return `'${s.replace(/'/g, "''")}'`;
}

function sqlJsonb(obj: unknown): string {
  return `${sqlQuote(JSON.stringify(obj ?? {}))}::jsonb`;
}

function sqlNum(val: unknown): string {
  const n = Number(val ?? 0);
  return Number.isFinite(n) ? String(n) : '0';
}

export function generatePostgresSqlDump(snapshot: PostgresBackupSnapshotData): string {
  const accounts = snapshot.chartOfAccounts || snapshot.accounts || [];
  const contacts = snapshot.contacts || [];
  const bankAccounts = snapshot.bankAccounts || [];
  const categories = snapshot.productCategories || snapshot.categories || [];
  const products = snapshot.products || [];
  const invoices = snapshot.invoices || [];
  const vouchers = snapshot.vouchers || [];
  const expenses = snapshot.expenses || [];
  const financialYears = snapshot.financialYears || [];
  const cheques = snapshot.cheques || [];
  const financialTransactions = snapshot.financialTransactions || [];
  const warehouses = snapshot.warehouses || [];
  const fabricLabels = snapshot.fabricLabels || [];
  const dispatchOrders = snapshot.dispatchOrders || [];
  const paymentApprovals = snapshot.paymentApprovals || [];
  const consumedBarcodes = snapshot.consumedBarcodes || [];
  const exportDate = snapshot.exportDate || new Date().toISOString();
  const shamsiDate = snapshot.shamsiDate || '';
  const companyName = snapshot.settings?.companyName || 'حسابداری مِه';

  const settingsWithMeta = {
    ...(snapshot.settings || {}),
    __consumedBarcodes: consumedBarcodes,
  };

  const lines: string[] = [
    '-- ============================================================================',
    '-- HESABDARI_MEH_POSTGRESQL_DUMP v2.0',
    `-- Company: ${companyName.replace(/[\r\n]/g, ' ')}`,
    `-- ShamsiDate: ${shamsiDate}`,
    `-- ExportDate: ${exportDate}`,
    `-- FinancialYear: ${snapshot.settings?.financialYear || ''}`,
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
    `INSERT INTO company_state (id, version, settings, financial_years) VALUES (1, ${sqlNum(snapshot.version || 1)}, ${sqlJsonb(settingsWithMeta)}, ${sqlJsonb(financialYears)}) ON CONFLICT (id) DO UPDATE SET version = EXCLUDED.version, last_updated = NOW(), settings = EXCLUDED.settings, financial_years = EXCLUDED.financial_years;`,
    '',
  ];

  accounts.forEach((item, idx) => {
    lines.push(
      `INSERT INTO chart_of_accounts (id, code, title, level, sort_order, payload) VALUES (${sqlQuote(item.id)}, ${sqlQuote(item.code)}, ${sqlQuote(item.title)}, ${sqlQuote(item.level || 'moein')}, ${idx}, ${sqlJsonb(item)}) ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload, sort_order = EXCLUDED.sort_order;`
    );
  });

  contacts.forEach((item, idx) => {
    lines.push(
      `INSERT INTO contacts (id, code, name, type, sort_order, payload) VALUES (${sqlQuote(item.id)}, ${sqlQuote(item.code)}, ${sqlQuote(item.name)}, ${sqlQuote(item.type || 'customer')}, ${idx}, ${sqlJsonb(item)}) ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload, sort_order = EXCLUDED.sort_order;`
    );
  });

  bankAccounts.forEach((item, idx) => {
    lines.push(
      `INSERT INTO bank_accounts (id, code, title, type, initial_balance, sort_order, payload) VALUES (${sqlQuote(item.id)}, ${sqlQuote(item.code)}, ${sqlQuote(item.title)}, ${sqlQuote(item.type || 'bank')}, ${sqlNum(item.initialBalance)}, ${idx}, ${sqlJsonb(item)}) ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload, sort_order = EXCLUDED.sort_order;`
    );
  });

  categories.forEach((item, idx) => {
    lines.push(
      `INSERT INTO product_categories (id, code, title, sort_order, payload) VALUES (${sqlQuote(item.id)}, ${sqlQuote(item.code)}, ${sqlQuote(item.title)}, ${idx}, ${sqlJsonb(item)}) ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload, sort_order = EXCLUDED.sort_order;`
    );
  });

  products.forEach((item, idx) => {
    lines.push(
      `INSERT INTO products (id, code, title, stock_quantity, buy_price, sale_price, sort_order, payload) VALUES (${sqlQuote(item.id)}, ${sqlQuote(item.code)}, ${sqlQuote(item.title)}, ${sqlNum(item.stockQuantity)}, ${sqlNum(item.buyPrice)}, ${sqlNum(item.salePrice)}, ${idx}, ${sqlJsonb(item)}) ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload, sort_order = EXCLUDED.sort_order;`
    );
  });

  invoices.forEach((item, idx) => {
    lines.push(
      `INSERT INTO invoices (id, invoice_number, type, contact_id, date, grand_total, sort_order, payload) VALUES (${sqlQuote(item.id)}, ${sqlNum(item.invoiceNumber)}, ${sqlQuote(item.type)}, ${sqlQuote(item.contactId)}, ${sqlQuote(item.date)}, ${sqlNum(item.grandTotal)}, ${idx}, ${sqlJsonb(item)}) ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload, sort_order = EXCLUDED.sort_order;`
    );
  });

  vouchers.forEach((item, idx) => {
    lines.push(
      `INSERT INTO journal_vouchers (id, voucher_number, type, date, sort_order, payload) VALUES (${sqlQuote(item.id)}, ${sqlNum(item.voucherNumber)}, ${sqlQuote(item.type)}, ${sqlQuote(item.date)}, ${idx}, ${sqlJsonb(item)}) ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload, sort_order = EXCLUDED.sort_order;`
    );
  });

  expenses.forEach((item, idx) => {
    lines.push(
      `INSERT INTO expenses (id, expense_number, account_code, date, amount, sort_order, payload) VALUES (${sqlQuote(item.id)}, ${sqlNum(item.expenseNumber)}, ${sqlQuote(item.accountCode)}, ${sqlQuote(item.date)}, ${sqlNum(item.amount)}, ${idx}, ${sqlJsonb(item)}) ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload, sort_order = EXCLUDED.sort_order;`
    );
  });

  cheques.forEach((item, idx) => {
    lines.push(
      `INSERT INTO cheques (id, cheque_number, type, status, due_date, amount, sort_order, payload) VALUES (${sqlQuote(item.id)}, ${sqlQuote(item.chequeNumber)}, ${sqlQuote(item.type)}, ${sqlQuote(item.status)}, ${sqlQuote(item.dueDate)}, ${sqlNum(item.amount)}, ${idx}, ${sqlJsonb(item)}) ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload, sort_order = EXCLUDED.sort_order;`
    );
  });

  financialTransactions.forEach((item, idx) => {
    lines.push(
      `INSERT INTO financial_transactions (id, transaction_number, type, date, amount, sort_order, payload) VALUES (${sqlQuote(item.id)}, ${sqlNum(item.transactionNumber)}, ${sqlQuote(item.type)}, ${sqlQuote(item.date)}, ${sqlNum(item.amount)}, ${idx}, ${sqlJsonb(item)}) ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload, sort_order = EXCLUDED.sort_order;`
    );
  });

  warehouses.forEach((item, idx) => {
    lines.push(
      `INSERT INTO warehouses (id, code, name, parent_id, sort_order, payload) VALUES (${sqlQuote(item.id)}, ${sqlQuote(item.code)}, ${sqlQuote(item.name)}, ${sqlQuote(item.parentId || '')}, ${idx}, ${sqlJsonb(item)}) ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload, sort_order = EXCLUDED.sort_order;`
    );
  });

  fabricLabels.forEach((item, idx) => {
    lines.push(
      `INSERT INTO fabric_labels (id, qr_code, product_id, warehouse_id, status, weight_kg, sort_order, payload) VALUES (${sqlQuote(item.id)}, ${sqlQuote(item.qrCode)}, ${sqlQuote(item.productId)}, ${sqlQuote(item.warehouseId)}, ${sqlQuote(item.status)}, ${sqlNum(item.weightKg)}, ${idx}, ${sqlJsonb(item)}) ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload, sort_order = EXCLUDED.sort_order;`
    );
  });

  dispatchOrders.forEach((item, idx) => {
    lines.push(
      `INSERT INTO dispatch_orders (id, dispatch_number, contact_id, status, date, sort_order, payload) VALUES (${sqlQuote(item.id)}, ${sqlNum(item.dispatchNumber)}, ${sqlQuote(item.contactId)}, ${sqlQuote(item.status)}, ${sqlQuote(item.date)}, ${idx}, ${sqlJsonb(item)}) ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload, sort_order = EXCLUDED.sort_order;`
    );
  });

  paymentApprovals.forEach((item, idx) => {
    lines.push(
      `INSERT INTO payment_approvals (id, request_number, status, date, amount, sort_order, payload) VALUES (${sqlQuote(item.id)}, ${sqlNum(item.requestNumber)}, ${sqlQuote(item.status)}, ${sqlQuote(item.date)}, ${sqlNum(item.amount)}, ${idx}, ${sqlJsonb(item)}) ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload, sort_order = EXCLUDED.sort_order;`
    );
  });

  lines.push('');
  lines.push('COMMIT;');
  lines.push('');

  return lines.join('\n');
}

/**
 * Extracts all single-quoted PostgreSQL string literals that are immediately followed by `::jsonb`
 * inside a single INSERT statement. Handles `''` SQL escaping safely without executing SQL.
 */
function extractJsonbLiteralsFromInsert(statement: string): string[] {
  const results: string[] = [];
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
      // Check if followed by optional whitespace + ::jsonb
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

/**
 * Safely parses a PostgreSQL `.sql` dump file produced by Hesabdari Meh into a
 * structured accounting state object. Strictly allowlists table names and never
 * executes raw SQL strings.
 */
export function parsePostgresSqlDumpToState(sqlText: string): ParsedPostgresBackupResult {
  if (!sqlText || typeof sqlText !== 'string') {
    return { valid: false, error: 'محتوای فایل SQL خالی یا نامعتبر است.' };
  }

  const trimmed = sqlText.trim();
  if (!trimmed.toUpperCase().includes('INSERT INTO')) {
    return {
      valid: false,
      error: 'فایل انتخاب‌شده یک فایل پشتیبان معتبر PostgreSQL (.sql) سامانه نیست.',
    };
  }

  let shamsiDate = '';
  let exportDate = '';

  const shamsiMatch = trimmed.match(/^--\s*ShamsiDate:\s*(.+)$/m);
  if (shamsiMatch) shamsiDate = shamsiMatch[1].trim();
  const exportMatch = trimmed.match(/^--\s*ExportDate:\s*(.+)$/m);
  if (exportMatch) exportDate = exportMatch[1].trim();

  const tables: Record<string, any[]> = {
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

  let settings: any = null;
  let financialYears: any[] = [];
  let consumedBarcodes: any[] = [];
  let parsedRowsCount = 0;

  // Split by lines; each generated INSERT is a single line, also support multi-line INSERT statements cleanly
  const rawLines = trimmed.split(/\r?\n/);
  let buffer = '';

  const processStatement = (stmt: string) => {
    const clean = stmt.trim();
    if (!clean || clean.startsWith('--')) return;
    const match = clean.match(/^INSERT\s+INTO\s+(?:public\.)?"?([a-z_]+)"?\s*\(/i);
    if (!match) return;
    const tableName = match[1].toLowerCase();
    if (!ALLOWED_TABLES.has(tableName)) return;

    const jsonbLiterals = extractJsonbLiteralsFromInsert(clean);
    if (jsonbLiterals.length === 0) return;

    if (tableName === 'company_state') {
      try {
        const parsedSettings = JSON.parse(jsonbLiterals[0]);
        if (parsedSettings && typeof parsedSettings === 'object') {
          if (Array.isArray(parsedSettings.__consumedBarcodes)) {
            consumedBarcodes = parsedSettings.__consumedBarcodes;
            delete parsedSettings.__consumedBarcodes;
          }
          settings = parsedSettings;
          parsedRowsCount += 1;
        }
        if (jsonbLiterals[1]) {
          const parsedYears = JSON.parse(jsonbLiterals[1]);
          if (Array.isArray(parsedYears)) {
            financialYears = parsedYears;
          }
        }
      } catch {
        // skip malformed company_state
      }
      return;
    }

    // All entity tables store full row object in the last ::jsonb literal (`payload`)
    const payloadRaw = jsonbLiterals[jsonbLiterals.length - 1];
    try {
      const parsedObj = JSON.parse(payloadRaw);
      if (parsedObj && typeof parsedObj === 'object') {
        tables[tableName].push(parsedObj);
        parsedRowsCount += 1;
      }
    } catch {
      // skip malformed entity row
    }
  };

  for (const line of rawLines) {
    const t = line.trim();
    if (!t || t.startsWith('--')) continue;
    buffer += (buffer ? ' ' : '') + line;
    if (t.endsWith(';')) {
      processStatement(buffer);
      buffer = '';
    }
  }
  if (buffer.trim()) {
    processStatement(buffer);
  }

  if (parsedRowsCount === 0 || (!settings && tables.chart_of_accounts.length === 0 && tables.invoices.length === 0)) {
    return {
      valid: false,
      error: 'هیچ رکورد معتبر حسابداری در فایل PostgreSQL (.sql) یافت نشد.',
    };
  }

  return {
    valid: true,
    shamsiDate,
    exportDate,
    data: {
      settings: settings || {},
      chartOfAccounts: tables.chart_of_accounts,
      contacts: tables.contacts,
      bankAccounts: tables.bank_accounts,
      productCategories: tables.product_categories,
      products: tables.products,
      invoices: tables.invoices,
      vouchers: tables.journal_vouchers,
      expenses: tables.expenses,
      financialYears,
      cheques: tables.cheques,
      financialTransactions: tables.financial_transactions,
      warehouses: tables.warehouses,
      fabricLabels: tables.fabric_labels,
      consumedBarcodes,
      dispatchOrders: tables.dispatch_orders,
      paymentApprovals: tables.payment_approvals,
    },
  };
}
