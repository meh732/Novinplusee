import express from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';
import dotenv from 'dotenv';

dotenv.config();

const require = createRequire(import.meta.url);
const { setupAccountingServerCore } = require('./accounting-server-core.cjs');

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;
const HOST = process.env.HOST || '0.0.0.0';

async function startLinuxServer() {
  const app = express();

  const { pgEngine, getLanUrls } = await setupAccountingServerCore(app, {
    port: PORT,
    appRoot: process.cwd(),
    dataDir: process.env.DATA_DIR || path.join(process.cwd(), 'data'),
    pgDataDir: process.env.POSTGRES_DATA_DIR,
  });

  // Determine dist directory for static frontend
  let distPath = path.join(__dirname, 'dist');
  if (!fs.existsSync(distPath)) {
    distPath = path.join(process.cwd(), 'dist');
  }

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
    const indexHtml = path.join(distPath, 'index.html');
    if (fs.existsSync(indexHtml)) {
      res.sendFile(indexHtml);
    } else {
      res.send(`
        <html dir="rtl">
          <head><meta charset="utf-8"><title>حسابداری مِه</title></head>
          <body style="font-family: Tahoma, sans-serif; text-align: center; padding: 50px; background: #0f172a; color: #fff;">
            <h2>سرور PostgreSQL حسابداری مِه فعال است</h2>
            <p>موتور دیتابیس: ${pgEngine.mode} | پورت: ${PORT}</p>
          </body>
        </html>
      `);
    }
  });

  const server = app.listen(Number(PORT), HOST, () => {
    const urls = getLanUrls();
    console.log(`====================================================`);
    console.log(`  Persian Accounting PostgreSQL Server Running      `);
    console.log(`  Database Mode: ${pgEngine.mode}                   `);
    console.log(`  Listening on: http://${HOST}:${PORT}              `);
    if (urls.length > 0) {
      console.log(`  LAN Access: ${urls.join(', ')}                    `);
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

startLinuxServer().catch((err) => {
  console.error('[Linux Server Fatal Error]:', err);
  process.exit(1);
});
