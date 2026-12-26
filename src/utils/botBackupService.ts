import { getApiUrl } from './apiConfig';
import { getAuthHeaders } from './authSessionStore';
import {
  BotGroupChannel,
  ChequeRecord,
  CompanySettings,
  Contact,
  DispatchOrder,
  Invoice,
} from '../types/accounting';
import { ChequeDueAlertInfo, formatSayadId, getChequeStatusLabel } from './chequeUtils';
import {
  exportStructuredPdfBase64,
  renderHtmlToPdfBase64,
  renderHtmlToPngBase64,
} from './reportExportUtils';

export type { BotGroupChannel };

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
  warehouseGroups?: BotGroupChannel[];
  autoSendBijakToWarehouseBot?: boolean;
  autoSendFinalizedExitToFactoryBot?: boolean;
  autoSendInvoiceToCustomerBot?: boolean;
  autoSendChequeAlertsToBot?: boolean;
  chequeAlertStages?: [number, number, number];

  // Authorized Report Managers (Debtors / Creditors PDF via Bot)
  telegramReportManagerChatIds?: string;
  baleReportManagerChatIds?: string;

  // Interactive Bot Listener (customer invoice lookup by Tafsili code + manager PDF reports)
  interactiveBotEnabled?: boolean;
  allowCustomerInvoiceLookup?: boolean;
  requireCustomerMobileVerification?: boolean;
}

export interface BotSendResult {
  platform: 'telegram' | 'bale';
  targetChatId: string;
  groupName?: string;
  success: boolean;
  message?: string;
}

function getLocalFontLink(): string {
  try {
    return `${window.location.origin}/fonts/vazirmatn.css`;
  } catch {
    return '/fonts/vazirmatn.css';
  }
}

function resolveWarehouseTargetGroups(
  config: BotBackupConfig,
  purpose: 'dispatch_order' | 'finalized_exit'
): Array<{ platform: 'telegram' | 'bale'; chatId: string; name: string }> {
  const targets: Array<{ platform: 'telegram' | 'bale'; chatId: string; name: string }> = [];
  const seen = new Set<string>();

  const configuredGroups = Array.isArray(config.warehouseGroups) ? config.warehouseGroups : [];
  if (configuredGroups.length > 0) {
    for (const grp of configuredGroups) {
      if (!grp || !grp.enabled) continue;
      if (purpose === 'dispatch_order' && !grp.receiveDispatchOrder) continue;
      if (purpose === 'finalized_exit' && !grp.receiveFinalizedExit) continue;
      if (grp.platform === 'telegram' && !config.telegramEnabled) continue;
      if (grp.platform === 'bale' && !config.baleEnabled) continue;
      const cleanId = String(grp.chatId || '').trim();
      if (!cleanId) continue;
      const key = `${grp.platform}:${cleanId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      targets.push({ platform: grp.platform, chatId: cleanId, name: grp.name || cleanId });
    }
    return targets;
  }

  // Fallback to legacy single-field warehouse chat IDs for backwards compatibility
  if (config.telegramEnabled) {
    for (const chatId of parseChatIds(config.telegramWarehouseChatIds)) {
      const key = `telegram:${chatId}`;
      if (!seen.has(key)) {
        seen.add(key);
        targets.push({ platform: 'telegram', chatId, name: 'گروه انبار تلگرام' });
      }
    }
  }
  if (config.baleEnabled) {
    for (const chatId of parseChatIds(config.baleWarehouseChatIds)) {
      const key = `bale:${chatId}`;
      if (!seen.has(key)) {
        seen.add(key);
        targets.push({ platform: 'bale', chatId, name: 'گروه انبار بله' });
      }
    }
  }
  return targets;
}

function resolveReportManagerChatIds(
  config: BotBackupConfig,
  platform: 'telegram' | 'bale'
): string[] {
  const rawAdmin = platform === 'telegram' ? config.telegramAdminChatIds : config.baleAdminChatIds;
  const rawManagers =
    platform === 'telegram'
      ? config.telegramReportManagerChatIds
      : config.baleReportManagerChatIds;
  return Array.from(new Set([...parseChatIds(rawAdmin), ...parseChatIds(rawManagers)]));
}

/**
 * Cache a browser-rendered crisp Persian PDF on the server so the interactive bot listener
 * can reply immediately with a high-resolution PDF even when no browser tab is open.
 */
export async function uploadCachedBotReportPdf(params: {
  cacheKey: string;
  fileName: string;
  pdfBase64: string;
}): Promise<boolean> {
  if (!params.cacheKey || !params.pdfBase64) return false;
  try {
    const res = await fetch(getApiUrl('/api/bot-report-cache'), {
      method: 'POST',
      headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        cacheKey: params.cacheKey,
        fileName: params.fileName,
        pdfBase64: params.pdfBase64,
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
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
 * Generic photo, PDF/document, or text message sender strictly via authenticated /api/bot-send server proxy.
 * Accepts masked/empty tokens when the server already holds the bot token securely in PostgreSQL.
 */
export async function sendDocumentOrMessageToBot(params: {
  platform: 'telegram' | 'bale';
  botToken?: string;
  chatId: string;
  caption: string;
  documentContent?: string;
  documentBase64?: string;
  imageBase64?: string;
  fileName?: string;
  mimeType?: string;
  triggerSource?: string;
}): Promise<{ success: boolean; message: string }> {
  const cleanToken = String(params.botToken || '').trim();
  const cleanChatId = String(params.chatId || '').trim();
  if (!cleanChatId) {
    return { success: false, message: 'شناسه چت/گروه نامعتبر است.' };
  }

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
        documentBase64: params.documentBase64,
        imageBase64: params.imageBase64,
        fileName: params.fileName,
        mimeType: params.mimeType || (params.imageBase64 ? 'image/png' : params.documentBase64 ? 'application/pdf' : 'text/html'),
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
  const totalReq = dispatchOrder.lines.reduce((s, l) => s + (Number(l.requestedCount) || 0), 0);
  const linesText = dispatchOrder.lines
    .map((ln, idx) => {
      const colorPart = ln.colorName ? ` | رنگ: ${ln.colorName}` : '';
      const whNote = ln.notes ? ` (${ln.notes})` : '';
      return `${idx + 1}. ${ln.productTitle}${colorPart} — ${ln.requestedCount} ${pkgLabel(ln.packageType)}${whNote}`;
    })
    .join('\n');

  const scannedText =
    dispatchOrder.scannedRolls && dispatchOrder.scannedRolls.length > 0
      ? `\n\n📦 اقلام اسکن‌شده و توزین‌شده (${dispatchOrder.scannedRolls.length} عدد):\n` +
        dispatchOrder.scannedRolls
          .map(
            (r, i) =>
              `${i + 1}) ${r.referenceCode ? `${r.referenceCode} | ` : ''}${r.qrCode} | ${r.productTitle} (${r.colorName}) — ${Number(r.weightKg).toFixed(2)} کیلوگرم`
          )
          .join('\n')
      : '';

  return (
    `📋 حواله خروج / دستور خروج انبار (بدون فی)\n` +
    `🏢 ${companyName || 'حسابداری مِه'}\n` +
    `🔢 شماره حواله/بیجک: #${dispatchOrder.dispatchNumber}\n` +
    `📅 تاریخ: ${dispatchOrder.date}\n` +
    `👤 مشتری / گیرنده: ${dispatchOrder.contactName}\n` +
    `📊 جمع کل تعداد درخواستی: ${totalReq} طاقه/واحد\n` +
    `────────────────────\n` +
    `${linesText}${scannedText}` +
    `${dispatchOrder.notes ? `\n📝 توضیحات: ${dispatchOrder.notes}` : ''}\n` +
    `⚠️ این دستور خروج ویژه آماده‌سازی و اسکن بارکد در انبار بوده و کاملاً فاقد فی و مبلغ ریالی است.`
  );
}

