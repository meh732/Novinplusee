import express from 'express';
import dotenv from 'dotenv';
import crypto from 'crypto';
import { createRequire } from 'module';

dotenv.config();

const require = createRequire(import.meta.url);
const { UnifiedPostgresEngine } = require('./postgres-engine.cjs');

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));

const TELEGRAM_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const BALE_TOKEN = process.env.BALE_BOT_TOKEN;
const TELEGRAM_WEBHOOK_SECRET = String(process.env.TELEGRAM_WEBHOOK_SECRET || '').trim();
const BALE_WEBHOOK_SECRET = String(process.env.BALE_WEBHOOK_SECRET || '').trim();
const ALLOWED_CHAT_IDS = new Set(
  String(process.env.ALLOWED_BOT_CHAT_IDS || '')
    .split(/[,;\s]+/)
    .map((s) => s.trim())
    .filter(Boolean)
);

function verifyWebhookSecret(expected, provided) {
  if (!expected) return false;
  try {
    const a = Buffer.from(String(expected), 'utf8');
    const b = Buffer.from(String(provided || ''), 'utf8');
    if (a.length === 0 || a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

function isAuthorizedChatId(chatId) {
  if (ALLOWED_CHAT_IDS.size === 0) return false;
  return ALLOWED_CHAT_IDS.has(String(chatId));
}

const pgEngine = new UnifiedPostgresEngine({
  dataDir: process.env.DATA_DIR,
  pgDataDir: process.env.POSTGRES_DATA_DIR,
});

const generateLiveReport = async () => {
  try {
    const summary = await pgEngine.getFinancialSummaryForBot();
    const fmt = (n) => Math.round(Number(n || 0)).toLocaleString('fa-IR');
    return [
      `📊 *گزارش زنده مالی - ${summary.companyName}*`,
      `🗄️ موتور دیتابیس: PostgreSQL (نسخه ${summary.version})`,
      `────────────────────`,
      `💵 موجودی صندوق‌ها: ${fmt(summary.cashBalance)} ${summary.currency}`,
      `🏦 موجودی بانک‌ها: ${fmt(summary.bankBalance)} ${summary.currency}`,
      `────────────────────`,
      `👥 تعداد طرف حساب‌ها: ${summary.totalContacts.toLocaleString('fa-IR')}`,
      `📦 تعداد کالاها و خدمات: ${summary.totalProducts.toLocaleString('fa-IR')}`,
      `🧾 تعداد کل فاکتورها: ${summary.totalInvoices.toLocaleString('fa-IR')}`,
      `📝 چک‌های در جریان: ${summary.pendingCheques.toLocaleString('fa-IR')}`,
      `📅 زمان گزارش: ${new Date().toLocaleString('fa-IR')}`,
    ].join('\n');
  } catch (err) {
    return `❌ خطا در خواندن گزارش زنده از PostgreSQL: ${err.message}`;
  }
};

const generateBackupLogsReport = async () => {
  try {
    const logs = await pgEngine.getBotBackupLogs(5);
    if (!logs || logs.length === 0) {
      return '📁 هنوز هیچ گزارش ارسال بکاپ در پایگاه‌داده PostgreSQL ثبت نشده است.';
    }
    const lines = logs.map((l, idx) => {
      const statusEmoji = l.status === 'success' ? '✅' : '❌';
      const time = new Date(l.created_at).toLocaleString('fa-IR');
      return `${idx + 1}. ${statusEmoji} [${l.platform}] نسخه v${l.db_version} (${l.file_size_kb} KB) - ${time}`;
    });
    return `🛡️ *آخرین وضعیت بکاپ‌های ربات در PostgreSQL:*\n\n${lines.join('\n')}`;
  } catch (err) {
    return `❌ خطا در دریافت لاگ بکاپ از PostgreSQL: ${err.message}`;
  }
};

const sendTelegramMessage = async (chatId, text, replyMarkup = null) => {
  if (!TELEGRAM_TOKEN) return;
  try {
    const body = { chat_id: chatId, text, parse_mode: 'Markdown' };
    if (replyMarkup) body.reply_markup = replyMarkup;
    await fetch(`https://api.telegram.org/bot${TELEGRAM_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch (e) {
    console.error('Telegram Error:', e.message);
  }
};

const sendBaleMessage = async (chatId, text, replyMarkup = null) => {
  if (!BALE_TOKEN) return;
  try {
    const body = { chat_id: chatId, text: text.replace(/\*/g, '') };
    if (replyMarkup) body.reply_markup = replyMarkup;
    await fetch(`https://tapi.bale.ai/bot${BALE_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch (e) {
    console.error('Bale Error:', e.message);
  }
};

const handleUpdate = async (update, platform) => {
  const message = update?.message;
  const callbackQuery = update?.callback_query;

  if (message && message.text) {
    const chatId = message.chat?.id;
    if (!isAuthorizedChatId(chatId)) return;
    const text = message.text.trim();

    if (text === '/start' || text === '/menu') {
      const replyMarkup = {
        inline_keyboard: [
          [{ text: '📊 گزارش زنده مانده صندوق و بانک‌ها', callback_data: 'report_balances' }],
          [{ text: '🛡️ تاریخچه بکاپ‌های PostgreSQL', callback_data: 'report_backups' }],
        ],
      };
      const welcomeText =
        'به ربات دستیار متصل به پایگاه‌داده PostgreSQL حسابداری مِه خوش آمدید.\n\nلطفاً گزینه مورد نظر را انتخاب کنید:';
      if (platform === 'telegram') await sendTelegramMessage(chatId, welcomeText, replyMarkup);
      if (platform === 'bale') await sendBaleMessage(chatId, welcomeText, replyMarkup);
    } else if (text === '/report') {
      const report = await generateLiveReport();
      if (platform === 'telegram') await sendTelegramMessage(chatId, report);
      if (platform === 'bale') await sendBaleMessage(chatId, report);
    }
  } else if (callbackQuery) {
    const chatId = callbackQuery.message?.chat?.id;
    if (!isAuthorizedChatId(chatId)) return;
    const data = callbackQuery.data;

    let responseText = 'دستور ناشناخته است.';
    if (data === 'report_balances') {
      responseText = await generateLiveReport();
    } else if (data === 'report_backups') {
      responseText = await generateBackupLogsReport();
    }

    if (platform === 'telegram') await sendTelegramMessage(chatId, responseText);
    if (platform === 'bale') await sendBaleMessage(chatId, responseText);
  }
};

app.post('/webhook/telegram', async (req, res) => {
  const provided = req.headers['x-telegram-bot-api-secret-token'];
  if (!verifyWebhookSecret(TELEGRAM_WEBHOOK_SECRET, provided)) {
    res.sendStatus(403);
    return;
  }
  await handleUpdate(req.body, 'telegram');
  res.sendStatus(200);
});

app.post('/webhook/bale', async (req, res) => {
  const provided = req.headers['x-webhook-secret'] || req.headers['x-telegram-bot-api-secret-token'];
  if (!verifyWebhookSecret(BALE_WEBHOOK_SECRET, provided)) {
    res.sendStatus(403);
    return;
  }
  await handleUpdate(req.body, 'bale');
  res.sendStatus(200);
});

app.get('/health', async (req, res) => {
  res.json({ ok: true, dbEngine: pgEngine.mode, status: 'running' });
});

const PORT = process.env.BOT_PORT || 3001;

pgEngine
  .init()
  .then(() => {
    app.listen(PORT, '0.0.0.0', () => {
      console.log(`🤖 Bot Webhook Server connected to PostgreSQL (${pgEngine.mode}) on port ${PORT}`);
      console.log(`Telegram Token: ${TELEGRAM_TOKEN ? 'Configured' : 'Not Configured'}`);
      console.log(`Bale Token: ${BALE_TOKEN ? 'Configured' : 'Not Configured'}`);
    });
  })
  .catch((err) => {
    console.error('[Bot Server PostgreSQL Error]:', err);
    process.exit(1);
  });
