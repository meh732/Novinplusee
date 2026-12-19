import { getApiUrl } from './apiConfig';
import { getAuthHeaders } from './authSessionStore';
import {
  ChequeRecord,
  CompanySettings,
  Contact,
  DispatchOrder,
  Invoice,
} from '../types/accounting';
import { ChequeDueAlertInfo, formatSayadId, getChequeStatusLabel } from './chequeUtils';

export interface BotBackupConfig {
  enabled: boolean;
  intervalHours: number; // e.g. 1, 2, 4, 6, 12, 24
  lastSentTimestamp?: number;
  lastSentStatus?: 'success' | 'failed';
  lastSentMessage?: string;

  // Telegram Configuration
  telegramEnabled: boolean;
  telegramBotToken: string; // e.g. 123456:ABC-DEF...
  telegramAdminChatIds: string; // comma or newline separated chat IDs e.g. 12345678, 87654321

  // Bale Configuration (messenger.bale.ai)
  baleEnabled: boolean;
  baleBotToken: string; // Bale bot token
  baleAdminChatIds: string; // comma or newline separated Bale chat IDs

  // Warehouse Group & Customer Dispatch Settings
  telegramWarehouseChatIds?: string;
  baleWarehouseChatIds?: string;
  autoSendBijakToWarehouseBot?: boolean;
  autoSendInvoiceToCustomerBot?: boolean;
  autoSendChequeAlertsToBot?: boolean;
  chequeAlertStages?: [number, number, number];
}

export interface BotSendResult {
  platform: 'telegram' | 'bale';
  targetChatId: string;
  success: boolean;
  message?: string;
}

function parseChatIds(raw?: string): string[] {
  return String(raw || '')
    .split(/[\n,;]+/)
    .map((id) => id.trim())
    .filter(Boolean);
}

function escapeHtml(text: string): string {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatNum(val: number): string {
  return Number(val || 0).toLocaleString('fa-IR');
}

/**
 * Send PostgreSQL .sql backup file to Telegram Bot API strictly via server-side proxy
 */
export async function sendBackupToTelegram(
  botToken: string,
  chatId: string,
  backupJSONString: string,
  companyName: string
): Promise<{ success: boolean; message: string }> {
  if (!botToken.trim() || !chatId.trim()) {
    return { success: false, message: 'توکن ربات یا شناسه چت تلگرام خالی است.' };
  }

  const cleanToken = botToken.trim();
  const cleanChatId = chatId.trim();

  try {
    const proxyRes = await fetch(getApiUrl('/api/bot-backup'), {
      method: 'POST',
      headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        platform: 'telegram',
        botToken: cleanToken,
        chatId: cleanChatId,
        backupJSONString,
        companyName,
      }),
    });
    const proxyData = await proxyRes.json().catch(() => ({}));
    if (proxyRes.ok && proxyData.ok) {
      return { success: true, message: 'فایل پشتیبان PostgreSQL (.sql) با موفقیت از طریق پراکسی امن به تلگرام ارسال شد.' };
    }
    return {
      success: false,
      message: `خطای ارسال از طریق پراکسی تلگرام: ${proxyData.description || proxyData.error || `HTTP ${proxyRes.status}`}`,
    };
  } catch (err: any) {
    return {
      success: false,
      message: `خطای ارتباط با پراکسی سرور برای تلگرام: ${err?.message || 'نامشخص'}`,
    };
  }
}

/**
 * Send PostgreSQL .sql backup file to Bale Bot API strictly via server-side proxy
 */
export async function sendBackupToBale(
  botToken: string,
  chatId: string,
  backupJSONString: string,
  companyName: string
): Promise<{ success: boolean; message: string }> {
  if (!botToken.trim() || !chatId.trim()) {
    return { success: false, message: 'توکن ربات یا شناسه چت بله خالی است.' };
  }

  const cleanToken = botToken.trim();
  const cleanChatId = chatId.trim();

  try {
    const proxyRes = await fetch(getApiUrl('/api/bot-backup'), {
      method: 'POST',
      headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        platform: 'bale',
        botToken: cleanToken,
        chatId: cleanChatId,
        backupJSONString,
        companyName,
      }),
    });
    const proxyData = await proxyRes.json().catch(() => ({}));
    if (proxyRes.ok && proxyData.ok) {
      return { success: true, message: 'فایل پشتیبان PostgreSQL (.sql) با موفقیت از طریق پراکسی امن به بله ارسال شد.' };
    }
    return {
      success: false,
      message: `خطای ارسال از طریق پراکسی بله: ${proxyData.description || proxyData.error || `HTTP ${proxyRes.status}`}`,
    };
  } catch (err: any) {
    return {
      success: false,
      message: `خطای ارتباط با پراکسی سرور برای بله: ${err?.message || 'نامشخص'}`,
    };
  }
}