/**
 * Build crisp RTL HTML for Blind Bijak (دستور خروج بدون فی) rendered to PNG photo
 */
export function buildBlindBijakHtml(dispatchOrder: DispatchOrder, companyName: string): string {
  const pkgLabel = (t: string) => (t === 'roll' ? 'طاقه' : t === 'compact' ? 'کامپکت' : 'طاقه / کامپکت');
  const totalReq = dispatchOrder.lines.reduce((s, l) => s + (Number(l.requestedCount) || 0), 0);
  const rowsHtml = dispatchOrder.lines
    .map(
      (ln, i) => `
      <tr>
        <td>${i + 1}</td>
        <td style="text-align:right;font-weight:700;">${escapeHtml(ln.productTitle)}</td>
        <td>${escapeHtml(ln.colorName || 'بدون قید رنگ')}</td>
        <td>${pkgLabel(ln.packageType)}</td>
        <td style="font-weight:800;color:#0B463E;">${ln.requestedCount}</td>
        <td>${escapeHtml(ln.notes || '-')}</td>
      </tr>`
    )
    .join('');

  return `<!doctype html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8" />
<link rel="stylesheet" href="${getLocalFontLink()}" />
<title>بیجک انبار بدون فی #${dispatchOrder.dispatchNumber}</title>
<style>
  * { box-sizing: border-box; font-family: 'Vazirmatn', Tahoma, sans-serif; }
  body { margin: 0; padding: 14px; background: #ffffff; color: #171717; direction: rtl; width: 820px; }
  .box { border: 2px solid #0B463E; border-radius: 10px; overflow: hidden; background: #fff; }
  .hdr { background: #0B463E; color: #fff; padding: 14px 18px; display: flex; justify-content: space-between; align-items: center; }
  .hdr h2 { margin: 0; font-size: 16px; font-weight: 800; }
  .hdr-sub { font-size: 11px; color: #DDF0EC; margin-top: 3px; }
  .badge { background: #FEF3C7; color: #92400E; border: 1px solid #F59E0B; padding: 5px 11px; border-radius: 6px; font-size: 11px; font-weight: 700; white-space: nowrap; }
  .content { padding: 14px 18px; }
  .meta { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-bottom: 12px; background: #F4F9F8; border: 1px solid #C6E2DC; border-radius: 8px; padding: 10px 12px; font-size: 12px; }
  .meta-item strong { color: #0B463E; display: block; font-size: 10.5px; margin-bottom: 2px; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; border: 1.5px solid #0F5C52; }
  th, td { border: 1px solid #CBD5E1; padding: 8px; text-align: center; }
  th { background: #0F5C52; color: #fff; font-weight: 700; font-size: 11.5px; }
  tr:nth-child(even) td { background: #F7FAF9; }
  tfoot td { background: #ECF5F3; font-weight: 800; color: #0B463E; border-top: 2px solid #0F5C52; }
  .note { margin-top: 12px; padding: 9px 12px; background: #FFFBEB; border: 1px solid #FDE68A; border-radius: 6px; font-size: 11px; color: #92400E; }
  .foot-line { margin-top: 8px; font-size: 10.5px; color: #5C5C57; text-align: center; }
</style>
</head>
<body>
  <div class="box">
    <div class="hdr">
      <div>
        <h2>${escapeHtml(companyName || 'حسابداری مِه')} — حواله و دستور خروج انبار</h2>
        <div class="hdr-sub">برگه آماده‌سازی و اسکن بارکد طاقه‌ها (بدون قیمت و مبلغ ریالی)</div>
      </div>
      <span class="badge">رسید بدون فی • انبار</span>
    </div>
    <div class="content">
      <div class="meta">
        <div class="meta-item"><strong>شماره حواله / بیجک</strong>#${dispatchOrder.dispatchNumber}</div>
        <div class="meta-item"><strong>تاریخ صدور</strong>${escapeHtml(dispatchOrder.date)}</div>
        <div class="meta-item"><strong>مشتری / تحویل‌گیرنده</strong>${escapeHtml(dispatchOrder.contactName)}</div>
      </div>
      <table>
        <thead>
          <tr>
            <th style="width:44px;">ردیف</th>
            <th>شرح پارچه / کالا</th>
            <th style="width:120px;">رنگ</th>
            <th style="width:100px;">بسته‌بندی</th>
            <th style="width:100px;">تعداد درخواستی</th>
            <th style="width:150px;">توضیحات انبار</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
        <tfoot>
          <tr>
            <td colspan="4" style="text-align:right;padding-right:12px;">جمع کل تعداد درخواستی:</td>
            <td>${totalReq}</td>
            <td>-</td>
          </tr>
        </tfoot>
      </table>
      ${dispatchOrder.notes ? `<div class="note"><strong>توضیحات کارفرما:</strong> ${escapeHtml(dispatchOrder.notes)}</div>` : ''}
      <div class="foot-line">این برگ صرفاً جهت شمارش، اسکن بارکد/QR و خروج فیزیکی کالا از انبار است و هیچ‌گونه فی یا مبلغی ندارد.</div>
    </div>
  </div>
</body>
</html>`;
}

