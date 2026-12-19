import React, { useState } from 'react';
import { useAccounting } from '../../context/AccountingContext';
import { FabricLabel, Invoice, InvoiceType } from '../../types/accounting';
import { formatCurrency } from '../../utils/dateUtils';
import { InvoicePrintModal } from './InvoicePrintModal';
import { InvoiceModal } from './InvoiceModal';
import { FabricLabelPrintModal } from '../warehouses/FabricLabelPrintModal';
import { PinchZoomReportWrapper } from '../common/PinchZoomReportWrapper';
import {
  Plus,
  Search,
  Printer,
  Edit2,
  Trash2,
  QrCode,
} from 'lucide-react';

interface InvoicesViewProps {
  initialFilter?: InvoiceType | 'all';
}

export const InvoicesView: React.FC<InvoicesViewProps> = ({ initialFilter = 'all' }) => {
  const { invoices, fabricLabels, deleteInvoice, settings } = useAccounting();

  const [activeTypeTab, setActiveTypeTab] = useState<InvoiceType | 'all'>(initialFilter);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedInvoiceForPrint, setSelectedInvoiceForPrint] = useState<Invoice | null>(null);
  const [labelsToPrint, setLabelsToPrint] = useState<FabricLabel[] | null>(null);
  const [selectedInvoiceForEdit, setSelectedInvoiceForEdit] = useState<Invoice | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [modalDefaultType, setModalDefaultType] = useState<InvoiceType>('sales');
  const [skipTypeSelector, setSkipTypeSelector] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Filter invoices
  const filteredInvoices = invoices.filter((inv) => {
    const matchType = activeTypeTab === 'all' || inv.type === activeTypeTab;
    const matchSearch =
      searchQuery === '' ||
      inv.invoiceNumber.toString().includes(searchQuery) ||
      inv.contactName.includes(searchQuery) ||
      (inv.notes && inv.notes.includes(searchQuery));
    return matchType && matchSearch;
  });

  // Calculate summary metrics
  const totalSales = invoices
    .filter((i) => i.type === 'sales')
    .reduce((sum, i) => sum + i.grandTotal, 0);

  const totalPurchases = invoices
    .filter((i) => i.type === 'purchase')
    .reduce((sum, i) => sum + i.grandTotal, 0);

  const totalSalesReturns = invoices
    .filter((i) => i.type === 'sales_return')
    .reduce((sum, i) => sum + i.grandTotal, 0);

  const totalPurchaseReturns = invoices
    .filter((i) => i.type === 'purchase_return')
    .reduce((sum, i) => sum + i.grandTotal, 0);

  const handleOpenCreate = (type: InvoiceType = 'sales', skipSelector = true) => {
    setModalDefaultType(type);
    setSkipTypeSelector(skipSelector);
    setSelectedInvoiceForEdit(null);
    setShowCreateModal(true);
  };

  const handleDelete = (id: string) => {
    deleteInvoice(id);
    setConfirmDeleteId(null);
  };

  return (
    <div className="space-y-3 animate-in fade-in duration-150">
      {/* Compact Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h1 className="text-base sm:text-lg font-bold text-[#171717] tracking-tight">
            فاکتورهای خرید و فروش
          </h1>
          <p className="text-[11px] text-[#5C5C57]">
            صدور فاکتور رسمی، مدیریت تسویه نقدی و نسیه و ثبت خودکار سند حسابداری
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            onClick={() => {
              setSelectedInvoiceForEdit(null);
              setModalDefaultType('sales');
              setSkipTypeSelector(false);
              setShowCreateModal(true);
            }}
            id="btn-new-invoice"
            className="flex items-center gap-1.5 px-3.5 py-1.5 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-lg text-xs font-semibold transition whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>ثبت فاکتور جدید</span>
          </button>
          <button
            onClick={() => handleOpenCreate('purchase')}
            id="btn-new-purchase-invoice"
            className="flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-[#FBFBF9] text-[#B45309] border border-[#E5E5DF] rounded-lg text-xs font-semibold transition whitespace-nowrap"
          >
            <span>خرید</span>
          </button>
          <button
            onClick={() => handleOpenCreate('sales')}
            id="btn-new-sales-invoice"
            className="flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-[#FBFBF9] text-[#0F5C52] border border-[#E5E5DF] rounded-lg text-xs font-semibold transition whitespace-nowrap"
          >
            <span>فروش</span>
          </button>
        </div>
      </div>

      {/* Cohesive Horizontal Ledger Strip */}
      <div className="bg-white rounded-xl border border-[#E5E5DF] grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x lg:divide-x-reverse divide-[#EFEFEA]">
        <div className="px-3 py-2.5">
          <div className="text-[11px] font-medium text-[#5C5C57]">جمع فروش</div>
          <div className="text-sm sm:text-base font-bold text-[#15803D] font-mono tabular-nums mt-0.5">
            {formatCurrency(totalSales, settings.currency)}
          </div>
        </div>
        <div className="px-3 py-2.5">
          <div className="text-[11px] font-medium text-[#5C5C57]">جمع خرید</div>
          <div className="text-sm sm:text-base font-bold text-[#171717] font-mono tabular-nums mt-0.5">
            {formatCurrency(totalPurchases, settings.currency)}
          </div>
        </div>
        <div className="px-3 py-2.5">
          <div className="text-[11px] font-medium text-[#5C5C57]">مرجوعی از فروش</div>
          <div className="text-base sm:text-lg font-bold text-[#B91C1C] font-mono tabular-nums mt-1">
            {formatCurrency(totalSalesReturns, settings.currency)}
          </div>
        </div>
        <div className="p-4">
          <div className="text-[11px] font-medium text-[#5C5C57]">مرجوعی از خرید</div>
          <div className="text-base sm:text-lg font-bold text-[#5C5C57] font-mono tabular-nums mt-1">
            {formatCurrency(totalPurchaseReturns, settings.currency)}
          </div>
        </div>
      </div>

      {/* Ledger Surface: Segmented Tabs, Search, and Open Table */}
      <div className="bg-white rounded-xl border border-[#E5E5DF] overflow-hidden">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 p-4 border-b border-[#EFEFEA]">
          {/* Neutral Segmented Tabs */}
          <div className="inline-flex items-center p-1 bg-[#EFEFEA] rounded-xl gap-0.5 overflow-x-auto max-w-full">
            {[
              { id: 'all', label: 'همه', count: invoices.length },
              { id: 'sales', label: 'فروش', count: invoices.filter((i) => i.type === 'sales').length },
              { id: 'purchase', label: 'خرید', count: invoices.filter((i) => i.type === 'purchase').length },
              { id: 'sales_return', label: 'مرجوعی فروش', count: invoices.filter((i) => i.type === 'sales_return').length },
              { id: 'purchase_return', label: 'مرجوعی خرید', count: invoices.filter((i) => i.type === 'purchase_return').length },
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveTypeTab(tab.id as InvoiceType | 'all')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition flex items-center gap-1.5 whitespace-nowrap ${
                  activeTypeTab === tab.id
                    ? 'bg-white text-[#171717] shadow-xs'
                    : 'text-[#5C5C57] hover:text-[#171717]'
                }`}
              >
                <span>{tab.label}</span>
                <span className="font-mono text-[11px] text-[#8A8A82] tabular-nums">
                  {tab.count}
                </span>
              </button>
            ))}
          </div>

          {/* Search Box */}
          <div className="relative w-full md:w-72">
            <Search className="w-4 h-4 text-[#8A8A82] absolute right-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="جستجوی شماره فاکتور یا طرف‌حساب..."
              className="w-full pl-3 pr-9 py-2 text-xs bg-[#F7F7F5] border border-[#E5E5DF] rounded-xl outline-hidden focus:bg-white focus:border-[#0F5C52] transition"
            />
          </div>
        </div>

        {/* Invoices Table */}
        <PinchZoomReportWrapper contentMinWidth={780}>
          <table className="w-full text-right text-xs">
            <thead className="bg-[#FBFBF9] text-[#5C5C57] font-semibold border-b border-[#EFEFEA]">
              <tr>
                <th className="py-3 px-4 font-mono">شماره</th>
                <th className="py-3 px-4">نوع</th>
                <th className="py-3 px-4">طرف‌حساب</th>
                <th className="py-3 px-4">تاریخ</th>
                <th className="py-3 px-4 text-left">مبلغ کل ({settings.currency})</th>
                <th className="py-3 px-4">وضعیت تسویه</th>
                <th className="py-3 px-4 text-center">سند</th>
                <th className="py-3 px-4 text-center w-28">عملیات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFEFEA]">
              {filteredInvoices.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-[#8A8A82]">
                    هنوز فاکتوری با این مشخصات ثبت نشده است.
                  </td>
                </tr>
              ) : (
                filteredInvoices.map((inv) => {
                  const typeLabel =
                    inv.type === 'sales'
                      ? 'فروش'
                      : inv.type === 'purchase'
                      ? 'خرید'
                      : inv.type === 'sales_return'
                      ? 'مرجوعی فروش'
                      : 'مرجوعی خرید';

                  const typeTone =
                    inv.type === 'sales'
                      ? 'text-[#0F5C52]'
                      : inv.type === 'purchase'
                      ? 'text-[#B45309]'
                      : inv.type === 'sales_return'
                      ? 'text-[#B91C1C]'
                      : 'text-[#5C5C57]';

                  const isFullyPaid = inv.settlement.creditAmount === 0;
                  const invLabels =
                    inv.type === 'purchase'
                      ? fabricLabels.filter(
                          (l) =>
                            l.purchaseInvoiceId === inv.id ||
                            (inv.warehouseReceiptId && l.receiptId === inv.warehouseReceiptId)
                        )
                      : [];

                  return (
                    <tr key={inv.id} className="hover:bg-[#FBFBF9] transition">
                      <td className="py-3 px-4 font-mono font-bold text-[#171717] tabular-nums">
                        <div>{inv.invoiceNumber}</div>
                        {inv.dispatchNumber && (
                          <div className="text-[10px] font-sans font-semibold text-[#0F5C52] mt-0.5">
                            حواله #{inv.dispatchNumber}
                          </div>
                        )}
                        {inv.warehouseReceiptNumber && (
                          <div className="text-[10px] font-sans font-semibold text-[#B45309] mt-0.5">
                            رسید انبار #{inv.warehouseReceiptNumber}
                          </div>
                        )}
                      </td>
                      <td className={`py-3 px-4 font-semibold ${typeTone}`}>{typeLabel}</td>
                      <td className="py-3 px-4 font-medium text-[#171717]">{inv.contactName}</td>
                      <td className="py-3 px-4 font-mono text-[#5C5C57] tabular-nums">{inv.date}</td>
                      <td className="py-3 px-4 font-mono font-bold text-[#171717] text-left tabular-nums">
                        {formatCurrency(inv.grandTotal, settings.currency)}
                      </td>
                      <td className="py-3 px-4">
                        {isFullyPaid ? (
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#15803D]">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#15803D]" />
                            تسویه کامل
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#B45309] tabular-nums">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#B45309]" />
                            نسیه ({formatCurrency(inv.settlement.creditAmount, settings.currency)})
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-center font-mono text-[11px] text-[#5C5C57] tabular-nums">
                        {inv.voucherId ? `#${inv.voucherId.replace('vch-', '')}` : '—'}
                      </td>
                      <td className="py-3 px-4 text-center">
                        {confirmDeleteId === inv.id ? (
                          <div className="flex items-center justify-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleDelete(inv.id)}
                              className="px-2 py-1 bg-[#B91C1C] text-white rounded-md text-[10px] font-bold"
                            >
                              حذف
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-1 bg-[#EFEFEA] text-[#171717] rounded-md text-[10px] font-semibold"
                            >
                              لغو
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center justify-center gap-1">
                            {invLabels.length > 0 && (
                              <button
                                onClick={() => setLabelsToPrint(invLabels)}
                                title={`چاپ ${invLabels.length} لیبل بارکد خرید`}
                                className="inline-flex items-center gap-0.5 px-1.5 py-1 text-[#0F5C52] bg-[#ECF5F3] hover:bg-[#DDF0EC] rounded-lg transition text-[10px] font-bold"
                              >
                                <QrCode className="w-3.5 h-3.5" />
                                <span className="font-mono">{invLabels.length}</span>
                              </button>
                            )}
                            <button
                              onClick={() => setSelectedInvoiceForPrint(inv)}
                              title="چاپ فاکتور رسمی"
                              className="p-1.5 text-[#5C5C57] hover:text-[#0F5C52] hover:bg-[#ECF5F3] rounded-lg transition"
                            >
                              <Printer className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() => {
                                setSelectedInvoiceForEdit(inv);
                                setShowCreateModal(true);
                              }}
                              title="ویرایش فاکتور"
                              className="p-1.5 text-[#5C5C57] hover:text-[#171717] hover:bg-[#F2F2EE] rounded-lg transition"
                            >
                              <Edit2 className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() => setConfirmDeleteId(inv.id)}
                              title="حذف فاکتور"
                              className="p-1.5 text-[#5C5C57] hover:text-[#B91C1C] hover:bg-[#FEF2F2] rounded-lg transition"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </PinchZoomReportWrapper>
      </div>

      {/* Invoice Modal for Create / Edit */}
      {showCreateModal && (
        <InvoiceModal
          initialType={modalDefaultType}
          skipTypeSelector={skipTypeSelector}
          invoiceToEdit={selectedInvoiceForEdit}
          onClose={() => {
            setShowCreateModal(false);
            setSelectedInvoiceForEdit(null);
            setSkipTypeSelector(false);
          }}
          onSavedAndPrint={(inv) => {
            setSelectedInvoiceForPrint(inv);
          }}
          onPurchaseLabelsGenerated={(generatedLabels) => {
            setLabelsToPrint(generatedLabels);
          }}
        />
      )}

      {/* Official Print Modal */}
      {selectedInvoiceForPrint && (
        <InvoicePrintModal
          invoice={selectedInvoiceForPrint}
          onClose={() => setSelectedInvoiceForPrint(null)}
        />
      )}

      {/* Auto-generated Purchase QR Labels Print Modal */}
      {labelsToPrint && (
        <FabricLabelPrintModal
          labels={labelsToPrint}
          onClose={() => setLabelsToPrint(null)}
        />
      )}
    </div>
  );
};
