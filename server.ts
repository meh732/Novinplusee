import express from 'express';
import path from 'path';
import fs from 'fs';
import { createServer as createViteServer } from 'vite';
import { setupAccountingServerCore } from './accounting-server-core.cjs';
import {
  defaultChartOfAccounts,
  defaultContacts,
  defaultBankAccounts,
  defaultProductCategories,
  defaultProducts,
  defaultJournalVouchers,
  defaultInvoices,
  defaultExpenses,
  defaultCheques,
  defaultFinancialTransactions,
  defaultCompanySettings,
  defaultFinancialYears,
} from './src/utils/defaultData';

const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;
const HOST = process.env.HOST || '0.0.0.0';

async function startServer() {
  const app = express();

  const { pgEngine, getLanUrls } = await setupAccountingServerCore(app, {
    port: PORT,
    appRoot: process.cwd(),
    dataDir: process.env.DATA_DIR || path.join(process.cwd(), 'data'),
    pgDataDir: process.env.POSTGRES_DATA_DIR,
    defaultSeed: {
      settings: defaultCompanySettings,
      financialYears: defaultFinancialYears,
      accounts: defaultChartOfAccounts,
      contacts: defaultContacts,
      bankAccounts: defaultBankAccounts,
      categories: defaultProductCategories,
      products: defaultProducts,
      vouchers: defaultJournalVouchers,
      invoices: defaultInvoices,
      expenses: defaultExpenses,
      cheques: defaultCheques,
      financialTransactions: defaultFinancialTransactions,
    },
  });

  // Auto-activate license in AI Studio preview / Cloud Run environment so the app opens immediately
  const isAiStudioRuntime =
    process.env.DISABLE_HMR === 'true' ||
    Boolean(process.env.K_SERVICE) ||
    Boolean(process.env.APP_URL && process.env.APP_URL.includes('run.app'));

  if (isAiStudioRuntime) {
    try {
      const currentLic = await pgEngine.getLicenseRecord();
      if (!currentLic.activated) {
        await pgEngine.saveLicenseRecord({
          serverDeviceId: currentLic.serverDeviceId,
          activated: true,
          activatedDeviceId: currentLic.serverDeviceId,
          licenseKey: 'SERVER-ACTIVATED',
          activatedAt: new Date().toISOString(),
        });
      }
    } catch {
      // ignore startup license error
    }
  }

  // Serve Frontend via Vite in development, or Static Files in production
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    const publicPath = path.join(process.cwd(), 'public');
    if (fs.existsSync(publicPath)) {
      app.use(express.static(publicPath));
    }
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
    }
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'API endpoint not found' });
        return;
      }
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const server = app.listen(PORT, HOST, () => {
    const urls = getLanUrls();
    console.log(`====================================================`);
    console.log(` Persian Accounting Central Server is Running!     `);
    console.log(` Database Engine: ${pgEngine.mode}                  `);
    console.log(` Port: ${PORT}, Host: ${HOST}                      `);
    if (urls.length > 0) {
      console.log(` LAN URLs: ${urls.join(', ')}                      `);
    }
    console.log(`====================================================`);
  });

  const gracefulShutdown = async () => {
    try {
      server.close();
      await pgEngine.close();
    } catch {
      // ignore
    }
    process.exit(0);
  };

  process.on('SIGINT', gracefulShutdown);
  process.on('SIGTERM', gracefulShutdown);
}

startServer().catch((err) => {
  console.error('[Server Fatal Error]:', err);
  process.exit(1);
});