/**
 * Dispatch Blind Bijak (دستور خروج بدون فی) as a crisp PNG image + full caption
 * to all enabled warehouse groups marked receiveDispatchOrder.
 */
export async function dispatchBijakToWarehouseBots(
  config: BotBackupConfig | undefined,
  dispatchOrder: DispatchOrder,
  companyName: string
): Promise<BotSendResult[]> {
  const results: BotSendResult[] = [];
  if (!config) return results;

  const targets = resolveWarehouseTargetGroups(config, 'dispatch_order');
  if (targets.length === 0) return results;

  const caption = buildBlindBijakText(dispatchOrder, companyName);
  const htmlDoc = buildBlindBijakHtml(dispatchOrder, companyName);

  let imageBase64: string | undefined;
  try {
    imageBase64 = await renderHtmlToPngBase64(htmlDoc, 820);
  } catch {
    imageBase64 = undefined;
  }

  for (const target of targets) {
    const token = target.platform === 'bale' ? config.baleBotToken : config.telegramBotToken;
    const res = await sendDocumentOrMessageToBot({
      platform: target.platform,
      botToken: token,
      chatId: target.chatId,
      caption,
      imageBase64,
      documentContent: imageBase64 ? undefined : htmlDoc,
      fileName: imageBase64
        ? `dispatch_order_${dispatchOrder.dispatchNumber}.png`
        : `bijak_no_price_${dispatchOrder.dispatchNumber}.html`,
      mimeType: imageBase64 ? 'image/png' : 'text/html',
      triggerSource: 'bijak_warehouse_group',
    });
    results.push({
      platform: target.platform,
      targetChatId: target.chatId,
      groupName: target.name,
      success: res.success,
      message: res.message,
    });
  }

  return results;
}

/**
 * Build Finalized Factory Exit (وزن خروجی نهایی‌شده با بارکد — بدون فی) caption.
 * STRICTLY NO UNIT PRICE OR MONETARY TOTALS.
 */
