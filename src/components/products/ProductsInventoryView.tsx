import React, { useState } from 'react';
import { useAccounting } from '../../context/AccountingContext';
import { Product, ProductKind } from '../../types/accounting';
import {
  formatCurrency,
  getCurrentShamsiDate,
  parseNumberFromInput,
  formatNumberWithCommas,
  numberToWordsPersian,
} from '../../utils/dateUtils';
import {
  FABRIC_SECONDARY_UNITS,
  GENERAL_SECONDARY_UNITS,
  GENERAL_SELECTABLE_UNITS,
  YARN_PRIMARY_UNIT,
  YARN_SECONDARY_UNIT,
  getProductDisplayUnit,
  getProductKind,
  getProductKindLabel,
  getProductSecondaryUnit,
} from '../../utils/productUnits';
import { calculateProductCardex } from '../../utils/financialCalculations';
import { ProductCardexModal } from './ProductCardexModal';
import { WarehouseStocktakingView } from '../warehouses/WarehouseStocktakingView';
import { PinchZoomReportWrapper } from '../common/PinchZoomReportWrapper';
import { ShamsiDateInput } from '../common/ShamsiDateInput';
import {
  Package,
  Plus,
  Search,
  FileText,
  Edit2,
  Trash2,
  X,
  AlertTriangle,
  Boxes,
  Tag,
  ClipboardCheck,
  CheckCircle2,
  QrCode,
} from 'lucide-react';

