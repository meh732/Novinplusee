const express = require('express');
const path = require('path');
const fs = require('fs');
const { setupAccountingServerCore } = require('./accounting-server-core.cjs');

/**
 * Reusable CommonJS Accounting Server Starter
 * Used directly by:
 *   1. Windows Electron Server (`electron-main.cjs`) with embedded zero-download PostgreSQL
 *   2. Standalone Windows Portable Server (`node dist-server/server.cjs`)
 */
async function startAccountingServer(options = {}) {
  const port = Number(options.port || process.env.PORT || 3000);
  const host = options.host || process.env.HOST || '0.0.0.0';
  const appRoot = options.appRoot || __dirname;
  const dataDir = options.dataDir || process.env.DATA_DIR || path.join(process.cwd(), 'data');
  const pgDataDir = options.pgDataDir || process.env.POSTGRES_DATA_DIR || path.join(dataDir, 'pgdata');

  const app = express();

  const { pgEngine, broadcastDatabaseUpdate, getLanUrls } = await setupAccountingServerCore(app, {
    port,
    appRoot,
    dataDir,
    pgDataDir,
    enableBotScheduler: options.enableBotScheduler !== false,
    defaultSeed: options.defaultSeed,
  });

  // Determine dist directory for static frontend
  const candidateDistPaths = [
    options.distPath,
    path.join(__dirname, 'dist'),
    path.join(__dirname, '..', 'dist'),
    path.join(process.cwd(), 'dist'),
    path.join(path.dirname(process.execPath), 'dist'),
    path.join(path.dirname(process.execPath), '..', 'dist'),
  ].filter(Boolean);

  const distPath = candidateDistPaths.find((p) => fs.existsSync(p)) || path.join(process.cwd(), 'dist');

  const publicPath = path.join(appRoot, 'public');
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
          <head><meta charset="utf-8"><title>سرور حسابداری مِه</title></head>
          <body style="font-family: Tahoma, sans-serif; text-align: center; padding: 50px; background: #0f172a; color: #fff;">
            <h2>سرور مرکزی PostgreSQL حسابداری مِه در حال اجراست</h2>
            <p>موتور دیتابیس: ${pgEngine.mode} | پورت: ${port}</p>
          </body>
        </html>
      `);
    }
  });

  const server = await new Promise((resolve, reject) => {
    const srv = app.listen(port, host, () => resolve(srv));
    srv.on('error', reject);
  });

  const urls = getLanUrls();
  console.log(`====================================================`);
  console.log(`  Persian Accounting PostgreSQL Server Running      `);
  console.log(`  Database Mode: ${pgEngine.mode}                   `);
  console.log(`  Data Directory: ${pgEngine.pgDataDir}             `);
  console.log(`  Listening on: http://${host}:${port}              `);
  if (urls.length > 0) {
    console.log(`  LAN URLs: ${urls.join(', ')}                      `);
  }
  console.log(`====================================================`);

  const stop = async () => {
    try {
      await new Promise((res) => server.close(() => res()));
    } catch {
      // ignore
    }
    await pgEngine.close();
  };

  return {
    app,
    server,
    pgEngine,
    port,
    host,
    lanUrls: urls,
    broadcastDatabaseUpdate,
    getLanUrls,
    stop,
  };
}

if (require.main === module) {
  startAccountingServer()
    .then((handle) => {
      const shutdown = async () => {
        await handle.stop();
        process.exit(0);
      };
      process.on('SIGINT', shutdown);
      process.on('SIGTERM', shutdown);
    })
    .catch((err) => {
      console.error('[Standalone CJS Server Error]:', err);
      process.exit(1);
    });
}

module.exports = {
  startAccountingServer,
};