export function buildFinalizedExitNoPriceText(
  dispatchOrder: DispatchOrder,
  companyName: string
): string {
  const rolls = dispatchOrder.scannedRolls || [];
  const totalNet = rolls.reduce((s, r) => s + (Number(r.weightKg) || 0), 0);
  const hasGross = rolls.some((r) => Number(r.grossWeightKg) > 0);
  const totalGross = rolls.reduce((s, r) => s + (Number(r.grossWeightKg) || Number(r.weightKg) || 0), 0);
  const totalTare = rolls.reduce((s, r) => s + (Number(r.tareWeightKg) || 0), 0);

  const summaryByLine = dispatchOrder.lines
    .filter((ln) => ln.actualCount > 0 || ln.actualWeightKg > 0)
    .map((ln, idx) => {
      const colorPart = ln.colorName ? ` | رنگ: ${ln.colorName}` : '';
      return `${idx + 1}. ${ln.productTitle}${colorPart}: ${ln.actualCount} طاقه — وزن خالص: ${Number(ln.actualWeightKg).toFixed(2)} کیلوگرم`;
    })
    .join('\n');

  const rollLines = rolls
    .map((r, i) => {
      const refPart = r.referenceCode ? `کد ارجاع: ${r.referenceCode} | ` : '';
      const tarePart =
        Number(r.grossWeightKg) > 0
          ? ` (ناخالص ${Number(r.grossWeightKg).toFixed(2)} / کسورات ${Number(r.tareWeightKg || 0).toFixed(2)})`
          : '';
      return `${i + 1}) ${refPart}${r.qrCode} | ${r.productTitle} (${r.colorName}) — خالص: ${Number(r.weightKg).toFixed(2)} kg${tarePart}`;
    })
    .join('\n');

  return (
    `✅ گزارش نهایی خروج کالا از کارخانه / انبار (با بارکد و بدون فی)\n` +
    `🏢 ${companyName || 'حسابداری مِه'}\n` +
    `🔢 شماره حواله/بیجک: #${dispatchOrder.dispatchNumber}\n` +
    `📅 تاریخ: ${dispatchOrder.date}${dispatchOrder.warehouseFinalizedAt ? ` | ساعت نهایی‌سازی: ${dispatchOrder.warehouseFinalizedAt}` : ''}\n` +
    `👤 مشتری / تحویل‌گیرنده: ${dispatchOrder.contactName}\n` +
    `👷 انباردار ثبت‌کننده: ${dispatchOrder.warehouseClerkName || 'انباردار'}\n` +
    `────────────────────\n` +
    `📦 تعداد کل طاقه/کامپکت خروجی: ${rolls.length} عدد\n` +
    `⚖️ جمع وزن خالص نهایی: ${totalNet.toFixed(2)} کیلوگرم\n` +
    `${hasGross ? `⚖️ جمع ناخالص: ${totalGross.toFixed(2)} kg | جمع کسورات (چوب/لوله/نایلون): ${totalTare.toFixed(2)} kg\n` : ''}` +
    `────────────────────\n` +
    `${summaryByLine ? `${summaryByLine}\n────────────────────\n` : ''}` +
    `🏷 ریز بارکدها و وزن هر طاقه:\n${rollLines}` +
    `${dispatchOrder.warehouseNotes ? `\n📝 یادداشت انبار: ${dispatchOrder.warehouseNotes}` : ''}\n` +
    `🔒 تایید نهایی وزن و خروج فیزیکی (فاقد هرگونه فی و مبلغ ریالی)`
  );
}

/**
 * Build crisp RTL HTML for Finalized Factory Exit Sheet (وزن نهایی با بارکد — بدون فی)
 */