export const ProductsInventoryView: React.FC = () => {
  const {
    products,
    productCategories,
    invoices,
    addProduct,
    updateProduct,
    deleteProduct,
    performStocktaking,
    addProductCategory,
    settings,
  } = useAccounting();

  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedProductForCardex, setSelectedProductForCardex] = useState<Product | null>(null);

  // Product Add / Edit Modal
  const [isProductModalOpen, setIsProductModalOpen] = useState(false);
  const [productToEdit, setProductToEdit] = useState<Product | null>(null);

  // Category Modal
  const [isCatModalOpen, setIsCatModalOpen] = useState(false);
  const [newCatCode, setNewCatCode] = useState('');
  const [newCatTitle, setNewCatTitle] = useState('');

  // Stocktaking (انبارگردانی) Modal State
  const [isStocktakingModalOpen, setIsStocktakingModalOpen] = useState(false);
  const [stocktakingMode, setStocktakingMode] = useState<'labels' | 'manual'>('labels');
  const [stocktakingDate, setStocktakingDate] = useState<string>(getCurrentShamsiDate());
  const [stocktakingNotes, setStocktakingNotes] = useState<string>('صورتجلسه شمارش فیزیکی و انبارگردانی دوره');
  const [countedQuantities, setCountedQuantities] = useState<Record<string, number>>({});
  const [countedReasons, setCountedReasons] = useState<Record<string, string>>({});
  const [stocktakingBanner, setStocktakingBanner] = useState<string | null>(null);

  // Product Form State
  const [code, setCode] = useState('');
  const [barcode, setBarcode] = useState('');
  const [title, setTitle] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [productKind, setProductKind] = useState<ProductKind>('fabric');
  const [unit, setUnit] = useState('کیلوگرم');
  const [secondaryUnit, setSecondaryUnit] = useState('طاقه');
  const [buyPrice, setBuyPrice] = useState<number>(0);
  const [salePrice, setSalePrice] = useState<number>(0);
  const [stockQuantity, setStockQuantity] = useState<number>(0);
  const [reorderPoint, setReorderPoint] = useState<number>(5);
  const [description, setDescription] = useState('');

  const handleSelectProductKind = (nextKind: ProductKind) => {
    setProductKind(nextKind);
    if (nextKind === 'fabric') {
      setUnit('کیلوگرم');
      setSecondaryUnit((prev) => (prev === 'کامپکت' ? 'کامپکت' : 'طاقه'));
    } else if (nextKind === 'yarn') {
      setUnit(YARN_PRIMARY_UNIT);
      setSecondaryUnit(YARN_SECONDARY_UNIT);
    } else {
      if (!GENERAL_SELECTABLE_UNITS.includes(unit as any)) {
        setUnit('عدد');
      }
      setSecondaryUnit('');
    }
  };

  const openAddProductModal = () => {
    setProductToEdit(null);
    setCode(`PRD-${100 + products.length + 1}`);
    setBarcode('');
    setTitle('');
    setCategoryId(productCategories[0]?.id || 'default-general');
    setProductKind('fabric');
    setUnit('کیلوگرم');
    setSecondaryUnit('طاقه');
    setBuyPrice(0);
    setSalePrice(0);
    setStockQuantity(0);
    setReorderPoint(5);
    setDescription('');
    setIsProductModalOpen(true);
  };

  const openStocktakingModal = () => {
    const initialCounts: Record<string, number> = {};
    const initialReasons: Record<string, string> = {};
    products.forEach((p) => {
      initialCounts[p.id] = p.stockQuantity;
      initialReasons[p.id] = '';
    });
    setCountedQuantities(initialCounts);
    setCountedReasons(initialReasons);
    setStocktakingDate(getCurrentShamsiDate());
    setStocktakingNotes('صورتجلسه شمارش فیزیکی و انبارگردانی دوره');
    setIsStocktakingModalOpen(true);
  };

  const handleConfirmStocktaking = (e: React.FormEvent) => {
    e.preventDefault();
    const adjustments = products
      .map((p) => ({
        productId: p.id,
        countedQty: countedQuantities[p.id] ?? p.stockQuantity,
        reason: countedReasons[p.id] || stocktakingNotes,
      }))
      .filter((adj) => {
        const p = products.find((prd) => prd.id === adj.productId);
        return p && adj.countedQty !== p.stockQuantity;
      });

    if (adjustments.length === 0) {
      setIsStocktakingModalOpen(false);
      return;
    }

    const vch = performStocktaking(adjustments, stocktakingDate, stocktakingNotes);
    setIsStocktakingModalOpen(false);
    setStocktakingBanner(
      `انبارگردانی برای ${adjustments.length} قلم کالا با موفقیت ثبت شد${
        vch ? ` و سند حسابداری تعدیل موجودی شماره #${vch.voucherNumber} صادر گردید.` : '.'
      }`
    );
    setTimeout(() => setStocktakingBanner(null), 7000);
  };

  const openEditProductModal = (p: Product) => {
    const cardex = calculateProductCardex(p, invoices);
    const detectedKind = getProductKind(p);
    setProductToEdit(p);
    setCode(p.code);
    setBarcode(p.barcode || '');
    setTitle(p.title);
    setCategoryId(p.categoryId);
    setProductKind(detectedKind);
    setUnit(detectedKind === 'fabric' || detectedKind === 'yarn' ? 'کیلوگرم' : p.unit || 'عدد');
    setSecondaryUnit(getProductSecondaryUnit(p));
    setBuyPrice(p.buyPrice || cardex.effectiveBuyPrice || 0);
    setSalePrice(p.salePrice);
    setStockQuantity(Math.max(0, Number(p.initialStock) || 0));
    setReorderPoint(p.reorderPoint);
    setDescription(p.description || '');
    setIsProductModalOpen(true);
  };

  const handleDeleteProduct = (p: Product) => {
    deleteProduct(p.id);
  };

  const handleSaveProduct = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;

    let finalCategoryId = categoryId;
    let finalCategoryTitle = productCategories.find((c) => c.id === categoryId)?.title || '';

    if (!finalCategoryId || finalCategoryId === 'default-general' || productCategories.length === 0) {
      if (productCategories.length > 0) {
        finalCategoryId = productCategories[0].id;
        finalCategoryTitle = productCategories[0].title;
      } else {
        const createdCat = addProductCategory({
          code: 'CAT-01',
          title: 'کالاهای عمومی و تجاری',
        });
        finalCategoryId = createdCat.id;
        finalCategoryTitle = createdCat.title;
      }
    }

    const finalUnit = productKind === 'fabric' || productKind === 'yarn' ? 'کیلوگرم' : unit;
    const finalSecondaryUnit =
      productKind === 'yarn'
        ? 'کارتن'
        : productKind === 'fabric'
        ? secondaryUnit === 'کامپکت'
          ? 'کامپکت'
          : 'طاقه'
        : secondaryUnit || undefined;

    if (productToEdit) {
      updateProduct(productToEdit.id, {
        code,
        barcode,
        title: title.trim(),
        categoryId: finalCategoryId,
        categoryTitle: finalCategoryTitle,
        productKind,
        unit: finalUnit,
        secondaryUnit: finalSecondaryUnit,
        buyPrice,
        salePrice,
        initialStock: stockQuantity,
        reorderPoint,
        description,
      });
    } else {
      addProduct({
        code,
        barcode,
        title: title.trim(),
        categoryId: finalCategoryId,
        categoryTitle: finalCategoryTitle,
        productKind,
        unit: finalUnit,
        secondaryUnit: finalSecondaryUnit,
        buyPrice,
        salePrice,
        initialStock: stockQuantity,
        stockQuantity,
        reorderPoint,
        description,
      });
    }

    setIsProductModalOpen(false);
  };

  const handleSaveCategory = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCatTitle.trim()) return;

    addProductCategory({
      code: newCatCode.trim() || `CAT-${productCategories.length + 1}`,
      title: newCatTitle.trim(),
    });

    setNewCatCode('');
    setNewCatTitle('');
    setIsCatModalOpen(false);
  };

  // Filter products
  const filteredProducts = products.filter((p) => {
    const matchCat = selectedCategoryFilter === 'all' || p.categoryId === selectedCategoryFilter;
    const matchSearch =
      searchQuery === '' ||
      p.title.includes(searchQuery) ||
      p.code.includes(searchQuery) ||
      (p.barcode && p.barcode.includes(searchQuery)) ||
      (p.categoryTitle && p.categoryTitle.includes(searchQuery));

    return matchCat && matchSearch;
  });

  // Total inventory valuation (using effective buy price from cardex so purchase invoices are always valued)
  const totalInventoryValue = products.reduce((sum, p) => {
    const cardex = calculateProductCardex(p, invoices);
    return sum + cardex.currentStockValue;
  }, 0);
  const totalItemsCount = products.reduce((sum, p) => sum + p.stockQuantity, 0);

  return (
    <div className="space-y-3 animate-in fade-in duration-150">
      {/* Compact Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h1 className="text-base sm:text-lg font-bold text-[#171717] tracking-tight">
            کالاها و موجودی انبار
          </h1>
          <p className="text-[11px] text-[#5C5C57]">
            تعریف کالا، کنترل موجودی تعدادی و ریالی، انبارگردانی و کاردکس کالا
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            onClick={openAddProductModal}
            id="btn-add-product"
            className="flex items-center gap-1.5 px-3 py-1.5 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-lg text-xs font-semibold transition whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>کالای جدید</span>
          </button>
          <button
            onClick={openStocktakingModal}
            id="btn-stocktaking"
            className="flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-[#FBFBF9] text-[#171717] border border-[#E5E5DF] rounded-lg text-xs font-semibold transition whitespace-nowrap"
          >
            <ClipboardCheck className="w-3.5 h-3.5 text-[#5C5C57]" />
            <span>انبارگردانی</span>
          </button>
          <button
            onClick={() => {
              setNewCatCode(`CAT-${productCategories.length + 1}`);
              setNewCatTitle('');
              setIsCatModalOpen(true);
            }}
            id="btn-add-category"
            className="flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-[#FBFBF9] text-[#171717] border border-[#E5E5DF] rounded-lg text-xs font-semibold transition whitespace-nowrap"
          >
            <Tag className="w-3.5 h-3.5 text-[#5C5C57]" />
            <span>گروه کالا</span>
          </button>
        </div>
      </div>

      {stocktakingBanner && (
        <div className="p-3.5 bg-[#ECF5F3] border border-[#C6E2DC] rounded-xl flex items-center justify-between text-xs text-[#0F5C52] font-semibold">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-[#0F5C52] shrink-0" />
            <span>{stocktakingBanner}</span>
          </div>
          <button onClick={() => setStocktakingBanner(null)} className="text-[#0F5C52] hover:opacity-75">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Cohesive Horizontal Ledger Strip */}
      <div className="bg-white rounded-xl border border-[#E5E5DF] grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-[#EFEFEA]">
        <div className="p-4">
          <div className="text-[11px] font-medium text-[#5C5C57]">ارزش موجودی (بهای خرید)</div>
          <div className="text-base sm:text-lg font-bold text-[#171717] font-mono tabular-nums mt-1">
            {formatCurrency(totalInventoryValue, settings.currency)}
          </div>
        </div>
        <div className="p-4">
          <div className="text-[11px] font-medium text-[#5C5C57]">جمع اقلام موجود</div>
          <div className="text-base sm:text-lg font-bold text-[#171717] font-mono tabular-nums mt-1">
            {totalItemsCount} واحد{' '}
            <span className="text-xs font-sans font-normal text-[#8A8A82]">({products.length} ردیف)</span>
          </div>
        </div>
        <div className="p-4">
          <div className="text-[11px] font-medium text-[#5C5C57]">زیر نقطه سفارش</div>
          <div className="text-base sm:text-lg font-bold text-[#B91C1C] font-mono tabular-nums mt-1">
            {products.filter((p) => p.stockQuantity <= p.reorderPoint).length} قلم کالا
          </div>
        </div>
      </div>

      {/* Table & Filtering */}
      <div className="bg-white rounded-xl border border-[#E5E5DF] overflow-hidden">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 p-4 border-b border-[#EFEFEA]">
          {/* Neutral Segmented Category Tabs */}
          <div className="inline-flex items-center p-1 bg-[#EFEFEA] rounded-xl gap-0.5 overflow-x-auto max-w-full text-xs">
            <button
              onClick={() => setSelectedCategoryFilter('all')}
              className={`px-3 py-1.5 rounded-lg font-semibold transition flex items-center gap-1.5 whitespace-nowrap ${
                selectedCategoryFilter === 'all'
                  ? 'bg-white text-[#171717] shadow-xs'
                  : 'text-[#5C5C57] hover:text-[#171717]'
              }`}
            >
              <span>همه گروه‌ها</span>
              <span className="font-mono text-[11px] text-[#8A8A82] tabular-nums">
                {products.length}
              </span>
            </button>

            {productCategories.map((cat) => (
              <button
                key={cat.id}
                onClick={() => setSelectedCategoryFilter(cat.id)}
                className={`px-3 py-1.5 rounded-lg font-semibold transition flex items-center gap-1.5 whitespace-nowrap ${
                  selectedCategoryFilter === cat.id
                    ? 'bg-white text-[#171717] shadow-xs'
                    : 'text-[#5C5C57] hover:text-[#171717]'
                }`}
              >
                <span>{cat.title}</span>
                <span className="mr-1.5 text-[10px] px-1.5 py-0.2 rounded-full bg-slate-200 text-slate-800">
                  {products.filter((p) => p.categoryId === cat.id).length}
                </span>
              </button>
            ))}
          </div>

          {/* Search Box */}
          <div className="relative w-full md:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="جستجوی نام کالا، بارکد یا کد..."
              className="w-full pl-3 pr-9 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl outline-hidden focus:bg-white focus:border-amber-500"
            />
          </div>
        </div>

        {/* Products Table */}
        <PinchZoomReportWrapper contentMinWidth={780}>
          <table className="w-full text-right text-xs">
            <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
              <tr>
                <th className="py-3 px-3 font-mono w-24">کد کالا</th>
                <th className="py-3 px-3 min-w-[220px]">عنوان کالا / خدمت</th>
                <th className="py-3 px-3 w-32">گروه کالا</th>
                <th className="py-3 px-3 w-20 text-center">واحد</th>
                <th className="py-3 px-3 text-left w-32">قیمت خرید ({settings.currency})</th>
                <th className="py-3 px-3 text-left w-32">قیمت فروش ({settings.currency})</th>
                <th className="py-3 px-3 text-center w-24">اول دوره</th>
                <th className="py-3 px-3 text-center w-28">موجودی فعلی انبار</th>
                <th className="py-3 px-3 text-center w-36">کاردکس و عملیات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-medium">
              {filteredProducts.map((p) => {
                const isLowStock = p.stockQuantity <= p.reorderPoint;
                const cardex = calculateProductCardex(p, invoices);

                return (
                  <tr key={p.id} className="hover:bg-slate-50/80 transition">
                    <td className="py-3 px-3 font-mono font-bold text-slate-700">{p.code}</td>
                    <td className="py-3 px-3">
                      <div className="font-bold text-slate-900">{p.title}</div>
                      {p.barcode && <div className="text-[11px] text-slate-400 font-mono">بارکد: {p.barcode}</div>}
                    </td>
                    <td className="py-3 px-3">
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 text-slate-700">
                          {p.categoryTitle}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                            getProductKind(p) === 'yarn'
                              ? 'bg-amber-50 text-amber-800 border border-amber-200'
                              : getProductKind(p) === 'fabric'
                              ? 'bg-[#ECF5F3] text-[#0F5C52] border border-[#C6E2DC]'
                              : 'bg-slate-50 text-slate-600'
                          }`}
                        >
                          {getProductKindLabel(getProductKind(p))}
                        </span>
                      </div>
                    </td>
                    <td className="py-3 px-3 text-center text-slate-700 font-semibold whitespace-nowrap">
                      {getProductDisplayUnit(p)}
                    </td>
                    <td className="py-3 px-3 font-mono text-slate-700 text-left">
                      {formatCurrency(cardex.effectiveBuyPrice, settings.currency)}
                    </td>
                    <td className="py-3 px-3 font-mono font-bold text-slate-900 text-left">
                      {formatCurrency(p.salePrice, settings.currency)}
                    </td>
                    <td className="py-3 px-3 text-center font-mono font-semibold text-indigo-700">
                      {cardex.initialStock > 0 ? `${cardex.initialStock} ${p.unit}` : '۰'}
                    </td>
                    <td className="py-3 px-3 text-center">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-mono font-bold text-xs ${
                          isLowStock
                            ? 'bg-rose-50 text-rose-700 border border-rose-200'
                            : 'bg-emerald-50 text-emerald-700'
                        }`}
                      >
                        {isLowStock && <AlertTriangle className="w-3 h-3 text-rose-500" />}
                        <span>
                          {p.stockQuantity} {p.unit}
                        </span>
                      </span>
                    </td>
                    <td className="py-3 px-3 text-center">
                      <div className="flex items-center justify-center gap-1.5">
                        <button
                          onClick={() => setSelectedProductForCardex(p)}
                          title="مشاهده کاردکس انبار"
                          className="flex items-center gap-1 px-2 py-1 bg-amber-50 hover:bg-amber-100 text-amber-800 rounded-lg text-xs font-semibold transition"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          <span>کاردکس</span>
                        </button>
                        <button
                          onClick={() => openEditProductModal(p)}
                          title="ویرایش کالا"
                          className="p-1 text-slate-500 hover:text-amber-600 hover:bg-amber-50 rounded-lg"
                        >
                          <Edit2 className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => handleDeleteProduct(p)}
                          title="حذف کالا"
                          className="p-1 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-lg"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </PinchZoomReportWrapper>
      </div>

      {/* Add / Edit Product Modal */}
      {isProductModalOpen && (
        <div className="fixed inset-0 bg-[#171717]/45 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4 z-50 overflow-hidden">
          <div className="bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl w-full max-w-xl max-h-[94dvh] sm:max-h-[90dvh] flex flex-col border border-[#E5E5DF] overflow-hidden">
            <div className="flex items-center justify-between border-b border-[#EFEFEA] bg-[#FBFBF9] px-4 py-3 shrink-0">
              <h3 className="font-bold text-[#171717] text-sm truncate">
                {productToEdit ? `ویرایش ${productToEdit.title}` : 'تعریف کالای جدید در انبار'}
              </h3>
              <button type="button" onClick={() => setIsProductModalOpen(false)} className="p-1 text-[#8A8A82] hover:text-[#171717] rounded-lg shrink-0">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveProduct} className="flex flex-col flex-1 min-h-0 overflow-hidden text-xs">
              <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">کد کالا</label>
                  <input
                    type="text"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 font-mono font-bold text-left"
                    required
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">بارکد کالا</label>
                  <input
                    type="text"
                    value={barcode}
                    onChange={(e) => setBarcode(e.target.value)}
                    placeholder="626..."
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 font-mono text-left"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">عنوان کالا / خدمات</label>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="مثال: لپ‌تاپ لنوو مدل ThinkPad..."
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 font-medium"
                    required
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">گروه کالا</label>
                  <select
                    value={categoryId}
                    onChange={(e) => setCategoryId(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 font-medium"
                    required
                  >
                    {productCategories.length === 0 ? (
                      <option value="default-general">کالاهای عمومی و تجاری (ایجاد خودکار)</option>
                    ) : (
                      productCategories.map((cat) => (
                        <option key={cat.id} value={cat.id}>
                          {cat.title}
                        </option>
                      ))
                    )}
                  </select>
                </div>
              </div>

              {/* Selectable Product Kind & Standardized Units (No Free-Text Typing) */}
              <div className="p-3 bg-[#FBFBF9] border border-[#E5E5DF] rounded-xl space-y-2.5">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1.5">
                    نوع کالا و واحدهای شمارش (انتخابی)
                  </label>
                  <div className="grid grid-cols-3 gap-1 p-1 bg-[#EFEFEA] rounded-xl">
                    {([
                      { id: 'fabric', label: 'پارچه (کیلوگرم + طاقه/کامپکت)' },
                      { id: 'yarn', label: 'نخ (کیلوگرم + کارتن)' },
                      { id: 'other', label: 'سایر کالاها' },
                    ] as const).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => handleSelectProductKind(opt.id)}
                        className={`py-1.5 px-2 rounded-lg font-semibold text-[11px] transition ${
                          productKind === opt.id
                            ? 'bg-white text-[#0F5C52] shadow-2xs border border-[#C6E2DC]'
                            : 'text-[#5C5C57] hover:text-[#171717]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {productKind === 'fabric' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        واحد وزن (همیشه ثابت)
                      </label>
                      <div className="w-full bg-[#ECF5F3] border border-[#C6E2DC] text-[#0F5C52] rounded-lg px-3 py-2 text-center font-bold">
                        کیلوگرم (واحد اصلی وزن)
                      </div>
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        واحد بسته‌بندی (قابل جابجایی)
                      </label>
                      <div className="grid grid-cols-2 gap-1 p-1 bg-[#EFEFEA] rounded-lg">
                        {FABRIC_SECONDARY_UNITS.map((u) => (
                          <button
                            key={u}
                            type="button"
                            onClick={() => setSecondaryUnit(u)}
                            className={`py-1.5 rounded-md text-xs font-bold transition ${
                              secondaryUnit === u
                                ? 'bg-[#0F5C52] text-white'
                                : 'text-[#5C5C57] hover:text-[#171717]'
                            }`}
                          >
                            {u}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {productKind === 'yarn' && (
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="bg-amber-50 border border-amber-200 text-amber-900 rounded-lg px-3 py-2 text-center font-bold">
                      واحد اصلی: کیلوگرم
                    </div>
                    <div className="bg-amber-50 border border-amber-200 text-amber-900 rounded-lg px-3 py-2 text-center font-bold">
                      واحد بسته‌بندی: کارتن
                    </div>
                  </div>
                )}

                {productKind === 'other' && (
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        واحد اصلی (انتخابی)
                      </label>
                      <select
                        value={unit}
                        onChange={(e) => setUnit(e.target.value)}
                        className="w-full bg-white border border-slate-300 rounded-lg p-2 text-center font-semibold"
                        required
                      >
                        {GENERAL_SELECTABLE_UNITS.map((u) => (
                          <option key={u} value={u}>
                            {u}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        واحد فرعی (اختیاری)
                      </label>
                      <select
                        value={secondaryUnit}
                        onChange={(e) => setSecondaryUnit(e.target.value)}
                        className="w-full bg-white border border-slate-300 rounded-lg p-2 text-center font-semibold"
                      >
                        {GENERAL_SECONDARY_UNITS.map((u) => (
                          <option key={u || 'none'} value={u}>
                            {u || 'بدون واحد فرعی'}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">قیمت خرید ({settings.currency})</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    dir="ltr"
                    value={formatNumberWithCommas(buyPrice)}
                    onFocus={(e) => e.target.select()}
                    onChange={(e) => setBuyPrice(parseNumberFromInput(e.target.value))}
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 font-mono font-bold text-left"
                    required
                  />
                  {buyPrice > 0 && (
                    <div className="text-[10px] text-amber-800 mt-0.5 font-medium">
                      {numberToWordsPersian(buyPrice)} {settings.currency}
                    </div>
                  )}
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">قیمت فروش ({settings.currency})</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    dir="ltr"
                    value={formatNumberWithCommas(salePrice)}
                    onFocus={(e) => e.target.select()}
                    onChange={(e) => setSalePrice(parseNumberFromInput(e.target.value))}
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 font-mono text-left font-bold"
                    required
                  />
                  {salePrice > 0 && (
                    <div className="text-[10px] text-emerald-700 mt-0.5 font-medium">
                      {numberToWordsPersian(salePrice)} {settings.currency}
                    </div>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">موجودی اول دوره در انبار</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    dir="ltr"
                    value={formatNumberWithCommas(stockQuantity)}
                    onFocus={(e) => e.target.select()}
                    onChange={(e) => setStockQuantity(parseNumberFromInput(e.target.value))}
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 font-mono text-center font-bold"
                    required
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">نقطه سفارش بحرانی (حداقل)</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    dir="ltr"
                    value={formatNumberWithCommas(reorderPoint)}
                    onFocus={(e) => e.target.select()}
                    onChange={(e) => setReorderPoint(parseNumberFromInput(e.target.value))}
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 font-mono text-center"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">توضیحات و مشخصات فنی</label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2"
                />
              </div>

              </div>

              <div className="shrink-0 flex justify-end gap-2 px-4 py-2.5 bg-[#FBFBF9] border-t border-[#E5E5DF] pb-safe">
                <button
                  type="button"
                  onClick={() => setIsProductModalOpen(false)}
                  className="px-4 py-2 text-[#5C5C57] hover:bg-[#F2F2EE] rounded-xl font-medium"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-xl font-semibold"
                >
                  ذخیره کالا
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Category Modal */}
      {isCatModalOpen && (
        <div className="fixed inset-0 bg-[#171717]/45 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4 z-50 overflow-hidden">
          <div className="bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl w-full max-w-md max-h-[94dvh] sm:max-h-[90dvh] flex flex-col border border-[#E5E5DF] overflow-hidden">
            <div className="flex items-center justify-between border-b border-[#EFEFEA] bg-[#FBFBF9] px-4 py-3 shrink-0">
              <h3 className="font-bold text-[#171717] text-sm">تعریف گروه جدید کالا</h3>
              <button type="button" onClick={() => setIsCatModalOpen(false)} className="p-1 text-[#8A8A82] hover:text-[#171717] rounded-lg">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveCategory} className="flex flex-col flex-1 min-h-0 overflow-hidden text-xs">
              <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 space-y-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">کد گروه کالا</label>
                <input
                  type="text"
                  value={newCatCode}
                  onChange={(e) => setNewCatCode(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 font-mono font-bold"
                  required
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">عنوان گروه کالا</label>
                <input
                  type="text"
                  value={newCatTitle}
                  onChange={(e) => setNewCatTitle(e.target.value)}
                  placeholder="مثال: کالای دیجیتال، قطعات یدکی..."
                  className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 font-medium"
                  required
                />
              </div>

              </div>

              <div className="shrink-0 flex justify-end gap-2 px-4 py-2.5 bg-[#FBFBF9] border-t border-[#E5E5DF] pb-safe">
                <button
                  type="button"
                  onClick={() => setIsCatModalOpen(false)}
                  className="px-4 py-2 text-[#5C5C57] hover:bg-[#F2F2EE] rounded-xl font-medium transition"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-xl font-semibold transition"
                >
                  ثبت گروه کالا
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Stocktaking (انبارگردانی) Modal */}
      {isStocktakingModalOpen && (
        <div className="fixed inset-0 bg-[#171717]/45 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-3 z-50 overflow-hidden">
          <div className="bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl w-full max-w-4xl max-h-[94dvh] sm:max-h-[92dvh] flex flex-col border border-[#E5E5DF] overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E5E5DF] flex items-center justify-between bg-[#FBFBF9] rounded-t-2xl">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-[#ECF5F3] border border-[#C6E2DC] text-[#0F5C52] flex items-center justify-center">
                  <ClipboardCheck className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-[#171717] text-sm">
                    انبارگردانی، شمارش فیزیکی و صدور سند تعدیل موجودی انبار
                  </h3>
                  <span className="text-[11px] text-[#5C5C57]">
                    مقایسه موجودی سیستم با شمارش فیزیکی انبار و ثبت خودکار کسری یا اضافات در کاردکس و حسابداری
                  </span>
                </div>
              </div>
              <button
                onClick={() => setIsStocktakingModalOpen(false)}
                className="text-[#5C5C57] hover:text-[#171717] hover:bg-[#EFEFEA] rounded-lg p-1.5 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="px-4 sm:px-5 pt-3 border-b border-[#EFEFEA] bg-[#FBFBF9] flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex p-1 bg-[#EFEFEA] rounded-xl gap-1">
                <button
                  type="button"
                  onClick={() => setStocktakingMode('labels')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition ${
                    stocktakingMode === 'labels'
                      ? 'bg-white text-[#0F5C52] shadow-2xs'
                      : 'text-[#5C5C57] hover:text-[#171717]'
                  }`}
                >
                  <QrCode className="w-3.5 h-3.5" />
                  <span>انبارگردانی با اسکن لیبل QR</span>
                </button>
                <button
                  type="button"
                  onClick={() => setStocktakingMode('manual')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition ${
                    stocktakingMode === 'manual'
                      ? 'bg-white text-[#0F5C52] shadow-2xs'
                      : 'text-[#5C5C57] hover:text-[#171717]'
                  }`}
                >
                  <ClipboardCheck className="w-3.5 h-3.5" />
                  <span>شمارش دستی مقداری (نخ / عمومی)</span>
                </button>
              </div>
              <div className="pb-2 text-[11px] text-[#5C5C57]">
                {stocktakingMode === 'labels'
                  ? 'اسکن طاقه و کامپکت با دوربین گوشی یا بارکدخوان'
                  : 'ثبت مستقیم موجودی شمارش‌شده کالاهای بدون لیبل'}
              </div>
            </div>

            {stocktakingMode === 'labels' ? (
              <div className="p-4 sm:p-5 overflow-y-auto">
                <WarehouseStocktakingView compact />
              </div>
            ) : (
            <form onSubmit={handleConfirmStocktaking} className="p-5 overflow-y-auto space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-slate-50 p-3 rounded-xl border border-slate-200">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">تاریخ صورتجلسه انبارگردانی</label>
                  <ShamsiDateInput
                    value={stocktakingDate}
                    onChange={setStocktakingDate}
                    className="w-full bg-white border border-slate-300 rounded-lg p-2 font-mono text-center font-bold"
                    required
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">شرح کلی صورتجلسه انبارگردانی</label>
                  <input
                    type="text"
                    value={stocktakingNotes}
                    onChange={(e) => setStocktakingNotes(e.target.value)}
                    placeholder="مثال: شمارش فیزیکی پایان ماه انبار مرکزی..."
                    className="w-full bg-white border border-slate-300 rounded-lg p-2 font-medium"
                  />
                </div>
              </div>

              <PinchZoomReportWrapper contentMinWidth={720} className="border border-slate-200 rounded-xl">
                <table className="w-full text-right text-xs">
                  <thead className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200">
                    <tr>
                      <th className="py-2.5 px-3 w-24 font-mono">کد کالا</th>
                      <th className="py-2.5 px-3">نام کالا</th>
                      <th className="py-2.5 px-3 text-center w-28">موجودی سیستم</th>
                      <th className="py-2.5 px-3 text-center w-32">شمارش فیزیکی</th>
                      <th className="py-2.5 px-3 text-center w-28">مغایرت (اضافه/کسری)</th>
                      <th className="py-2.5 px-3 text-left w-36">ارزش ریالی مغایرت</th>
                      <th className="py-2.5 px-3 min-w-[160px]">علت مغایرت / توضیح</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {products.map((p) => {
                      const counted = countedQuantities[p.id] ?? p.stockQuantity;
                      const diff = Number((counted - p.stockQuantity).toFixed(3));
                      const diffVal = diff * (p.buyPrice || 0);

                      return (
                        <tr key={p.id} className={diff !== 0 ? 'bg-indigo-50/40' : 'hover:bg-slate-50'}>
                          <td className="py-2.5 px-3 font-mono font-bold text-slate-700">{p.code}</td>
                          <td className="py-2.5 px-3 font-bold text-slate-900">{p.title}</td>
                          <td className="py-2.5 px-3 text-center font-mono font-semibold text-slate-600">
                            {p.stockQuantity} {p.unit}
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              dir="ltr"
                              value={counted}
                              onFocus={(e) => e.target.select()}
                              onChange={(e) =>
                                setCountedQuantities((prev) => ({
                                  ...prev,
                                  [p.id]: Math.max(0, parseFloat(e.target.value) || 0),
                                }))
                              }
                              className="w-24 bg-white border border-slate-300 focus:border-indigo-600 rounded-lg p-1.5 font-mono font-bold text-center"
                            />
                          </td>
                          <td className="py-2.5 px-3 text-center font-mono font-bold">
                            {diff === 0 ? (
                              <span className="text-slate-400">بدون مغایرت</span>
                            ) : diff > 0 ? (
                              <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                                +{diff} اضافه
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800">
                                {diff} کسری
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-left font-mono font-bold">
                            {diff === 0 ? (
                              <span className="text-slate-400">0</span>
                            ) : (
                              <span className={diff > 0 ? 'text-emerald-700' : 'text-rose-700'}>
                                {diff > 0 ? '+' : ''}
                                {formatCurrency(diffVal, settings.currency)}
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3">
                            <input
                              type="text"
                              value={countedReasons[p.id] || ''}
                              onChange={(e) =>
                                setCountedReasons((prev) => ({
                                  ...prev,
                                  [p.id]: e.target.value,
                                }))
                              }
                              placeholder="توضیح کسری یا اضافه..."
                              className="w-full bg-white border border-slate-200 rounded-lg p-1.5 text-xs"
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </PinchZoomReportWrapper>

              <div className="flex items-center justify-between pt-3 border-t border-[#E5E5DF]">
                <div className="text-[#5C5C57]">
                  تعداد اقلام دارای مغایرت:{' '}
                  <strong className="font-mono text-[#0F5C52]">
                    {products.filter((p) => (countedQuantities[p.id] ?? p.stockQuantity) !== p.stockQuantity).length}
                  </strong>{' '}
                  قلم کالا
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIsStocktakingModalOpen(false)}
                    className="px-4 py-2 text-[#5C5C57] hover:bg-[#F2F2EE] rounded-xl font-medium transition"
                  >
                    انصراف
                  </button>
                  <button
                    type="submit"
                    className="px-5 py-2 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-xl font-semibold transition"
                  >
                    ثبت صورتجلسه انبارگردانی و صدور سند تعدیل
                  </button>
                </div>
              </div>
            </form>
            )}
          </div>
        </div>
      )}

      {/* Product Cardex Modal */}
      {selectedProductForCardex && (
        <ProductCardexModal
          product={selectedProductForCardex}
          onClose={() => setSelectedProductForCardex(null)}
        />
      )}
    </div>
  );
};
