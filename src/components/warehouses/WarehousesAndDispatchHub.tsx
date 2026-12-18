import React, { useState } from 'react';
import { useAccounting } from '../../context/AccountingContext';
import { WarehouseTreeManager } from './WarehouseTreeManager';
import { FabricLabelsManager } from './FabricLabelsManager';
import { DispatchOrdersView } from './DispatchOrdersView';
import { WarehouseReportsTab } from './WarehouseReportsTab';
import {
  FolderTree,
  Tag,
  ClipboardList,
  FileSpreadsheet,
} from 'lucide-react';

export const WarehousesAndDispatchHub: React.FC = () => {
  const { warehouses, fabricLabels, dispatchOrders } = useAccounting();
  const [activeTab, setActiveTab] = useState<'dispatch' | 'labels' | 'warehouses' | 'reports'>('dispatch');
  const [selectedWarehouseId, setSelectedWarehouseId] = useState<string | null>(null);

  const openDispatchCount = dispatchOrders.filter(
    (d) => d.status === 'pending_warehouse' || d.status === 'scanning'
  ).length;
  const inStockLabelsCount = fabricLabels.filter((l) => l.status === 'in_stock').length;

  return (
    <div className="space-y-3">
      {/* Compact Single-Row Header + Segmented Tabs */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
        <div className="flex items-baseline gap-2.5 flex-wrap">
          <h1 className="text-base sm:text-lg font-bold text-[#171717] tracking-tight">
            انبار، لیبل طاقه و کارتابل بیجک
          </h1>
          <span className="text-[11px] text-[#8A8A82] hidden xl:inline">
            حواله خروج · بیجک بدون فی · اسکن QR · گزارش ورود و خروج و کاردکس
          </span>
        </div>

        <div className="inline-flex items-center p-0.5 bg-[#EFEFEA] rounded-lg gap-0.5 overflow-x-auto max-w-full">
          <button
            type="button"
            onClick={() => setActiveTab('dispatch')}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 transition whitespace-nowrap ${
              activeTab === 'dispatch'
                ? 'bg-white text-[#171717] shadow-2xs'
                : 'text-[#5C5C57] hover:text-[#171717]'
            }`}
          >
            <ClipboardList className={`w-3.5 h-3.5 ${activeTab === 'dispatch' ? 'text-[#0F5C52]' : 'text-[#8A8A82]'}`} />
            <span>کارتابل بیجک و حواله</span>
            {openDispatchCount > 0 && (
              <span className="font-mono text-[11px] font-bold text-[#B45309] tabular-nums">
                {openDispatchCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('labels')}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 transition whitespace-nowrap ${
              activeTab === 'labels'
                ? 'bg-white text-[#171717] shadow-2xs'
                : 'text-[#5C5C57] hover:text-[#171717]'
            }`}
          >
            <Tag className={`w-3.5 h-3.5 ${activeTab === 'labels' ? 'text-[#0F5C52]' : 'text-[#8A8A82]'}`} />
            <span>لیبل طاقه و کامپکت</span>
            <span className="font-mono text-[11px] text-[#8A8A82] tabular-nums">{inStockLabelsCount}</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('warehouses')}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 transition whitespace-nowrap ${
              activeTab === 'warehouses'
                ? 'bg-white text-[#171717] shadow-2xs'
                : 'text-[#5C5C57] hover:text-[#171717]'
            }`}
          >
            <FolderTree className={`w-3.5 h-3.5 ${activeTab === 'warehouses' ? 'text-[#0F5C52]' : 'text-[#8A8A82]'}`} />
            <span>ساختار انبارها</span>
            <span className="font-mono text-[11px] text-[#8A8A82] tabular-nums">{warehouses.length}</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('reports')}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 transition whitespace-nowrap ${
              activeTab === 'reports'
                ? 'bg-white text-[#171717] shadow-2xs'
                : 'text-[#5C5C57] hover:text-[#171717]'
            }`}
          >
            <FileSpreadsheet className={`w-3.5 h-3.5 ${activeTab === 'reports' ? 'text-[#0F5C52]' : 'text-[#8A8A82]'}`} />
            <span>کاردکس و گزارش‌ها (اکسل/PDF)</span>
          </button>
        </div>
      </div>

      {/* Tab Content */}
      {activeTab === 'dispatch' && <DispatchOrdersView />}
      {activeTab === 'labels' && (
        <FabricLabelsManager selectedWarehouseId={selectedWarehouseId} />
      )}
      {activeTab === 'warehouses' && (
        <WarehouseTreeManager
          selectedWarehouseId={selectedWarehouseId}
          onSelectWarehouse={(whId) => {
            setSelectedWarehouseId(whId);
            if (whId) setActiveTab('labels');
          }}
        />
      )}
      {activeTab === 'reports' && (
        <WarehouseReportsTab initialWarehouseId={selectedWarehouseId} />
      )}
    </div>
  );
};