export function buildFinalizedExitNoPriceHtml(
  dispatchOrder: DispatchOrder,
  companyName: string
): string {
  const pkgLabel = (t: string) => (t === 'roll' ? 'طاقه' : t === 'compact' ? 'کامپکت' : 'طاقه / کامپکت');
  const rolls = dispatchOrder.scannedRolls || [];
  const totalNet = rolls.reduce((s, r) => s + (Number(r.weightKg) || 0), 0);
  const hasGross = rolls.some((r) => Number(r.grossWeightKg) > 0);
  const totalGross = rolls.reduce((s, r) => s + (Number(r.grossWeightKg) || Number(r.weightKg) || 0), 0);
  const totalTare = rolls.reduce((s, r) => s + (Number(r.tareWeightKg) || 0), 0);

  const rollsHtml = rolls
    .map(
      (r, idx) => `
      <tr>
        <td>${idx + 1}</td>
        <td dir="ltr" style="font-family:monospace;font-size:10.5px;font-weight:700;">${escapeHtml(r.referenceCode || r.qrCode)}</td>
        <td dir="ltr" style="font-family:monospace;font-size:10px;color:#475569;">${escapeHtml(r.qrCode)}</td>
        <td style="text-align:right;font-weight:700;">${escapeHtml(r.productTitle)}</td>
        <td>${escapeHtml(r.colorName || '-')}</td>
        <td>${pkgLabel(r.packageType)}</td>
        ${
          hasGross
            ? `<td>${Number(r.grossWeightKg) > 0 ? Number(r.grossWeightKg).toFixed(2) : '-'}</td>
               <td>${Number(r.tareWeightKg) > 0 ? Number(r.tareWeightKg).toFixed(2) : '-'}</td>`
            : ''
        }
        <td style="font-weight:800;color:#0F5C52;background:#ECF5F3;">${Number(r.weightKg).toFixed(2)}</td>
        <td style="font-size:10.5px;">${escapeHtml(r.warehousePath || '-')}</td>
      </tr>`
    )
    .join('');

  return `<!doctype html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8" />
<link rel="stylesheet" href="${getLocalFontLink()}" />
<title>وزن خروجی نهایی حواله #${dispatchOrder.dispatchNumber}</title>
<style>
  * { box-sizing: border-box; font-family: 'Vazirmatn', Tahoma, sans-serif; }
  body { margin: 0; padding: 14px; background: #ffffff; color: #171717; direction: rtl; width: 900px; }
  .box { border: 2px solid #0F5C52; border-radius: 10px; overflow: hidden; background: #fff; }
  .hdr { background: linear-gradient(135deg, #0B463E 0%, #0F5C52 100%); color: #fff; padding: 14px 18px; display: flex; justify-content: space-between; align-items: center; }
  .hdr h2 { margin: 0; font-size: 16px; font-weight: 800; }
  .hdr-sub { font-size: 11px; color: #DDF0EC; margin-top: 3px; }
  .badge { background: #ECFDF5; color: #065F46; border: 1px solid #10B981; padding: 5px 11px; border-radius: 6px; font-size: 11px; font-weight: 700; white-space: nowrap; }
  .content { padding: 14px 18px; }
  .meta { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 10px; background: #FBFBF9; border: 1px solid #D4DCD9; border-radius: 8px; padding: 9px 12px; font-size: 11.5px; }
  .meta-item strong { color: #0B463E; display: block; font-size: 10px; margin-bottom: 2px; }
  .kpi { display: grid; grid-template-columns: repeat(${hasGross ? 4 : 2}, 1fr); gap: 8px; margin-bottom: 12px; }
  .kpi-card { background: #ECF5F3; border: 1px solid #B8D9D2; border-radius: 8px; padding: 8px 10px; text-align: center; }
  .kpi-label { font-size: 10.5px; color: #0B463E; font-weight: 600; }
  .kpi-val { font-size: 15px; font-weight: 800; color: #0B463E; margin-top: 2px; }
  table { width: 100%; border-collapse: collapse; font-size: 11px; border: 1.5px solid #0F5C52; }
  th, td { border: 1px solid #CBD5E1; padding: 6px 5px; text-align: center; vertical-align: middle; }
  th { background: #0B463E; color: #fff; font-weight: 700; font-size: 10.5px; }
  tr:nth-child(even) td { background: #F7FAF9; }
  tfoot td { background: #ECF5F3; font-weight: 800; color: #0B463E; border-top: 2px solid #0F5C52; }
  .note { margin-top: 10px; padding: 8px 11px; background: #F8FAFC; border: 1px solid #CBD5E1; border-radius: 6px; font-size: 11px; color: #334155; }
  .foot-line { margin-top: 8px; font-size: 10px; color: #5C5C57; text-align: center; }
</style>
</head>
<body>
  <div class="box">
    <div class="hdr">
      <div>
        <h2>${escapeHtml(companyName || 'حسابداری مِه')} — برگه خروج نهایی با بارکد</h2>
        <div class="hdr-sub">گزارش رسمی وزن خروجی از کارخانه / انبار (تایید شده با اسکن بارکد • بدون فی)</div>
      </div>
      <span class="badge">نهایی شده • بدون فی</span>
    </div>
    <div class="content">
      <div class="meta">
        <div class="meta-item"><strong>شماره حواله</strong>#${dispatchOrder.dispatchNumber}</div>
        <div class="meta-item"><strong>تاریخ / ساعت خروج</strong>${escapeHtml(dispatchOrder.date)}${dispatchOrder.warehouseFinalizedAt ? ` • ${escapeHtml(dispatchOrder.warehouseFinalizedAt)}` : ''}</div>
        <div class="meta-item"><strong>مشتری / تحویل‌گیرنده</strong>${escapeHtml(dispatchOrder.contactName)}</div>
        <div class="meta-item"><strong>انباردار تاییدکننده</strong>${escapeHtml(dispatchOrder.warehouseClerkName || 'انباردار')}</div>
      </div>
      <div class="kpi">
        <div class="kpi-card">
          <div class="kpi-label">تعداد کل طاقه/کامپکت</div>
          <div class="kpi-val">${rolls.length} عدد</div>
        </div>
        ${
          hasGross
            ? `<div class="kpi-card">
                 <div class="kpi-label">جمع وزن ناخالص</div>
                 <div class="kpi-val">${totalGross.toFixed(2)} kg</div>
               </div>
               <div class="kpi-card">
                 <div class="kpi-label">جمع کسورات (چوب/لوله/نایلون)</div>
                 <div class="kpi-val">${totalTare.toFixed(2)} kg</div>
               </div>`
            : ''
        }
        <div class="kpi-card">
          <div class="kpi-label">جمع وزن خالص نهایی</div>
          <div class="kpi-val">${totalNet.toFixed(2)} kg</div>
        </div>
      </div>
      <table>
        <thead>
          <tr>
            <th style="width:32px;">#</th>
            <th>کد ارجاع</th>
            <th>بارکد QR</th>
            <th>شرح پارچه</th>
            <th>رنگ</th>
            <th>نوع</th>
            ${hasGross ? '<th>ناخالص</th><th>کسورات</th>' : ''}
            <th>وزن خالص (kg)</th>
            <th>انبار</th>
          </tr>
        </thead>
        <tbody>${rollsHtml}</tbody>
        <tfoot>
          <tr>
            <td colspan="6" style="text-align:right;padding-right:10px;">جمع کل خروجی تاییدشده (${rolls.length} طاقه):</td>
            ${hasGross ? `<td>${totalGross.toFixed(2)}</td><td>${totalTare.toFixed(2)}</td>` : ''}
            <td>${totalNet.toFixed(2)} kg</td>
            <td>-</td>
          </tr>
        </tfoot>
      </table>
      ${dispatchOrder.warehouseNotes ? `<div class="note"><strong>یادداشت انباردار:</strong> ${escapeHtml(dispatchOrder.warehouseNotes)}</div>` : ''}
      <div class="foot-line">این سند جهت کنترل خروج در درب کارخانه و تایید وزن خالص با بارکد صادر شده و فاقد هرگونه فی و مبلغ ریالی است.</div>
    </div>
  </div>
</body>
</html>`;
}