/**
 * Send backup to all configured Telegram and Bale admin chat IDs
 */
export async function dispatchBackupToAllAdmins(
  config: BotBackupConfig,
  backupJSONString: string,
  companyName: string
): Promise<BotSendResult[]> {
  const results: BotSendResult[] = [];

  if (config.telegramEnabled && config.telegramBotToken.trim()) {
    const tgIds = parseChatIds(config.telegramAdminChatIds);
    for (const chatId of tgIds) {
      const res = await sendBackupToTelegram(config.telegramBotToken, chatId, backupJSONString, companyName);
      results.push({
        platform: 'telegram',
        targetChatId: chatId,
        success: res.success,
        message: res.message,
      });
    }
  }

  if (config.baleEnabled && config.baleBotToken.trim()) {
    const baleIds = parseChatIds(config.baleAdminChatIds);
    for (const chatId of baleIds) {
      const res = await sendBackupToBale(config.baleBotToken, chatId, backupJSONString, companyName);
      results.push({
        platform: 'bale',
        targetChatId: chatId,
        success: res.success,
        message: res.message,
      });
    }
  }

  return results;
}

/**
 * Generic document or text message sender strictly via authenticated /api/bot-send server proxy
 */
export async function sendDocumentOrMessageToBot(params: {
  platform: 'telegram' | 'bale';
  botToken: string;
  chatId: string;
  caption: string;
  documentContent?: string;
  fileName?: string;
  mimeType?: string;
  triggerSource?: string;
}): Promise<{ success: boolean; message: string }> {
  const cleanToken = params.botToken.trim();
  const cleanChatId = params.chatId.trim();
  if (!cleanToken || !cleanChatId) {
    return { success: false, message: 'توکن ربات یا شناسه چت نامعتبر است.' };
  }

  // Strictly server-side proxy (PostgreSQL logged + credentials never sent directly from browser)
  try {
    const proxyRes = await fetch(getApiUrl('/api/bot-send'), {
      method: 'POST',
      headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        platform: params.platform,
        botToken: cleanToken,
        chatId: cleanChatId,
        caption: params.caption,
        documentContent: params.documentContent,
        fileName: params.fileName,
        mimeType: params.mimeType || 'text/html',
        triggerSource: params.triggerSource || 'dispatch_workflow',
      }),
    });

    const data = await proxyRes.json().catch(() => ({}));
    if (proxyRes.ok && data.ok) {
      return { success: true, message: 'ارسال با موفقیت از طریق پراکسی امن انجام شد.' };
    }
    return {
      success: false,
      message: `خطای ارسال از طریق پراکسی پیام‌رسان: ${data.description || data.error || `HTTP ${proxyRes.status}`}`,
    };
  } catch (err: any) {
    return {
      success: false,
      message: `خطای ارتباط با پراکسی سرور: ${err?.message || 'نامشخص'}`,
    };
  }
}

/**
 * Build Blind Bijak (حواله خروج بدون فی) text summary - STRICTLY NO UNIT PRICE OR MONETARY TOTALS
 */
export function buildBlindBijakText(dispatchOrder: DispatchOrder, companyName: string): string {
  const pkgLabel = (t: string) => (t === 'roll' ? 'طاقه' : t === 'compact' ? 'کامپکت' : 'طاقه / کامپکت');
  const linesText = dispatchOrder.lines
    .map((ln, idx) => {
      const colorPart = ln.colorName ? ` | رنگ: ${ln.colorName}` : '';
      return `${idx + 1}. ${ln.productTitle}${colorPart} — ${ln.requestedCount} ${pkgLabel(ln.packageType)}`;
    })
    .join('\n');

  const scannedText =
    dispatchOrder.scannedRolls && dispatchOrder.scannedRolls.length > 0
      ? `\n\n📦 اقلام اسکن‌شده و توزین‌شده (${dispatchOrder.scannedRolls.length} عدد):\n` +
        dispatchOrder.scannedRolls
          .map(
            (r, i) =>
              `${i + 1}) ${r.qrCode} | ${r.productTitle} (${r.colorName}) — ${Number(r.weightKg).toFixed(2)} کیلوگرم`
          )
          .join('\n')
      : '';

  return (
    `📋 بیجک خروج انبار (رسید بدون فی)\n` +
    `🏢 ${companyName || 'حسابداری مِه'}\n` +
    `🔢 شماره حواله/بیجک: #${dispatchOrder.dispatchNumber}\n` +
    `📅 تاریخ: ${dispatchOrder.date}\n` +
    `👤 مشتری / گیرنده: ${dispatchOrder.contactName}\n` +
    `────────────────────\n` +
    `${linesText}${scannedText}` +
    `${dispatchOrder.notes ? `\n📝 توضیحات: ${dispatchOrder.notes}` : ''}\n` +
    `⚠️ این سند جهت آماده‌سازی و اسکن QR طاقه‌ها در انبار صادر شده و فاقد فی/مبلغ ریالی است.`
  );
}

