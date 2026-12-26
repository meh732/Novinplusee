import React, { useState, useEffect } from 'react';
import { useAccounting } from '../../context/AccountingContext';
import { WarehouseTreeManager } from './WarehouseTreeManager';
import { FabricLabelsManager } from './FabricLabelsManager';
import { DispatchOrdersView } from './DispatchOrdersView';
import { WarehouseReportsTab } from './WarehouseReportsTab';
import { WarehouseReceiptsView } from './WarehouseReceiptsView';
import { WarehouseTransfersView } from './WarehouseTransfersView';
import { WarehouseStocktakingView } from './WarehouseStocktakingView';
import {
  FolderTree,
  Tag,
  ClipboardList,
  ClipboardCheck,
  FileSpreadsheet,
  Scale,
  ArrowLeftRight,
} from 'lucide-react';

export type WarehouseHubTab =
  | 'receipts'
  | 'transfers'
  | 'dispatch'
  | 'stocktaking'
  | 'labels'
  | 'warehouses'
  | 'reports';

interface WarehousesAndDispatchHubProps {
  initialTab?: WarehouseHubTab;
  initialTabNonce?: number;
}

export const WarehousesAndDispatchHub: React.FC<WarehousesAndDispatchHubProps> = ({
  initialTab,
  initialTabNonce,
}) => {
  const { warehouses, fabricLabels, dispatchOrders, warehouseReceipts, warehouseTransfers } =
    useAccounting();
  const [activeTab, setActiveTab] = useState<WarehouseHubTab>(initialTab || 'receipts');
  const [selectedWarehouseId, setSelectedWarehouseId] = useState<string | null>(null);

  useEffect(() => {
    if (initialTab) {
      setActiveTab(initialTab);
    }
  }, [initialTab, initialTabNonce]);

  const openReceiptsCount = warehouseReceipts.filter((r) => r.status === 'open').length;
  const openDispatchCount = dispatchOrders.filter(
    (d) => d.status === 'pending_warehouse' || d.status === 'scanning'
  ).length;
  const inStockLabelsCount = fabricLabels.filter((l) => l.status === 'in_stock').length;

  const tabs: {
    id: typeof activeTab;
    label: string;
    shortLabel: string;
    icon: React.FC<{ className?: string }>;
    badge?: number;
    badgeTone?: 'amber' | 'neutral';
  }[] = [
    {
      id: 'receipts',
      label: 'رسید انبار و باسکول',
      shortLabel: 'رسید باسکول',
      icon: Scale,
      badge: openReceiptsCount > 0 ? openReceiptsCount : undefined,
      badgeTone: 'amber',
    },
    {
      id: 'transfers',
      label: 'حواله بین انبارها',
      shortLabel: 'حواله بین‌انبار',
      icon: ArrowLeftRight,
      badge: warehouseTransfers.length > 0 ? warehouseTransfers.length : undefined,
      badgeTone: 'neutral',
    },
    {
      id: 'dispatch',
      label: 'بیجک و حواله خروج',
      shortLabel: 'بیجک خروج',
      icon: ClipboardList,
      badge: openDispatchCount > 0 ? openDispatchCount : undefined,
      badgeTone: 'amber',
    },
    {
      id: 'stocktaking',
      label: 'انبارگردانی با لیبل',
      shortLabel: 'انبارگردانی QR',
      icon: ClipboardCheck,
    },
    {
      id: 'reports',
      label: 'کاردکس انبار',
      shortLabel: 'کاردکس',
      icon: FileSpreadsheet,
    },
    {
      id: 'labels',
      label: 'لیبل‌ها',
      shortLabel: 'لیبل‌ها',
      icon: Tag,
      badge: inStockLabelsCount,
      badgeTone: 'neutral',
    },
    {
      id: 'warehouses',
      label: 'ساختار انبارها',
      shortLabel: 'انبارها',
      icon: FolderTree,
      badge: warehouses.length,
      badgeTone: 'neutral',
    },
  ];

  return (
    <div className="space-y-3">
      {/* Compact Header + Clean Scrollable Segmented Tabs */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-2">
        <div className="flex items-baseline gap-2.5 flex-wrap">
          <h1 className="text-sm sm:text-lg font-bold text-[#171717] tracking-tight">
            انبارداری، حواله‌ها و کاردکس
          </h1>
          <span className="text-[11px] text-[#8A8A82] hidden 2xl:inline">
            رسید باسکول · حواله بین انبار با QR · انبارگردانی با لیبل · کاردکس ورود و خروج
          </span>
        </div>

        <div className="w-full xl:w-auto overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden -mx-1 px-1">
          <div className="inline-flex items-center p-1 bg-[#EFEFEA] rounded-xl gap-1 min-w-max">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition whitespace-nowrap ${
                    isActive
                      ? 'bg-white text-[#171717] shadow-2xs ring-1 ring-black/5'
                      : 'text-[#5C5C57] hover:text-[#171717]'
                  }`}
                >
                  <Icon
                    className={`w-3.5 h-3.5 shrink-0 ${
                      isActive ? 'text-[#0F5C52]' : 'text-[#8A8A82]'
                    }`}
                  />
                  <span className="hidden sm:inline">{tab.label}</span>
                  <span className="sm:hidden">{tab.shortLabel}</span>
                  {typeof tab.badge === 'number' && (
                    <span
                      className={`font-mono text-[10px] font-bold tabular-nums px-1 rounded ${
                        tab.badgeTone === 'amber'
                          ? 'bg-amber-100 text-[#B45309]'
                          : 'text-[#8A8A82]'
                      }`}
                    >
                      {tab.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Tab Content */}
      {activeTab === 'receipts' && (
        <WarehouseReceiptsView selectedWarehouseId={selectedWarehouseId} />
      )}
      {activeTab === 'transfers' && <WarehouseTransfersView />}
      {activeTab === 'dispatch' && <DispatchOrdersView />}
      {activeTab === 'stocktaking' && (
        <WarehouseStocktakingView selectedWarehouseId={selectedWarehouseId} />
      )}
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
        <WarehouseReportsTab
          defaultSection="product_cardex"
          warehouseOnly
          initialWarehouseId={selectedWarehouseId}
        />
      )}
    </div>
  );
};