/**
 * Dispatch Finalized Barcode Exit (وزن خروجی نهایی‌شده بدون فی) as crisp PNG image + full caption
 * to all enabled groups marked receiveFinalizedExit (گروه خروج از کارخانه / گروه‌ها).
 */
export async function dispatchFinalizedExitToFactoryBots(
  config: BotBackupConfig | undefined,
  dispatchOrder: DispatchOrder,
  companyName: string
): Promise<BotSendResult[]> {
  const results: BotSendResult[] = [];
  if (!config) return results;

  const targets = resolveWarehouseTargetGroups(config, 'finalized_exit');
  if (targets.length === 0) return results;

  const caption = buildFinalizedExitNoPriceText(dispatchOrder, companyName);
  const htmlDoc = buildFinalizedExitNoPriceHtml(dispatchOrder, companyName);

  let imageBase64: string | undefined;
  try {
    imageBase64 = await renderHtmlToPngBase64(htmlDoc, 900);
  } catch {
    imageBase64 = undefined;
  }

  for (const target of targets) {
    const token = target.platform === 'bale' ? config.baleBotToken : config.telegramBotToken;
    const res = await sendDocumentOrMessageToBot({
      platform: target.platform,
      botToken: token,
      chatId: target.chatId,
      caption,
      imageBase64,
      documentContent: imageBase64 ? undefined : htmlDoc,
      fileName: imageBase64
        ? `factory_exit_${dispatchOrder.dispatchNumber}.png`
        : `factory_exit_${dispatchOrder.dispatchNumber}.html`,
      mimeType: imageBase64 ? 'image/png' : 'text/html',
      triggerSource: 'factory_finalized_exit',
    });
    results.push({
      platform: target.platform,
      targetChatId: target.chatId,
      groupName: target.name,
      success: res.success,
      message: res.message,
    });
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
<link rel="stylesheet" href="${getLocalFontLink()}" />
<title>فاکتور فروش نهایی شماره ${invoice.invoiceNumber}</title>
<style>
  * { box-sizing: border-box; font-family: 'Vazirmatn', Tahoma, sans-serif; }
  body { margin: 0; direction: rtl; padding: 14px; color: #171717; background: #fff; width: 794px; }
  .sheet { border: 2px solid #0B463E; border-radius: 10px; overflow: hidden; }
  .hdr { background: #0B463E; color: #fff; display: flex; justify-content: space-between; padding: 14px 18px; }
  .body-pad { padding: 14px 18px; }
  .meta { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 8px; background: #F4F9F8; border: 1px solid #C6E2DC; padding: 10px 12px; border-radius: 8px; margin-bottom: 12px; font-size: 11.5px; }
  table { width: 100%; border-collapse: collapse; font-size: 11px; border: 1.5px solid #0F5C52; }
  th, td { border: 1px solid #CBD5E1; padding: 7px 6px; text-align: center; vertical-align: middle; }
  th { background: #0F5C52; color: #fff; font-weight: 700; }
  tr:nth-child(even) td { background: #F7FAF9; }
  .totals { margin-top: 12px; margin-right: auto; width: 300px; border: 1.5px solid #0B463E; border-radius: 8px; overflow: hidden; font-size: 11.5px; }
  .totals div { display: flex; justify-content: space-between; padding: 7px 12px; border-bottom: 1px solid #E2E8E5; }
  .totals .grand { background: #0B463E; color: #fff; font-weight: 800; font-size: 13px; border-bottom: none; }
</style>
</head>
<body>
  <div class="sheet">
    <div class="hdr">
      <div>
        <h2 style="margin:0;font-size:16px;">${escapeHtml(settings.companyName || 'حسابداری مِه')}</h2>
        <div style="font-size:11px;color:#DDF0EC;margin-top:3px;">${escapeHtml(settings.tagline || '')} | تلفن: ${escapeHtml(settings.phone || settings.mobile || '-')}</div>
      </div>
      <div style="text-align:left;">
        <div style="font-weight:800;font-size:15px;">فاکتور فروش نهایی</div>
        <div style="font-size:11.5px;margin-top:3px;">شماره فاکتور: <strong>#${invoice.invoiceNumber}</strong></div>
        <div style="font-size:10.5px;color:#DDF0EC;">تاریخ: ${escapeHtml(invoice.date)}${invoice.dispatchNumber ? ` | بیجک #${invoice.dispatchNumber}` : ''}</div>
      </div>
    </div>
    <div class="body-pad">
    <div class="meta">
      <div><strong>خریدار:</strong> ${escapeHtml(invoice.contactName)}</div>
      <div><strong>کد تفصیلی:</strong> ${escapeHtml(contact?.code || '-')}</div>
      <div><strong>تلفن:</strong> ${escapeHtml(invoice.contactPhone || contact?.mobile || contact?.phone || '-')}</div>
      <div style="grid-column:span 3;"><strong>نشانی:</strong> ${escapeHtml(invoice.contactAddress || contact?.address || '-')}</div>
    </div>
    <table>
      <thead>
        <tr>
          <th style="width:32px;">#</th>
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
    ${settings.invoiceFooterNote ? `<p style="margin-top:12px;font-size:11px;color:#475569;text-align:center;">${escapeHtml(settings.invoiceFooterNote)}</p>` : ''}
    </div>
  </div>
</body>
</html>`;
}

export function buildFinalInvoiceBotCaption(
  invoice: Invoice,
  settings: CompanySettings,
  contactCode?: string
): string {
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
    `👤 مشتری گرامی: ${invoice.contactName}${contactCode ? ` (کد تفصیلی: ${contactCode})` : ''}\n` +
    `📅 تاریخ: ${invoice.date}` +
    `${invoice.dispatchNumber ? ` | بیجک انبار #${invoice.dispatchNumber}` : ''}\n` +
    `────────────────────\n` +
    `${itemsText}\n` +
    `────────────────────\n` +
    `💰 جمع کل قابل پرداخت: ${formatNum(invoice.grandTotal)} ${currency}\n` +
    `📎 فایل PDF رسمی فاکتور و جزئیات طاقه‌ها پیوست شده است.`
  );
}

/**
 * Send final official invoice PDF document + summary to Customer Telegram/Bale chat IDs
 * and cache the PDF on the server for instant Tafsili-code bot lookup.
 */
export async function dispatchFinalInvoiceToCustomerBots(
  config: BotBackupConfig | undefined,
  invoice: Invoice,
  contact: Contact | undefined,
  settings: CompanySettings
): Promise<BotSendResult[]> {
  const results: BotSendResult[] = [];
  if (!config || !contact) return results;

  const caption = buildFinalInvoiceBotCaption(invoice, settings, contact.code);
  const htmlDoc = buildFinalInvoiceHtml(invoice, settings, contact);
  const pdfFileName = `invoice_${invoice.invoiceNumber}.pdf`;

  let pdfBase64: string | undefined;
  try {
    pdfBase64 = await renderHtmlToPdfBase64(htmlDoc, false, 794);
    if (pdfBase64) {
      void uploadCachedBotReportPdf({
        cacheKey: `invoice_${invoice.invoiceNumber}`,
        fileName: pdfFileName,
        pdfBase64,
      });
    }
  } catch {
    pdfBase64 = undefined;
  }

  if (config.telegramEnabled && contact.telegramChatId?.trim()) {
    const tgIds = parseChatIds(contact.telegramChatId);
    for (const chatId of tgIds) {
      const res = await sendDocumentOrMessageToBot({
        platform: 'telegram',
        botToken: config.telegramBotToken,
        chatId,
        caption,
        documentBase64: pdfBase64,
        documentContent: pdfBase64 ? undefined : htmlDoc,
        fileName: pdfBase64 ? pdfFileName : `invoice_${invoice.invoiceNumber}.html`,
        mimeType: pdfBase64 ? 'application/pdf' : 'text/html',
        triggerSource: 'customer_final_invoice',
      });
      results.push({ platform: 'telegram', targetChatId: chatId, success: res.success, message: res.message });
    }
  }

  if (config.baleEnabled && contact.baleChatId?.trim()) {
    const baleIds = parseChatIds(contact.baleChatId);
    for (const chatId of baleIds) {
      const res = await sendDocumentOrMessageToBot({
        platform: 'bale',
        botToken: config.baleBotToken,
        chatId,
        caption,
        documentBase64: pdfBase64,
        documentContent: pdfBase64 ? undefined : htmlDoc,
        fileName: pdfBase64 ? pdfFileName : `invoice_${invoice.invoiceNumber}.html`,
        mimeType: pdfBase64 ? 'application/pdf' : 'text/html',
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

  const pdfFileName = `debtors_creditors_${params.mode}_${params.dateStr.replace(/\//g, '-')}.pdf`;
  let pdfBase64: string | undefined;
  try {
    pdfBase64 = await exportStructuredPdfBase64({
      companyName: params.companyName || 'حسابداری مِه',
      reportTitle: modeTitle,
      subtitle: `مرتب‌شده بر اساس مانده • واحد پول: ${params.currency}`,
      landscape: true,
      metaPairs: [
        { label: 'تاریخ گزارش', value: params.dateStr },
        { label: 'تعداد اشخاص', value: params.rows.length },
      ],
      summaryCards: [
        {
          label: 'جمع کل بدهکاران (مطالبات ما)',
          value: `${formatNum(params.totalDebtors)} ${params.currency}`,
          tone: 'positive',
        },
        {
          label: 'جمع کل بستانکاران (بدهی ما)',
          value: `${formatNum(params.totalCreditors)} ${params.currency}`,
          tone: 'negative',
        },
        {
          label: 'تراز خالص اشخاص',
          value: `${formatNum(Math.abs(params.totalDebtors - params.totalCreditors))} ${params.currency}`,
          tone: 'accent',
        },
      ],
      columns: [
        { header: 'ردیف', key: 'row', align: 'center', width: 6 },
        { header: 'نام شخص / فروشگاه', key: 'name', align: 'right', width: 24 },
        { header: 'شماره تماس', key: 'phone', align: 'center', width: 15 },
        { header: 'جمع بدهکار', key: 'totalDebit', align: 'center', format: 'number', width: 15 },
        { header: 'جمع بستانکار', key: 'totalCredit', align: 'center', format: 'number', width: 15 },
        { header: `مانده (${params.currency})`, key: 'absBalance', align: 'center', format: 'number', width: 15 },
        { header: 'وضعیت', key: 'status', align: 'center', width: 10 },
      ],
      rows: params.rows.map((r, idx) => ({
        row: idx + 1,
        name: r.companyName ? `${r.name} (${r.companyName})` : r.name,
        phone: r.phone || '-',
        totalDebit: r.totalDebit,
        totalCredit: r.totalCredit,
        absBalance: Math.abs(r.balance),
        status: r.balance > 0 ? 'بدهکار' : r.balance < 0 ? 'بستانکار' : 'تسویه',
      })),
      totalsRow: {
        name: `جمع بدهکاران: ${formatNum(params.totalDebtors)} ${params.currency} | جمع بستانکاران: ${formatNum(params.totalCreditors)} ${params.currency}`,
      },
    });
    if (pdfBase64) {
      void uploadCachedBotReportPdf({
        cacheKey: `debtors_creditors_${params.mode}`,
        fileName: pdfFileName,
        pdfBase64,
      });
    }
  } catch {
    pdfBase64 = undefined;
  }

  const fallbackFileName = `debtors_creditors_${params.mode}_${params.dateStr.replace(/\//g, '-')}.html`;

  if (config.telegramEnabled) {
    for (const chatId of resolveReportManagerChatIds(config, 'telegram')) {
      const res = await sendDocumentOrMessageToBot({
        platform: 'telegram',
        botToken: config.telegramBotToken,
        chatId,
        caption,
        documentBase64: pdfBase64,
        documentContent: pdfBase64 ? undefined : htmlDoc,
        fileName: pdfBase64 ? pdfFileName : fallbackFileName,
        mimeType: pdfBase64 ? 'application/pdf' : 'text/html',
        triggerSource: `debtors_creditors_${params.mode}`,
      });
      results.push({ platform: 'telegram', targetChatId: chatId, success: res.success, message: res.message });
    }
  }

  if (config.baleEnabled) {
    for (const chatId of resolveReportManagerChatIds(config, 'bale')) {
      const res = await sendDocumentOrMessageToBot({
        platform: 'bale',
        botToken: config.baleBotToken,
        chatId,
        caption,
        documentBase64: pdfBase64,
        documentContent: pdfBase64 ? undefined : htmlDoc,
        fileName: pdfBase64 ? pdfFileName : fallbackFileName,
        mimeType: pdfBase64 ? 'application/pdf' : 'text/html',
        triggerSource: `debtors_creditors_${params.mode}`,
      });
      results.push({ platform: 'bale', targetChatId: chatId, success: res.success, message: res.message });
    }
  }

  return results;
}