/**
 * Build printable standalone HTML for Blind Bijak (بدون فی)
 */
export function buildBlindBijakHtml(dispatchOrder: DispatchOrder, companyName: string): string {
  const pkgLabel = (t: string) => (t === 'roll' ? 'طاقه' : t === 'compact' ? 'کامپکت' : 'طاقه / کامپکت');
  const rowsHtml = dispatchOrder.lines
    .map(
      (ln, i) => `
      <tr>
        <td>${i + 1}</td>
        <td><strong>${escapeHtml(ln.productTitle)}</strong></td>
        <td>${escapeHtml(ln.colorName || 'بدون قید رنگ')}</td>
        <td>${pkgLabel(ln.packageType)}</td>
        <td><strong>${ln.requestedCount}</strong></td>
        <td>${ln.actualCount || 0}</td>
        <td>${ln.actualWeightKg > 0 ? `${Number(ln.actualWeightKg).toFixed(2)} کیلوگرم` : 'در انتظار توزین'}</td>
      </tr>`
    )
    .join('');

  const rollsHtml =
    dispatchOrder.scannedRolls && dispatchOrder.scannedRolls.length > 0
      ? `<h3>جزئیات طاقه‌ها / کامپکت‌های اسکن‌شده</h3>
        <table>
          <thead>
            <tr><th>#</th><th>کد QR</th><th>پارچه</th><th>نوع</th><th>رنگ</th><th>وزن (kg)</th><th>محل انبار</th></tr>
          </thead>
          <tbody>
            ${dispatchOrder.scannedRolls
              .map(
                (r, idx) => `
              <tr>
                <td>${idx + 1}</td>
                <td dir="ltr">${escapeHtml(r.qrCode)}</td>
                <td>${escapeHtml(r.productTitle)}</td>
                <td>${pkgLabel(r.packageType)}</td>
                <td>${escapeHtml(r.colorName)}</td>
                <td><strong>${Number(r.weightKg).toFixed(2)}</strong></td>
                <td>${escapeHtml(r.warehousePath || '-')}</td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>`
      : '';

  return `<!doctype html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8" />
<title>بیجک انبار بدون فی #${dispatchOrder.dispatchNumber}</title>
<style>
  body { font-family: Tahoma, Arial, sans-serif; direction: rtl; padding: 24px; color: #0f172a; background: #fff; }
  .box { max-width: 820px; margin: 0 auto; border: 2px solid #1e293b; border-radius: 12px; padding: 20px; }
  .hdr { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #e2e8f0; padding-bottom: 12px; margin-bottom: 16px; }
  .badge { background: #fef3c7; color: #92400e; border: 1px solid #f59e0b; padding: 4px 10px; border-radius: 6px; font-size: 12px; font-weight: bold; }
  table { width: 100%; border-collapse: collapse; margin-top: 12px; font-size: 13px; }
  th, td { border: 1px solid #cbd5e1; padding: 8px 10px; text-align: center; }
  th { background: #f1f5f9; }
  .note { margin-top: 14px; padding: 10px; background: #f8fafc; border-radius: 8px; font-size: 12px; color: #475569; }
</style>
</head>
<body>
  <div class="box">
    <div class="hdr">
      <div>
        <h2 style="margin:0">${escapeHtml(companyName || 'حسابداری مِه')} — بیجک خروج انبار</h2>
        <div style="font-size:13px;color:#475569;margin-top:4px;">شماره حواله: <strong>#${dispatchOrder.dispatchNumber}</strong> | تاریخ: ${escapeHtml(dispatchOrder.date)}</div>
      </div>
      <span class="badge">رسید بدون فی (ویژه انبار)</span>
    </div>
    <p style="margin:0 0 12px;font-size:14px;"><strong>مشتری / تحویل‌گیرنده:</strong> ${escapeHtml(dispatchOrder.contactName)}</p>
    <table>
      <thead>
        <tr><th>ردیف</th><th>شرح پارچه</th><th>رنگ</th><th>بسته‌بندی</th><th>تعداد درخواستی</th><th>اسکن‌شده</th><th>وزن نهایی</th></tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>
    ${rollsHtml}
    ${dispatchOrder.notes ? `<div class="note"><strong>توضیحات کارفرما:</strong> ${escapeHtml(dispatchOrder.notes)}</div>` : ''}
    <div class="note">این برگ صرفاً جهت شمارش، اسکن QR و خروج فیزیکی طاقه/کامپکت در انبار است و فاقد هرگونه نرخ و مبلغ ریالی می‌باشد.</div>
  </div>
</body>
</html>`;
}

/**
 * Dispatch Blind Bijak (بدون فی) to Warehouse Group chat IDs on Telegram & Bale
 */
export async function dispatchBijakToWarehouseBots(
  config: BotBackupConfig | undefined,
  dispatchOrder: DispatchOrder,
  companyName: string
): Promise<BotSendResult[]> {
  const results: BotSendResult[] = [];
  if (!config) return results;

  const caption = buildBlindBijakText(dispatchOrder, companyName);
  const htmlDoc = buildBlindBijakHtml(dispatchOrder, companyName);
  const fileName = `bijak_no_price_${dispatchOrder.dispatchNumber}.html`;

  if (config.telegramEnabled && config.telegramBotToken?.trim()) {
    const ids = parseChatIds(config.telegramWarehouseChatIds);
    for (const chatId of ids) {
      const res = await sendDocumentOrMessageToBot({
        platform: 'telegram',
        botToken: config.telegramBotToken,
        chatId,
        caption,
        documentContent: htmlDoc,
        fileName,
        mimeType: 'text/html',
        triggerSource: 'bijak_warehouse_group',
      });
      results.push({ platform: 'telegram', targetChatId: chatId, success: res.success, message: res.message });
    }
  }

  if (config.baleEnabled && config.baleBotToken?.trim()) {
    const ids = parseChatIds(config.baleWarehouseChatIds);
    for (const chatId of ids) {
      const res = await sendDocumentOrMessageToBot({
        platform: 'bale',
        botToken: config.baleBotToken,
        chatId,
        caption,
        documentContent: htmlDoc,
        fileName,
        mimeType: 'text/html',
        triggerSource: 'bijak_warehouse_group',
      });
      results.push({ platform: 'bale', targetChatId: chatId, success: res.success, message: res.message });
    }
  }

  return results;
}

/**
 * Build Final Invoice HTML document (with exact scanned fabric roll weights & QR breakdown)
 */
export function buildFinalInvoiceHtml(
  invoice: Invoice,
  settings: CompanySettings,
  contact?: Contact
): string {
  const currency = settings.currency || 'تومان';
  const rowsHtml = invoice.items
    .map((item, idx) => {
      const rolls = item.fabricDetails?.rolls || [];
      const rollsBadge =
        rolls.length > 0
          ? `<div style="margin-top:6px;font-size:11px;color:#334155;text-align:right;background:#f8fafc;padding:6px;border-radius:6px;">
              <strong>تعداد ${item.fabricDetails?.rollCount || rolls.length} رول/طاقه:</strong>
              ${rolls
                .map(
                  (r) =>
                    `<span style="display:inline-block;margin:2px 4px;padding:2px 6px;background:#e2e8f0;border-radius:4px;">${escapeHtml(r.qrCode)} (${escapeHtml(r.colorName)}): <strong>${Number(r.weightKg).toFixed(2)}kg</strong></span>`
                )
                .join('')}
            </div>`
          : '';

      return `
      <tr>
        <td>${idx + 1}</td>
        <td style="text-align:right;">
          <strong>${escapeHtml(item.productTitle)}</strong>
          ${item.description ? `<div style="font-size:11px;color:#64748b;">${escapeHtml(item.description)}</div>` : ''}
          ${rollsBadge}
        </td>
        <td><strong>${Number(item.quantity).toFixed(2)}</strong> ${escapeHtml(item.unit)}</td>
        <td>${formatNum(item.unitPrice)}</td>
        <td>${formatNum(item.discountAmount)}</td>
        <td>${formatNum(item.taxAmount)}</td>
        <td><strong>${formatNum(item.totalPrice)}</strong></td>
      </tr>`;
    })
    .join('');

  return `<!doctype html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8" />
<title>فاکتور فروش نهایی شماره ${invoice.invoiceNumber}</title>
<style>
  body { font-family: Tahoma, Arial, sans-serif; direction: rtl; padding: 24px; color: #0f172a; background: #fff; }
  .sheet { max-width: 900px; margin: 0 auto; border: 2px solid #0f172a; border-radius: 12px; padding: 22px; }
  .hdr { display: flex; justify-content: space-between; border-bottom: 2px solid #cbd5e1; padding-bottom: 14px; margin-bottom: 16px; }
  .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; background: #f8fafc; padding: 12px; border-radius: 8px; margin-bottom: 16px; font-size: 13px; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th, td { border: 1px solid #cbd5e1; padding: 8px; text-align: center; vertical-align: top; }
  th { background: #0f172a; color: #fff; }
  .totals { margin-top: 16px; margin-right: auto; width: 320px; border: 1px solid #cbd5e1; border-radius: 8px; overflow: hidden; font-size: 13px; }
  .totals div { display: flex; justify-content: space-between; padding: 8px 12px; border-bottom: 1px solid #e2e8f0; }
  .totals .grand { background: #0f172a; color: #fff; font-weight: bold; font-size: 15px; border-bottom: none; }
</style>
</head>
<body>
  <div class="sheet">
    <div class="hdr">
      <div>
        <h2 style="margin:0;">${escapeHtml(settings.companyName || 'حسابداری مِه')}</h2>
        <div style="font-size:12px;color:#475569;margin-top:4px;">${escapeHtml(settings.tagline || '')} | تلفن: ${escapeHtml(settings.phone || settings.mobile || '-')}</div>
      </div>
      <div style="text-align:left;">
        <div style="font-weight:bold;font-size:16px;">فاکتور فروش نهایی</div>
        <div style="font-size:13px;margin-top:4px;">شماره فاکتور: <strong>#${invoice.invoiceNumber}</strong></div>
        <div style="font-size:12px;color:#475569;">تاریخ: ${escapeHtml(invoice.date)}${invoice.dispatchNumber ? ` | عطف بیجک #${invoice.dispatchNumber}` : ''}</div>
      </div>
    </div>
    <div class="meta">
      <div><strong>خریدار:</strong> ${escapeHtml(invoice.contactName)}</div>
      <div><strong>تلفن:</strong> ${escapeHtml(invoice.contactPhone || contact?.mobile || contact?.phone || '-')}</div>
      <div style="grid-column:span 2;"><strong>نشانی:</strong> ${escapeHtml(invoice.contactAddress || contact?.address || '-')}</div>
    </div>
    <table>
      <thead>
        <tr>
          <th>#</th>
          <th>شرح کالا / جزئیات طاقه و وزن</th>
          <th>مقدار / وزن</th>
          <th>فی (${currency})</th>
          <th>تخفیف</th>
          <th>مالیات</th>
          <th>جمع کل (${currency})</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>
    <div class="totals">
      <div><span>جمع ناخالص:</span><span>${formatNum(invoice.subTotal)} ${currency}</span></div>
      <div><span>تخفیف:</span><span>${formatNum(invoice.totalItemsDiscount + invoice.totalInvoiceDiscount)} ${currency}</span></div>
      <div><span>مالیات و عوارض:</span><span>${formatNum(invoice.totalTax)} ${currency}</span></div>
      <div class="grand"><span>مبلغ قابل پرداخت:</span><span>${formatNum(invoice.grandTotal)} ${currency}</span></div>
    </div>
    ${settings.invoiceFooterNote ? `<p style="margin-top:16px;font-size:12px;color:#475569;text-align:center;">${escapeHtml(settings.invoiceFooterNote)}</p>` : ''}
  </div>
</body>
</html>`;
}

export function buildFinalInvoiceBotCaption(invoice: Invoice, settings: CompanySettings): string {
  const currency = settings.currency || 'تومان';
  const itemsText = invoice.items
    .map((it) => {
      const rollInfo = it.fabricDetails?.rollCount ? ` (${it.fabricDetails.rollCount} طاقه/رول)` : '';
      return `• ${it.productTitle}${rollInfo}: ${Number(it.quantity).toFixed(2)} ${it.unit} × ${formatNum(it.unitPrice)} = ${formatNum(it.totalPrice)} ${currency}`;
    })
    .join('\n');

  return (
    `🧾 فاکتور فروش نهایی #${invoice.invoiceNumber}\n` +
    `🏢 ${settings.companyName || 'حسابداری مِه'}\n` +
    `👤 مشتری گرامی: ${invoice.contactName}\n` +
    `📅 تاریخ: ${invoice.date}` +
    `${invoice.dispatchNumber ? ` | بیجک انبار #${invoice.dispatchNumber}` : ''}\n` +
    `────────────────────\n` +
    `${itemsText}\n` +
    `────────────────────\n` +
    `💰 جمع کل قابل پرداخت: ${formatNum(invoice.grandTotal)} ${currency}\n` +
    `📎 فایل کامل فاکتور و جزئیات طاقه‌ها پیوست شده است.`
  );
}

/**
 * Send final official invoice HTML document + summary to Customer Telegram/Bale chat IDs
 */
export async function dispatchFinalInvoiceToCustomerBots(
  config: BotBackupConfig | undefined,
  invoice: Invoice,
  contact: Contact | undefined,
  settings: CompanySettings
): Promise<BotSendResult[]> {
  const results: BotSendResult[] = [];
  if (!config || !contact) return results;

  const caption = buildFinalInvoiceBotCaption(invoice, settings);
  const htmlDoc = buildFinalInvoiceHtml(invoice, settings, contact);
  const fileName = `invoice_${invoice.invoiceNumber}.html`;

  if (config.telegramEnabled && config.telegramBotToken?.trim() && contact.telegramChatId?.trim()) {
    const tgIds = parseChatIds(contact.telegramChatId);
    for (const chatId of tgIds) {
      const res = await sendDocumentOrMessageToBot({
        platform: 'telegram',
        botToken: config.telegramBotToken,
        chatId,
        caption,
        documentContent: htmlDoc,
        fileName,
        mimeType: 'text/html',
        triggerSource: 'customer_final_invoice',
      });
      results.push({ platform: 'telegram', targetChatId: chatId, success: res.success, message: res.message });
    }
  }

  if (config.baleEnabled && config.baleBotToken?.trim() && contact.baleChatId?.trim()) {
    const baleIds = parseChatIds(contact.baleChatId);
    for (const chatId of baleIds) {
      const res = await sendDocumentOrMessageToBot({
        platform: 'bale',
        botToken: config.baleBotToken,
        chatId,
        caption,
        documentContent: htmlDoc,
        fileName,
        mimeType: 'text/html',
        triggerSource: 'customer_final_invoice',
      });
      results.push({ platform: 'bale', targetChatId: chatId, success: res.success, message: res.message });
    }
  }

  return results;
}

/**
 * Build formatted Persian cheque due-date reminder caption for Telegram & Bale bots
 */
export function buildChequeDueAlertCaption(
  cheque: ChequeRecord,
  alert: ChequeDueAlertInfo,
  companyName: string,
  currency: string = 'تومان'
): string {
  const isReceive = cheque.type === 'receive';
  const stageBadge =
    alert.stageKey === 'overdue'
      ? '🚨 اخطار سررسید گذشته چک'
      : alert.stageKey === 'stage3'
      ? '🔴 هشدار مرحله ۳ (فوری / روز سررسید)'
      : alert.stageKey === 'stage2'
      ? '🟠 هشدار مرحله ۲ (نزدیک به سررسید)'
      : '🟡 هشدار مرحله ۱ (اطلاع‌رسانی اولیه)';

  const sayadFormatted = formatSayadId(cheque.sayadId || cheque.sayadNumber);
  const statusLabel = getChequeStatusLabel(cheque.status, cheque.type);

  return (
    `${stageBadge}\n` +
    `🏢 ${companyName || 'حسابداری مِه'}\n` +
    `────────────────────\n` +
    `📌 نوع چک: ${isReceive ? 'چک دریافتی از مشتری' : 'چک صادره کارفرما (پرداختی)'}\n` +
    `👤 طرف‌حساب: ${cheque.contactName}\n` +
    `🏦 بانک: ${cheque.bankName}${cheque.branchName ? ` (${cheque.branchName})` : ''}\n` +
    `${cheque.backNumber ? `🏷 پشت‌نمره: ${cheque.backNumber}\n` : ''}` +
    `🔢 شماره چک: ${cheque.chequeNumber}\n` +
    `${sayadFormatted ? `🪪 شماره صیاد: ${sayadFormatted}\n` : ''}` +
    `💰 مبلغ: ${formatNum(cheque.amount)} ${currency}\n` +
    `📅 تاریخ سررسید: ${cheque.dueDate} (${alert.countdownText})\n` +
    `📂 وضعیت فعلی: ${statusLabel}\n` +
    `${cheque.depositedBankTitle ? `🏛 خوابانده شده در: ${cheque.depositedBankTitle}\n` : ''}` +
    `────────────────────\n` +
    `${
      isReceive
        ? '✅ لطفاً جهت پیگیری و وصول به موقع چک اقدام فرمایید.'
        : '⚠️ لطفاً جهت تامین موجودی حساب و پاس شدن به موقع چک اقدام فرمایید.'
    }`
  );
}

/**
 * Dispatch a cheque due-date reminder alert to all configured Telegram & Bale admin chat IDs
 */
export async function dispatchChequeDueAlertToBots(
  config: BotBackupConfig | undefined,
  cheque: ChequeRecord,
  alert: ChequeDueAlertInfo,
  companyName: string,
  currency: string = 'تومان'
): Promise<BotSendResult[]> {
  const results: BotSendResult[] = [];
  if (!config) return results;

  const caption = buildChequeDueAlertCaption(cheque, alert, companyName, currency);

  if (config.telegramEnabled && config.telegramBotToken?.trim() && config.telegramAdminChatIds?.trim()) {
    const tgIds = parseChatIds(config.telegramAdminChatIds);
    for (const chatId of tgIds) {
      const res = await sendDocumentOrMessageToBot({
        platform: 'telegram',
        botToken: config.telegramBotToken,
        chatId,
        caption,
        triggerSource: `cheque_due_${alert.stageKey}`,
      });
      results.push({ platform: 'telegram', targetChatId: chatId, success: res.success, message: res.message });
    }
  }

  if (config.baleEnabled && config.baleBotToken?.trim() && config.baleAdminChatIds?.trim()) {
    const baleIds = parseChatIds(config.baleAdminChatIds);
    for (const chatId of baleIds) {
      const res = await sendDocumentOrMessageToBot({
        platform: 'bale',
        botToken: config.baleBotToken,
        chatId,
        caption,
        triggerSource: `cheque_due_${alert.stageKey}`,
      });
      results.push({ platform: 'bale', targetChatId: chatId, success: res.success, message: res.message });
    }
  }

  return results;
}

export interface DebtorsCreditorsBotRow {
  name: string;
  companyName?: string;
  phone?: string;
  balance: number; // positive = بدهکار (owes us), negative = بستانکار (we owe them)
  totalDebit: number;
  totalCredit: number;
}

/**
 * Send Debtors & Creditors report (combined, debtors-only, or creditors-only) to Telegram & Bale admin bots
 */
export async function dispatchDebtorsCreditorsToBots(
  config: BotBackupConfig | undefined,
  params: {
    mode: 'combined' | 'debtors' | 'creditors';
    rows: DebtorsCreditorsBotRow[];
    totalDebtors: number;
    totalCreditors: number;
    companyName: string;
    currency: string;
    dateStr: string;
  }
): Promise<BotSendResult[]> {
  const results: BotSendResult[] = [];
  if (!config) return results;

  const modeTitle =
    params.mode === 'debtors'
      ? 'لیست بدهکاران (مطالبات از مشتریان)'
      : params.mode === 'creditors'
      ? 'لیست بستانکاران (بدهی به اشخاص/تامین‌کنندگان)'
      : 'لیست کامل بدهکاران و بستانکاران (از بیشترین بدهکار تا بیشترین بستانکار)';

  const topLines = params.rows
    .slice(0, 25)
    .map((r, i) => {
      const signLabel = r.balance > 0 ? 'بدهکار' : r.balance < 0 ? 'بستانکار' : 'تسویه';
      const icon = r.balance > 0 ? '🟢' : r.balance < 0 ? '🔴' : '⚪';
      return `${i + 1}. ${icon} ${r.name}: ${formatNum(Math.abs(r.balance))} ${params.currency} (${signLabel})`;
    })
    .join('\n');

  const caption =
    `📊 ${modeTitle}\n` +
    `🏢 ${params.companyName || 'حسابداری مِه'}\n` +
    `📅 تاریخ: ${params.dateStr}\n` +
    `────────────────────\n` +
    `🟢 جمع کل بدهکاران (مطالبات ما): ${formatNum(params.totalDebtors)} ${params.currency}\n` +
    `🔴 جمع کل بستانکاران (بدهی ما): ${formatNum(params.totalCreditors)} ${params.currency}\n` +
    `📌 تراز خالص حساب اشخاص: ${formatNum(Math.abs(params.totalDebtors - params.totalCreditors))} ${params.currency} (${
      params.totalDebtors >= params.totalCreditors ? 'مطالبه خالص' : 'بدهی خالص'
    })\n` +
    `────────────────────\n` +
    `${topLines || 'رکوردی با مانده غیرصفر یافت نشد.'}` +
    `${params.rows.length > 25 ? `\n... و ${params.rows.length - 25} نفر دیگر در فایل پیوست` : ''}`;

  const tableRowsHtml = params.rows
    .map((r, idx) => {
      const label = r.balance > 0 ? 'بدهکار' : r.balance < 0 ? 'بستانکار' : 'تسویه';
      const color = r.balance > 0 ? '#0F5C52' : r.balance < 0 ? '#B91C1C' : '#64748b';
      return `<tr>
        <td>${idx + 1}</td>
        <td><strong>${escapeHtml(r.name)}</strong>${r.companyName ? `<br><small>${escapeHtml(r.companyName)}</small>` : ''}</td>
        <td>${escapeHtml(r.phone || '-')}</td>
        <td style="text-align:left;font-family:monospace">${formatNum(r.totalDebit)}</td>
        <td style="text-align:left;font-family:monospace">${formatNum(r.totalCredit)}</td>
        <td style="text-align:left;font-family:monospace;font-weight:bold;color:${color}">${formatNum(Math.abs(r.balance))}</td>
        <td style="font-weight:bold;color:${color}">${label}</td>
      </tr>`;
    })
    .join('');

  const htmlDoc = `<!doctype html><html lang="fa" dir="rtl"><head><meta charset="UTF-8"><title>${escapeHtml(modeTitle)}</title>
    <style>body{font-family:Tahoma,sans-serif;padding:20px;color:#171717;background:#fff}h2{margin:0 0 6px}table{width:100%;border-collapse:collapse;margin-top:14px;font-size:12px}th,td{border:1px solid #d4d4ce;padding:7px 8px;text-align:right}th{background:#f4f4f0}</style>
    </head><body>
    <h2>${escapeHtml(modeTitle)}</h2>
    <div>${escapeHtml(params.companyName)} — تاریخ: ${escapeHtml(params.dateStr)}</div>
    <p>جمع بدهکاران: <strong>${formatNum(params.totalDebtors)} ${escapeHtml(params.currency)}</strong> | جمع بستانکاران: <strong>${formatNum(params.totalCreditors)} ${escapeHtml(params.currency)}</strong></p>
    <table><thead><tr><th>ردیف</th><th>نام شخص / فروشگاه</th><th>تماس</th><th>جمع بدهکار</th><th>جمع بستانکار</th><th>مانده (${escapeHtml(params.currency)})</th><th>وضعیت</th></tr></thead>
    <tbody>${tableRowsHtml}</tbody></table></body></html>`;

  const fileName = `debtors_creditors_${params.mode}_${params.dateStr.replace(/\//g, '-')}.html`;

  if (config.telegramEnabled && config.telegramBotToken?.trim() && config.telegramAdminChatIds?.trim()) {
    for (const chatId of parseChatIds(config.telegramAdminChatIds)) {
      const res = await sendDocumentOrMessageToBot({
        platform: 'telegram',
        botToken: config.telegramBotToken,
        chatId,
        caption,
        documentContent: htmlDoc,
        fileName,
        mimeType: 'text/html',
        triggerSource: `debtors_creditors_${params.mode}`,
      });
      results.push({ platform: 'telegram', targetChatId: chatId, success: res.success, message: res.message });
    }
  }

  if (config.baleEnabled && config.baleBotToken?.trim() && config.baleAdminChatIds?.trim()) {
    for (const chatId of parseChatIds(config.baleAdminChatIds)) {
      const res = await sendDocumentOrMessageToBot({
        platform: 'bale',
        botToken: config.baleBotToken,
        chatId,
        caption,
        documentContent: htmlDoc,
        fileName,
        mimeType: 'text/html',
        triggerSource: `debtors_creditors_${params.mode}`,
      });
      results.push({ platform: 'bale', targetChatId: chatId, success: res.success, message: res.message });
    }
  }

  return results;
}

