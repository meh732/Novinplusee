import React, { useMemo } from 'react';
import {
  X,
  Download,
  Printer,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
} from 'lucide-react';
import {
  ChatAttachment,
  ChatFileAttachment,
  ChatReportAttachment,
  formatFileSize,
} from '../../utils/chatReportBuilder';
import { exportStructuredExcel, exportStructuredPdf } from '../../utils/reportExportUtils';
import { PinchZoomReportWrapper } from '../common/PinchZoomReportWrapper';

interface ChatAttachmentPreviewModalProps {
  attachment: ChatAttachment;
  onClose: () => void;
}

function decodeBase64Text(dataUrl?: string): string {
  if (!dataUrl || !dataUrl.includes(',')) return '';
  try {
    const b64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return new TextDecoder('utf-8').decode(bytes);
  } catch {
    return 'امکان نمایش متنی این فایل وجود ندارد. از دکمه دانلود استفاده کنید.';
  }
}

function safeDownloadFile(file: ChatFileAttachment) {
  if (!file.dataUrl) return;
  const link = document.createElement('a');
  link.href = file.dataUrl;
  link.download = file.fileName || 'attachment';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export const ChatAttachmentPreviewModal: React.FC<ChatAttachmentPreviewModalProps> = ({
  attachment,
  onClose,
}) => {
  const isReport = attachment?.attachmentType === 'report';
  const report = isReport ? (attachment as ChatReportAttachment) : null;
  const file = !isReport ? (attachment as ChatFileAttachment) : null;

  const textPreview = useMemo(() => {
    if (!file) return '';
    if (
      file.mimeType === 'text/plain' ||
      file.mimeType === 'text/csv' ||
      file.mimeType === 'application/json'
    ) {
      return decodeBase64Text(file.dataUrl).slice(0, 60000);
    }
    return '';
  }, [file]);

  if (!attachment) return null;

  const handlePrintPdf = () => {
    if (!report) return;
    exportStructuredPdf({
      companyName: report.companyName || 'حسابداری مِه',
      reportTitle: report.title,
      subtitle: report.subtitle,
      landscape: report.landscape,
      metaPairs: report.metaPairs,
      summaryCards: report.summaryCards,
      columns: report.columns,
      rows: report.rows,
      totalsRow: report.totalsRow,
      footerNote: report.footerNote,
    });
  };

  const handleDownloadExcel = () => {
    if (!report) return;
    const safeName = report.title.replace(/[\\/:*?"<>|]/g, '_').slice(0, 50);
    exportStructuredExcel(`${safeName}.xlsx`, [
      {
        sheetName: report.title.slice(0, 28),
        companyName: report.companyName || 'حسابداری مِه',
        reportTitle: report.title,
        subtitle: report.subtitle,
        metaPairs: report.metaPairs,
        columns: report.columns,
        rows: report.rows,
        totalsRow: report.totalsRow,
        footerNote: report.footerNote,
      },
    ]);
  };

  const formatCell = (
    val: string | number | null | undefined,
    format?: 'text' | 'number' | 'decimal'
  ) => {
    if (val === null || val === undefined || val === '') return '—';
    if (typeof val === 'number') {
      if (!Number.isFinite(val)) return '۰';
      if (format === 'decimal') {
        return val.toLocaleString('en-US', {
          minimumFractionDigits: Number.isInteger(val) ? 0 : 2,
          maximumFractionDigits: 2,
        });
      }
      if (format === 'number') return Math.round(val).toLocaleString('en-US');
    }
    return String(val);
  };

  return (
    <div className="fixed inset-0 bg-[#171717]/60 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4 z-[60]">
      <div className="bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl border border-[#E5E5DF] w-full max-w-5xl max-h-[94dvh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 py-3 border-b border-[#EFEFEA] bg-[#FBFBF9] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#ECF5F3] border border-[#C6E2DC] text-[#0F5C52] flex items-center justify-center shrink-0">
              {report ? (
                <FileSpreadsheet className="w-4 h-4" />
              ) : file?.mimeType.startsWith('image/') ? (
                <ImageIcon className="w-4 h-4" />
              ) : (
                <FileText className="w-4 h-4" />
              )}
            </div>
            <div className="min-w-0">
              <h3 className="font-bold text-xs sm:text-sm text-[#171717] truncate">
                {report ? report.title : file?.fileName}
              </h3>
              <p className="text-[11px] text-[#5C5C57] truncate">
                {report
                  ? `${report.companyName || 'حسابداری مِه'} • ${report.shamsiDate || ''} • ${report.rows.length} ردیف`
                  : `${file?.mimeType} • ${formatFileSize(file?.sizeBytes || 0)}`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {report && (
              <>
                <button
                  type="button"
                  onClick={handleDownloadExcel}
                  className="px-3 py-1.5 bg-white hover:bg-[#F2F2EE] text-[#171717] border border-[#E5E5DF] rounded-lg text-xs font-semibold flex items-center gap-1.5 transition"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-[#15803D]" />
                  <span>اکسل</span>
                </button>
                <button
                  type="button"
                  onClick={handlePrintPdf}
                  className="px-3 py-1.5 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 transition"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>چاپ / PDF</span>
                </button>
              </>
            )}

            {file?.dataUrl && (
              <button
                type="button"
                onClick={() => safeDownloadFile(file)}
                className="px-3 py-1.5 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 transition"
              >
                <Download className="w-3.5 h-3.5" />
                <span>دانلود فایل</span>
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-[#5C5C57] hover:text-[#171717] hover:bg-[#EFEFEA] rounded-lg transition"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-3 sm:p-5 overflow-y-auto flex-1 bg-[#F7F7F5] space-y-3">
          {report && (
            <div className="bg-white rounded-xl border border-[#E5E5DF] p-3 sm:p-4 space-y-3">
              {report.summaryCards && report.summaryCards.length > 0 && (
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
                  {report.summaryCards.map((card, i) => (
                    <div
                      key={i}
                      className="p-2.5 rounded-lg bg-[#FBFBF9] border border-[#EFEFEA]"
                    >
                      <div className="text-[10px] text-[#5C5C57]">{card.label}</div>
                      <div
                        className={`text-xs sm:text-sm font-bold font-mono tabular-nums mt-0.5 ${
                          card.tone === 'positive'
                            ? 'text-[#15803D]'
                            : card.tone === 'negative'
                            ? 'text-[#B91C1C]'
                            : card.tone === 'accent'
                            ? 'text-[#0F5C52]'
                            : 'text-[#171717]'
                        }`}
                      >
                        {card.value}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {report.metaPairs && report.metaPairs.length > 0 && (
                <div className="flex flex-wrap gap-3 text-[11px] text-[#5C5C57] border-b border-[#EFEFEA] pb-2">
                  {report.metaPairs.map((m, i) => (
                    <span key={i}>
                      {m.label}: <strong className="text-[#171717]">{m.value}</strong>
                    </span>
                  ))}
                </div>
              )}

              <PinchZoomReportWrapper
                contentMinWidth={report.columns.length > 5 ? 760 : 560}
                className="border border-[#EFEFEA] rounded-lg"
              >
                <table className="w-full text-xs border-collapse">
                  <thead className="bg-[#FBFBF9] text-[#5C5C57] border-b border-[#E5E5DF]">
                    <tr>
                      {report.columns.map((col) => (
                        <th
                          key={col.key}
                          className={`py-2 px-2.5 font-semibold whitespace-nowrap ${
                            col.align === 'center'
                              ? 'text-center'
                              : col.align === 'left'
                              ? 'text-left'
                              : 'text-right'
                          }`}
                        >
                          {col.header}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EFEFEA]">
                    {report.rows.length === 0 ? (
                      <tr>
                        <td
                          colSpan={report.columns.length}
                          className="py-8 text-center text-[#8A8A82]"
                        >
                          ردیفی در این گزارش ثبت نشده است.
                        </td>
                      </tr>
                    ) : (
                      report.rows.map((row, rIdx) => (
                        <tr key={rIdx} className="hover:bg-[#FBFBF9]">
                          {report.columns.map((col) => {
                            const isNum = col.format === 'number' || col.format === 'decimal';
                            return (
                              <td
                                key={col.key}
                                className={`py-2 px-2.5 ${
                                  isNum ? 'font-mono tabular-nums whitespace-nowrap' : ''
                                } ${
                                  col.align === 'center'
                                    ? 'text-center'
                                    : col.align === 'left'
                                    ? 'text-left'
                                    : 'text-right'
                                }`}
                              >
                                {formatCell(row[col.key], col.format)}
                              </td>
                            );
                          })}
                        </tr>
                      ))
                    )}
                  </tbody>
                  {report.totalsRow && (
                    <tfoot className="bg-[#ECF5F3] font-bold text-[#171717] border-t border-[#C6E2DC]">
                      <tr>
                        {report.columns.map((col) => {
                          const val = report.totalsRow?.[col.key];
                          const isNum = col.format === 'number' || col.format === 'decimal';
                          return (
                            <td
                              key={col.key}
                              className={`py-2 px-2.5 ${isNum ? 'font-mono tabular-nums' : ''} ${
                                col.align === 'center'
                                  ? 'text-center'
                                  : col.align === 'left'
                                  ? 'text-left'
                                  : 'text-right'
                              }`}
                            >
                              {val !== undefined && val !== null && val !== ''
                                ? formatCell(val, col.format)
                                : ''}
                            </td>
                          );
                        })}
                      </tr>
                    </tfoot>
                  )}
                </table>
              </PinchZoomReportWrapper>

              {report.footerNote && (
                <div className="p-2.5 bg-[#FBFBF9] border border-[#EFEFEA] rounded-lg text-[11px] text-[#5C5C57]">
                  <strong className="text-[#171717]">توضیحات: </strong>
                  {report.footerNote}
                </div>
              )}
            </div>
          )}

          {file && (
            <div className="bg-white rounded-xl border border-[#E5E5DF] p-3 flex flex-col items-center justify-center min-h-[280px]">
              {!file.dataUrl ? (
                <div className="text-center text-xs text-[#5C5C57] p-6">
                  محتوای فایل برای بارگذاری کامل در دسترس نیست. لطفاً گفتگو را تازه‌سازی کنید.
                </div>
              ) : file.mimeType.startsWith('image/') ? (
                <img
                  src={file.dataUrl}
                  alt={file.fileName}
                  className="max-h-[68dvh] max-w-full rounded-lg object-contain border border-[#EFEFEA]"
                />
              ) : file.mimeType === 'application/pdf' ? (
                <object
                  data={file.dataUrl}
                  type="application/pdf"
                  className="w-full h-[68dvh] rounded-lg border border-[#EFEFEA]"
                >
                  <div className="p-6 text-center space-y-3">
                    <p className="text-xs text-[#5C5C57]">
                      مرورگر شما پیش‌نمایش مستقیم PDF را نمایش نمی‌دهد.
                    </p>
                    <button
                      type="button"
                      onClick={() => safeDownloadFile(file)}
                      className="px-4 py-2 bg-[#0F5C52] text-white rounded-lg text-xs font-semibold"
                    >
                      دانلود فایل PDF
                    </button>
                  </div>
                </object>
              ) : textPreview ? (
                <pre
                  dir="auto"
                  className="w-full max-h-[65dvh] overflow-auto bg-[#FBFBF9] border border-[#EFEFEA] rounded-lg p-3 text-[11px] font-mono text-[#171717] whitespace-pre-wrap break-words"
                >
                  {textPreview}
                </pre>
              ) : (
                <div className="text-center p-8 space-y-3">
                  <FileSpreadsheet className="w-12 h-12 text-[#0F5C52] mx-auto" />
                  <div className="font-bold text-sm text-[#171717]">{file.fileName}</div>
                  <div className="text-xs text-[#5C5C57]">
                    حجم فایل: {formatFileSize(file.sizeBytes)}
                  </div>
                  <button
                    type="button"
                    onClick={() => safeDownloadFile(file)}
                    className="px-4 py-2 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-xl text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <Download className="w-4 h-4" />
                    <span>دانلود و باز کردن فایل</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
