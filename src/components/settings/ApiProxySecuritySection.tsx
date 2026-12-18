import React, { useCallback, useEffect, useState } from 'react';
import {
  ShieldCheck,
  ShieldAlert,
  Globe,
  KeyRound,
  ScrollText,
  Plus,
  Trash2,
  Edit3,
  Play,
  Copy,
  Check,
  RefreshCw,
  Ban,
  AlertCircle,
  CheckCircle2,
  Loader2,
  Lock,
  ArrowUpRight,
  ArrowDownLeft,
  X,
} from 'lucide-react';
import { getApiUrl } from '../../utils/apiConfig';
import { getAuthHeaders } from '../../utils/authSessionStore';

interface ProxyStatus {
  ok: boolean;
  mode: string;
  encryptionSource: 'env' | 'ephemeral';
  allowHttpUpstream: boolean;
  allowedHosts: string[];
  corsAllowlistConfigured: boolean;
  activeRoutes: number;
  activeApiKeys: number;
  totalLogs: number;
  availableScopes: string[];
  pgMode?: string;
}

interface ProxyRoute {
  id: string;
  name: string;
  slug: string;
  targetUrl: string;
  allowedMethods: string[];
  authType: 'none' | 'bearer' | 'header_key' | 'basic';
  authHeaderName: string;
  secretConfigured: boolean;
  secretMask: string;
  timeoutMs: number;
  rateLimitPerMin: number;
  isActive: boolean;
  description: string;
  lastUsedAt: string | null;
}

interface ApiKeyItem {
  id: string;
  name: string;
  keyPrefix: string;
  scopes: string[];
  rateLimitPerMin: number;
  expiresAt: string | null;
  isActive: boolean;
  createdBy: string;
  createdAt: string;
  lastUsedAt: string | null;
  lastIp: string | null;
}

interface ProxyLogItem {
  id: string;
  direction: 'inbound' | 'outbound';
  route_slug: string;
  method: string;
  status_code: number;
  latency_ms: number;
  actor: string;
  client_ip: string;
  error_summary: string;
  created_at: string;
}

const SCOPE_LABELS: Record<string, string> = {
  'read:summary': 'خلاصه مالی و تراز',
  'read:contacts': 'فهرست اشخاص و مشتریان',
  'read:products': 'فهرست کالاها و موجودی',
  'read:invoices': 'فهرست فاکتورها',
  'read:cheques': 'فهرست چک‌ها',
  'read:reports': 'گزارش بدهکاران و بستانکاران',
  'proxy:outbound': 'اجرای مسیرهای پراکسی خروجی',
};

const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;

type TabKey = 'routes' | 'keys' | 'logs' | 'security';

export const ApiProxySecuritySection: React.FC = () => {
  const [activeTab, setActiveTab] = useState<TabKey>('routes');
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [status, setStatus] = useState<ProxyStatus | null>(null);
  const [routes, setRoutes] = useState<ProxyRoute[]>([]);
  const [keys, setKeys] = useState<ApiKeyItem[]>([]);
  const [logs, setLogs] = useState<ProxyLogItem[]>([]);

  // Route form state
  const [showRouteForm, setShowRouteForm] = useState(false);
  const [editingRouteId, setEditingRouteId] = useState<string | null>(null);
  const [rName, setRName] = useState('');
  const [rSlug, setRSlug] = useState('');
  const [rUrl, setRUrl] = useState('');
  const [rMethods, setRMethods] = useState<string[]>(['GET', 'POST']);
  const [rAuthType, setRAuthType] = useState<'none' | 'bearer' | 'header_key' | 'basic'>('none');
  const [rAuthHeader, setRAuthHeader] = useState('X-API-Key');
  const [rAuthSecret, setRAuthSecret] = useState('');
  const [rTimeout, setRTimeout] = useState(10000);
  const [rRateLimit, setRRateLimit] = useState(30);
  const [rActive, setRActive] = useState(true);
  const [rDesc, setRDesc] = useState('');
  const [confirmDeleteRouteId, setConfirmDeleteRouteId] = useState<string | null>(null);

  // Route test state
  const [testingRoute, setTestingRoute] = useState<ProxyRoute | null>(null);
  const [testMethod, setTestMethod] = useState('GET');
  const [testSubPath, setTestSubPath] = useState('');
  const [testBody, setTestBody] = useState('');
  const [testRunning, setTestRunning] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; status?: number; latencyMs?: number; body: string } | null>(null);

  // Key form state
  const [showKeyForm, setShowKeyForm] = useState(false);
  const [kName, setKName] = useState('');
  const [kScopes, setKScopes] = useState<string[]>(['read:summary', 'read:contacts']);
  const [kRateLimit, setKRateLimit] = useState(60);
  const [kExpiresDays, setKExpiresDays] = useState(90);
  const [newlyCreatedKey, setNewlyCreatedKey] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);
  const [confirmDeleteKeyId, setConfirmDeleteKeyId] = useState<string | null>(null);

  const notify = (type: 'success' | 'error', text: string) => {
    setFeedback({ type, text });
    window.setTimeout(() => {
      setFeedback((prev) => (prev?.text === text ? null : prev));
    }, 5000);
  };

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const headers = getAuthHeaders();
      const [stRes, rtRes, kyRes, lgRes] = await Promise.all([
        fetch(getApiUrl('/api/proxy/status'), { headers, cache: 'no-store' }),
        fetch(getApiUrl('/api/proxy/routes'), { headers, cache: 'no-store' }),
        fetch(getApiUrl('/api/proxy/keys'), { headers, cache: 'no-store' }),
        fetch(getApiUrl('/api/proxy/logs?limit=60'), { headers, cache: 'no-store' }),
      ]);

      if (stRes.ok) {
        const d = await stRes.json();
        if (d.ok) setStatus(d);
      }
      if (rtRes.ok) {
        const d = await rtRes.json();
        if (d.ok && Array.isArray(d.routes)) setRoutes(d.routes);
      }
      if (kyRes.ok) {
        const d = await kyRes.json();
        if (d.ok && Array.isArray(d.keys)) setKeys(d.keys);
      }
      if (lgRes.ok) {
        const d = await lgRes.json();
        if (d.ok && Array.isArray(d.logs)) setLogs(d.logs);
      }
    } catch {
      notify('error', 'خطا در دریافت اطلاعات درگاه امن API از سرور.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const resetRouteForm = () => {
    setEditingRouteId(null);
    setRName('');
    setRSlug('');
    setRUrl('');
    setRMethods(['GET', 'POST']);
    setRAuthType('none');
    setRAuthHeader('X-API-Key');
    setRAuthSecret('');
    setRTimeout(10000);
    setRRateLimit(30);
    setRActive(true);
    setRDesc('');
    setShowRouteForm(false);
  };

  const openEditRoute = (rt: ProxyRoute) => {
    setEditingRouteId(rt.id);
    setRName(rt.name);
    setRSlug(rt.slug);
    setRUrl(rt.targetUrl);
    setRMethods(rt.allowedMethods.length ? rt.allowedMethods : ['GET']);
    setRAuthType(rt.authType);
    setRAuthHeader(rt.authHeaderName || 'X-API-Key');
    setRAuthSecret('');
    setRTimeout(rt.timeoutMs);
    setRRateLimit(rt.rateLimitPerMin);
    setRActive(rt.isActive);
    setRDesc(rt.description || '');
    setShowRouteForm(true);
    setTestingRoute(null);
  };

  const toggleMethod = (m: string) => {
    setRMethods((prev) =>
      prev.includes(m) ? (prev.length > 1 ? prev.filter((x) => x !== m) : prev) : [...prev, m]
    );
  };

  const handleSaveRoute = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        name: rName.trim(),
        slug: rSlug.trim().toLowerCase(),
        targetUrl: rUrl.trim(),
        allowedMethods: rMethods,
        authType: rAuthType,
        authHeaderName: rAuthHeader.trim() || 'X-API-Key',
        authSecret: rAuthSecret.trim(),
        timeoutMs: Number(rTimeout) || 10000,
        rateLimitPerMin: Number(rRateLimit) || 30,
        isActive: rActive,
        description: rDesc.trim(),
      };
      const url = editingRouteId
        ? getApiUrl(`/api/proxy/routes/${encodeURIComponent(editingRouteId)}`)
        : getApiUrl('/api/proxy/routes');
      const res = await fetch(url, {
        method: editingRouteId ? 'PUT' : 'POST',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        notify('error', data.error || 'خطا در ذخیره مسیر پراکسی.');
        return;
      }
      notify('success', editingRouteId ? 'مسیر پراکسی بروزرسانی شد.' : 'مسیر پراکسی جدید ثبت شد.');
      resetRouteForm();
      void loadAll();
    } catch {
      notify('error', 'خطای ارتباط با سرور هنگام ذخیره مسیر پراکسی.');
    }
  };

  const handleDeleteRoute = async (id: string) => {
    try {
      const res = await fetch(getApiUrl(`/api/proxy/routes/${encodeURIComponent(id)}`), {
        method: 'DELETE',
        headers: getAuthHeaders(),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        notify('error', data.error || 'خطا در حذف مسیر پراکسی.');
        return;
      }
      setConfirmDeleteRouteId(null);
      notify('success', 'مسیر پراکسی حذف شد.');
      void loadAll();
    } catch {
      notify('error', 'خطای ارتباط با سرور.');
    }
  };

  const handleRunTest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!testingRoute) return;
    setTestRunning(true);
    setTestResult(null);
    try {
      let parsedBody: unknown = undefined;
      if (testMethod !== 'GET' && testMethod !== 'DELETE' && testBody.trim()) {
        try {
          parsedBody = JSON.parse(testBody);
        } catch {
          setTestResult({ ok: false, body: 'فرمت JSON بدنه درخواست نامعتبر است.' });
          setTestRunning(false);
          return;
        }
      }
      const res = await fetch(getApiUrl(`/api/proxy/call/${encodeURIComponent(testingRoute.slug)}`), {
        method: 'POST',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          method: testMethod,
          subPath: testSubPath.trim(),
          body: parsedBody,
        }),
      });
      const data = await res.json().catch(() => ({}));
      const formatted =
        data.data !== undefined
          ? typeof data.data === 'string'
            ? data.data
            : JSON.stringify(data.data, null, 2)
          : data.error || JSON.stringify(data, null, 2);
      setTestResult({
        ok: Boolean(data.ok),
        status: data.upstreamStatus ?? res.status,
        latencyMs: data.latencyMs,
        body: String(formatted).slice(0, 4000),
      });
      void loadAll();
    } catch {
      setTestResult({ ok: false, body: 'خطا در فراخوانی تست پراکسی سرور.' });
    } finally {
      setTestRunning(false);
    }
  };

  const toggleScope = (s: string) => {
    setKScopes((prev) =>
      prev.includes(s) ? (prev.length > 1 ? prev.filter((x) => x !== s) : prev) : [...prev, s]
    );
  };

  const handleCreateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await fetch(getApiUrl('/api/proxy/keys'), {
        method: 'POST',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          name: kName.trim(),
          scopes: kScopes,
          rateLimitPerMin: Number(kRateLimit) || 60,
          expiresInDays: Number(kExpiresDays) || 0,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        notify('error', data.error || 'خطا در صدور کلید API.');
        return;
      }
      setNewlyCreatedKey(data.apiKey);
      setCopiedKey(false);
      setKName('');
      setShowKeyForm(false);
      notify('success', 'کلید API جدید صادر شد. آن را همین الان کپی و ذخیره کنید.');
      void loadAll();
    } catch {
      notify('error', 'خطای ارتباط با سرور.');
    }
  };

  const handleRevokeKey = async (id: string) => {
    try {
      const res = await fetch(getApiUrl(`/api/proxy/keys/${encodeURIComponent(id)}/revoke`), {
        method: 'POST',
        headers: getAuthHeaders(),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        notify('error', data.error || 'خطا در ابطال کلید.');
        return;
      }
      notify('success', 'کلید API باطل شد.');
      void loadAll();
    } catch {
      notify('error', 'خطای ارتباط با سرور.');
    }
  };

  const handleDeleteKey = async (id: string) => {
    try {
      const res = await fetch(getApiUrl(`/api/proxy/keys/${encodeURIComponent(id)}`), {
        method: 'DELETE',
        headers: getAuthHeaders(),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        notify('error', data.error || 'خطا در حذف کلید.');
        return;
      }
      setConfirmDeleteKeyId(null);
      notify('success', 'کلید API حذف شد.');
      void loadAll();
    } catch {
      notify('error', 'خطای ارتباط با سرور.');
    }
  };

  const handleCopyText = async (txt: string) => {
    try {
      await navigator.clipboard.writeText(txt);
      setCopiedKey(true);
      window.setTimeout(() => setCopiedKey(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const tabs: Array<{ id: TabKey; label: string; icon: React.ReactNode }> = [
    { id: 'routes', label: `پراکسی خروجی (${routes.length})`, icon: <Globe className="w-3.5 h-3.5" /> },
    { id: 'keys', label: `کلیدهای ورودی (${keys.length})`, icon: <KeyRound className="w-3.5 h-3.5" /> },
    { id: 'logs', label: `لاگ‌ها (${logs.length})`, icon: <ScrollText className="w-3.5 h-3.5" /> },
    { id: 'security', label: 'وضعیت سپر امنیتی', icon: <ShieldCheck className="w-3.5 h-3.5" /> },
  ];

  return (
    <section className="bg-white rounded-xl border border-[#E5E5DF] p-3.5 sm:p-4 space-y-3 text-xs">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#EFEFEA] pb-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-[#ECF5F3] text-[#0F5C52] border border-[#C6E2DC] flex items-center justify-center shrink-0">
            <Lock className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h3 className="font-bold text-[#171717] text-sm">
              درگاه اتصال امن API (فقط در حالت پراکسی سرور)
            </h3>
            <p className="text-[11px] text-[#5C5C57] mt-0.5 leading-relaxed">
              هیچ کلید یا توکن API در مرورگر ارسال نمی‌شود. تمام ارتباطات ورودی و خروجی از سرور مرکزی با رمزنگاری AES-256-GCM و سپر ضد SSRF عبور می‌کنند.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void loadAll()}
          disabled={loading}
          className="self-start sm:self-center flex items-center gap-1.5 px-3 py-1.5 bg-[#FBFBF9] hover:bg-[#F2F2EE] border border-[#E5E5DF] rounded-lg font-semibold text-[#171717] text-[11px] transition shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 text-[#0F5C52] ${loading ? 'animate-spin' : ''}`} />
          <span>بروزرسانی</span>
        </button>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`p-2.5 rounded-xl text-[11px] font-semibold flex items-center gap-2 border ${
            feedback.type === 'success'
              ? 'bg-[#ECF5F3] text-[#0F5C52] border-[#C6E2DC]'
              : 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span className="min-w-0 break-words">{feedback.text}</span>
        </div>
      )}

      {/* One-time Created API Key Banner */}
      {newlyCreatedKey && (
        <div className="p-3 bg-[#FFFBEB] border border-[#FCD34D] rounded-xl space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-1.5 font-bold text-[#92400E] text-xs">
              <KeyRound className="w-4 h-4 shrink-0" />
              <span>کلید API جدید صادر شد (فقط همین یک‌بار نمایش داده می‌شود)</span>
            </div>
            <button
              type="button"
              onClick={() => setNewlyCreatedKey(null)}
              className="text-[#92400E] hover:text-[#78350F] p-0.5"
              aria-label="بستن"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <code
              dir="ltr"
              className="flex-1 bg-white border border-[#FDE68A] rounded-lg px-2.5 py-2 font-mono text-[11px] text-[#171717] break-all select-all"
            >
              {newlyCreatedKey}
            </code>
            <button
              type="button"
              onClick={() => void handleCopyText(newlyCreatedKey)}
              className="flex items-center justify-center gap-1.5 px-3 py-2 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-lg font-semibold text-[11px] shrink-0"
            >
              {copiedKey ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedKey ? 'کپی شد' : 'کپی کلید'}</span>
            </button>
          </div>
          <p className="text-[10.5px] text-[#92400E]">
            در پایگاه‌داده فقط هش SHA-256 این کلید ذخیره شده است و پس از بستن این کادر قابل بازیابی نیست.
          </p>
        </div>
      )}

      {/* Tabs (wrap nicely on mobile, zero horizontal overflow) */}
      <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-1.5 bg-[#F7F7F5] p-1 rounded-xl border border-[#EFEFEA]">
        {tabs.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg font-semibold text-[11px] transition ${
                active
                  ? 'bg-white text-[#0F5C52] border border-[#E5E5DF] shadow-2xs'
                  : 'text-[#5C5C57] hover:text-[#171717]'
              }`}
            >
              {tab.icon}
              <span className="truncate">{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: Outbound Proxy Routes */}
      {activeTab === 'routes' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <p className="text-[11px] text-[#5C5C57]">
              سرویس‌های بیرونی (درگاه بانکی، پیامک، سامانه مودیان، انبار یا فروشگاه) را اینجا تعریف کنید تا با توکن رمزنگاری‌شده فقط از سرور صدا زده شوند.
            </p>
            <button
              type="button"
              onClick={() => {
                if (showRouteForm && !editingRouteId) {
                  resetRouteForm();
                } else {
                  resetRouteForm();
                  setShowRouteForm(true);
                }
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-lg font-semibold text-[11px] shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>افزودن مسیر پراکسی</span>
            </button>
          </div>

          {showRouteForm && (
            <form
              onSubmit={handleSaveRoute}
              className="p-3.5 bg-[#FBFBF9] border border-[#E5E5DF] rounded-xl space-y-3"
            >
              <div className="flex items-center justify-between border-b border-[#EFEFEA] pb-2">
                <span className="font-bold text-[#171717] text-xs">
                  {editingRouteId ? 'ویرایش مسیر پراکسی' : 'ثبت مسیر پراکسی خروجی جدید'}
                </span>
                <button type="button" onClick={resetRouteForm} className="text-[#8A8A82] hover:text-[#171717]">
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="ledger-label">نام نمایشی سرویس</label>
                  <input
                    type="text"
                    required
                    value={rName}
                    onChange={(e) => setRName(e.target.value)}
                    placeholder="مثال: وب‌سرویس پیامک یا نرخ ارز"
                    className="ledger-input"
                  />
                </div>
                <div>
                  <label className="ledger-label">شناسه یکتا (slug انگلیسی)</label>
                  <input
                    type="text"
                    dir="ltr"
                    required
                    disabled={Boolean(editingRouteId)}
                    value={rSlug}
                    onChange={(e) => setRSlug(e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, ''))}
                    placeholder="sms-gateway"
                    className="ledger-input font-mono text-left disabled:bg-[#F2F2EE]"
                  />
                </div>
              </div>

              <div>
                <label className="ledger-label">آدرس مقصد (فقط HTTPS)</label>
                <input
                  type="url"
                  dir="ltr"
                  required
                  value={rUrl}
                  onChange={(e) => setRUrl(e.target.value)}
                  placeholder="https://api.example.com/v1"
                  className="ledger-input font-mono text-left"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="ledger-label">نوع احراز هویت سرور</label>
                  <select
                    value={rAuthType}
                    onChange={(e) => setRAuthType(e.target.value as ProxyRoute['authType'])}
                    className="ledger-input"
                  >
                    <option value="none">بدون کلید</option>
                    <option value="bearer">Bearer Token</option>
                    <option value="header_key">هدر اختصاصی (API Key)</option>
                    <option value="basic">Basic Auth (user:pass)</option>
                  </select>
                </div>
                {rAuthType === 'header_key' && (
                  <div>
                    <label className="ledger-label">نام هدر</label>
                    <input
                      type="text"
                      dir="ltr"
                      value={rAuthHeader}
                      onChange={(e) => setRAuthHeader(e.target.value)}
                      placeholder="X-API-Key"
                      className="ledger-input font-mono text-left"
                    />
                  </div>
                )}
                {rAuthType !== 'none' && (
                  <div className={rAuthType === 'header_key' ? '' : 'sm:col-span-2'}>
                    <label className="ledger-label">
                      {editingRouteId ? 'توکن / کلید جدید (خالی = حفظ کلید قبلی)' : 'توکن / کلید یا ارجاع env:VAR_NAME'}
                    </label>
                    <input
                      type="password"
                      dir="ltr"
                      value={rAuthSecret}
                      onChange={(e) => setRAuthSecret(e.target.value)}
                      placeholder="env:MY_API_KEY یا مقدار واقعی"
                      className="ledger-input font-mono text-left"
                    />
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="ledger-label">متدهای مجاز</label>
                  <div className="flex flex-wrap gap-1 pt-1">
                    {HTTP_METHODS.map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => toggleMethod(m)}
                        className={`px-2 py-1 rounded-md font-mono text-[10px] font-bold border transition ${
                          rMethods.includes(m)
                            ? 'bg-[#0F5C52] text-white border-[#0F5C52]'
                            : 'bg-white text-[#5C5C57] border-[#E5E5DF]'
                        }`}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label className="ledger-label">مهلت پاسخ (ms)</label>
                  <input
                    type="number"
                    min={1000}
                    max={30000}
                    value={rTimeout}
                    onChange={(e) => setRTimeout(Number(e.target.value))}
                    className="ledger-input font-mono text-left"
                  />
                </div>
                <div>
                  <label className="ledger-label">سقف درخواست در دقیقه</label>
                  <input
                    type="number"
                    min={1}
                    max={600}
                    value={rRateLimit}
                    onChange={(e) => setRRateLimit(Number(e.target.value))}
                    className="ledger-input font-mono text-left"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-end">
                <div className="sm:col-span-2">
                  <label className="ledger-label">توضیحات (اختیاری)</label>
                  <input
                    type="text"
                    value={rDesc}
                    onChange={(e) => setRDesc(e.target.value)}
                    placeholder="کاربرد این اتصال در سازمان"
                    className="ledger-input"
                  />
                </div>
                <label className="flex items-center gap-2 p-2.5 bg-white border border-[#E5E5DF] rounded-xl cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rActive}
                    onChange={(e) => setRActive(e.target.checked)}
                    className="accent-[#0F5C52]"
                  />
                  <span className="font-semibold text-[#171717] text-[11px]">مسیر فعال است</span>
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={resetRouteForm}
                  className="px-3.5 py-2 bg-white border border-[#E5E5DF] rounded-lg font-semibold text-[#5C5C57]"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-lg font-semibold"
                >
                  {editingRouteId ? 'ذخیره تغییرات' : 'ثبت مسیر پراکسی'}
                </button>
              </div>
            </form>
          )}

          {routes.length === 0 ? (
            <div className="p-4 bg-[#FBFBF9] border border-dashed border-[#E5E5DF] rounded-xl text-center text-[#8A8A82] text-[11px]">
              هنوز هیچ مسیر پراکسی خروجی تعریف نشده است.
            </div>
          ) : (
            <div className="space-y-2">
              {routes.map((rt) => (
                <div
                  key={rt.id}
                  className="p-3 bg-[#FBFBF9] border border-[#E5E5DF] rounded-xl space-y-2"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-[#171717] text-xs">{rt.name}</span>
                        <code dir="ltr" className="font-mono text-[10.5px] text-[#0F5C52] font-semibold">
                          /api/proxy/call/{rt.slug}
                        </code>
                        <span
                          className={`text-[10px] font-semibold ${
                            rt.isActive ? 'text-[#15803D]' : 'text-[#8A8A82]'
                          }`}
                        >
                          {rt.isActive ? '• فعال' : '• غیرفعال'}
                        </span>
                      </div>
                      <div dir="ltr" className="font-mono text-[10.5px] text-[#5C5C57] break-all text-right sm:text-left">
                        {rt.targetUrl}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-[#8A8A82]">
                        <span>متدها: {rt.allowedMethods.join(', ')}</span>
                        <span>کلید: {rt.secretMask}</span>
                        <span>سقف: {rt.rateLimitPerMin}/دقیقه</span>
                        <span>مهلت: {rt.timeoutMs}ms</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setTestingRoute(rt);
                          setTestMethod(rt.allowedMethods[0] || 'GET');
                          setTestSubPath('');
                          setTestBody('');
                          setTestResult(null);
                          setShowRouteForm(false);
                        }}
                        className="flex items-center gap-1 px-2.5 py-1.5 bg-[#ECF5F3] hover:bg-[#DCECE8] text-[#0F5C52] border border-[#C6E2DC] rounded-lg font-semibold text-[11px]"
                      >
                        <Play className="w-3 h-3" />
                        <span>تست</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditRoute(rt)}
                        className="p-1.5 bg-white hover:bg-[#F2F2EE] border border-[#E5E5DF] rounded-lg text-[#5C5C57]"
                        aria-label="ویرایش"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      {confirmDeleteRouteId === rt.id ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => void handleDeleteRoute(rt.id)}
                            className="px-2 py-1 bg-[#B91C1C] text-white rounded-md text-[10px] font-semibold"
                          >
                            حذف
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteRouteId(null)}
                            className="px-2 py-1 bg-white border border-[#E5E5DF] rounded-md text-[10px]"
                          >
                            لغو
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteRouteId(rt.id)}
                          className="p-1.5 bg-white hover:bg-[#FEF2F2] border border-[#E5E5DF] hover:border-[#FECACA] rounded-lg text-[#B91C1C]"
                          aria-label="حذف"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Live Server-Side Test Panel */}
          {testingRoute && (
            <form
              onSubmit={handleRunTest}
              className="p-3.5 bg-white border border-[#0F5C52]/30 rounded-xl space-y-2.5"
            >
              <div className="flex items-center justify-between border-b border-[#EFEFEA] pb-2">
                <span className="font-bold text-[#0F5C52] text-xs">
                  تست زنده سمت سرور: {testingRoute.name} ({testingRoute.slug})
                </span>
                <button type="button" onClick={() => setTestingRoute(null)} className="text-[#8A8A82]">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <select
                  value={testMethod}
                  onChange={(e) => setTestMethod(e.target.value)}
                  className="ledger-input font-mono"
                >
                  {testingRoute.allowedMethods.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
                <input
                  type="text"
                  dir="ltr"
                  value={testSubPath}
                  onChange={(e) => setTestSubPath(e.target.value)}
                  placeholder="/sub-path (اختیاری)"
                  className="ledger-input sm:col-span-2 font-mono text-left"
                />
              </div>
              {testMethod !== 'GET' && testMethod !== 'DELETE' && (
                <textarea
                  rows={3}
                  dir="ltr"
                  value={testBody}
                  onChange={(e) => setTestBody(e.target.value)}
                  placeholder='{"key": "value"}'
                  className="ledger-input font-mono text-left text-[11px]"
                />
              )}
              <button
                type="submit"
                disabled={testRunning}
                className="flex items-center justify-center gap-1.5 px-4 py-2 bg-[#0F5C52] hover:bg-[#0B463E] disabled:opacity-60 text-white rounded-lg font-semibold text-[11px]"
              >
                {testRunning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
                <span>ارسال درخواست از طریق پراکسی سرور</span>
              </button>
              {testResult && (
                <div className="p-2.5 bg-[#FBFBF9] border border-[#E5E5DF] rounded-lg space-y-1">
                  <div className="flex items-center gap-3 text-[10.5px] font-mono">
                    <span className={testResult.ok ? 'text-[#15803D] font-bold' : 'text-[#B91C1C] font-bold'}>
                      {testResult.ok ? 'OK' : 'ERROR'} {testResult.status ? `• HTTP ${testResult.status}` : ''}
                    </span>
                    {testResult.latencyMs !== undefined && (
                      <span className="text-[#5C5C57]">{testResult.latencyMs}ms</span>
                    )}
                  </div>
                  <pre dir="ltr" className="text-[10.5px] font-mono text-[#171717] whitespace-pre-wrap break-all max-h-48 overflow-y-auto text-left">
                    {testResult.body}
                  </pre>
                </div>
              )}
            </form>
          )}
        </div>
      )}

      {/* TAB 2: Inbound Scoped API Keys */}
      {activeTab === 'keys' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <p className="text-[11px] text-[#5C5C57]">
              برای اتصال نرم‌افزارهای دیگر به <code dir="ltr" className="font-mono text-[#0F5C52]">/api/v1/*</code> کلید دارای دسترسی محدود و تاریخ انقضا صادر کنید.
            </p>
            <button
              type="button"
              onClick={() => setShowKeyForm((v) => !v)}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-lg font-semibold text-[11px] shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>صدور کلید API جدید</span>
            </button>
          </div>

          {showKeyForm && (
            <form
              onSubmit={handleCreateKey}
              className="p-3.5 bg-[#FBFBF9] border border-[#E5E5DF] rounded-xl space-y-3"
            >
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="sm:col-span-1">
                  <label className="ledger-label">نام نرم‌افزار / مصرف‌کننده</label>
                  <input
                    type="text"
                    required
                    value={kName}
                    onChange={(e) => setKName(e.target.value)}
                    placeholder="مثال: فروشگاه آنلاین"
                    className="ledger-input"
                  />
                </div>
                <div>
                  <label className="ledger-label">سقف درخواست در دقیقه</label>
                  <input
                    type="number"
                    min={1}
                    max={600}
                    value={kRateLimit}
                    onChange={(e) => setKRateLimit(Number(e.target.value))}
                    className="ledger-input font-mono text-left"
                  />
                </div>
                <div>
                  <label className="ledger-label">مدت اعتبار (روز، ۰ = دائم)</label>
                  <input
                    type="number"
                    min={0}
                    max={3650}
                    value={kExpiresDays}
                    onChange={(e) => setKExpiresDays(Number(e.target.value))}
                    className="ledger-input font-mono text-left"
                  />
                </div>
              </div>

              <div>
                <label className="ledger-label">دسترسی‌های مجاز (Scopes)</label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1">
                  {Object.entries(SCOPE_LABELS).map(([scopeKey, label]) => (
                    <label
                      key={scopeKey}
                      className="flex items-center gap-2 p-2 bg-white border border-[#E5E5DF] rounded-lg cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={kScopes.includes(scopeKey)}
                        onChange={() => toggleScope(scopeKey)}
                        className="accent-[#0F5C52]"
                      />
                      <span className="text-[11px] font-semibold text-[#171717]">{label}</span>
                      <code dir="ltr" className="mr-auto font-mono text-[9.5px] text-[#8A8A82]">
                        {scopeKey}
                      </code>
                    </label>
                  ))}
                </div>
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowKeyForm(false)}
                  className="px-3.5 py-2 bg-white border border-[#E5E5DF] rounded-lg font-semibold text-[#5C5C57]"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-lg font-semibold"
                >
                  صدور کلید امن
                </button>
              </div>
            </form>
          )}

          {keys.length === 0 ? (
            <div className="p-4 bg-[#FBFBF9] border border-dashed border-[#E5E5DF] rounded-xl text-center text-[#8A8A82] text-[11px]">
              هنوز کلید API ورودی صادر نشده است.
            </div>
          ) : (
            <div className="space-y-2">
              {keys.map((k) => {
                const expired = Boolean(k.expiresAt && new Date(k.expiresAt).getTime() < Date.now());
                return (
                  <div
                    key={k.id}
                    className="p-3 bg-[#FBFBF9] border border-[#E5E5DF] rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-[#171717] text-xs">{k.name}</span>
                        <code dir="ltr" className="font-mono text-[10.5px] text-[#5C5C57]">
                          {k.keyPrefix}
                        </code>
                        <span
                          className={`text-[10px] font-semibold ${
                            !k.isActive || expired ? 'text-[#B91C1C]' : 'text-[#15803D]'
                          }`}
                        >
                          {!k.isActive ? '• باطل‌شده' : expired ? '• منقضی‌شده' : '• فعال'}
                        </span>
                      </div>
                      <div className="text-[10px] text-[#5C5C57] break-words">
                        دسترسی‌ها: {k.scopes.map((s) => SCOPE_LABELS[s] || s).join('، ')}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] text-[#8A8A82] font-mono">
                        <span>{k.rateLimitPerMin} req/min</span>
                        <span>{k.expiresAt ? `انقضا: ${new Date(k.expiresAt).toLocaleDateString('fa-IR')}` : 'بدون انقضا'}</span>
                        {k.lastIp && <span>آخرین IP: {k.lastIp}</span>}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {k.isActive && (
                        <button
                          type="button"
                          onClick={() => void handleRevokeKey(k.id)}
                          className="flex items-center gap-1 px-2.5 py-1.5 bg-white hover:bg-[#FFFBEB] text-[#B45309] border border-[#E5E5DF] rounded-lg font-semibold text-[10.5px]"
                        >
                          <Ban className="w-3 h-3" />
                          <span>ابطال</span>
                        </button>
                      )}
                      {confirmDeleteKeyId === k.id ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => void handleDeleteKey(k.id)}
                            className="px-2 py-1 bg-[#B91C1C] text-white rounded-md text-[10px] font-semibold"
                          >
                            حذف
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteKeyId(null)}
                            className="px-2 py-1 bg-white border border-[#E5E5DF] rounded-md text-[10px]"
                          >
                            لغو
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteKeyId(k.id)}
                          className="p-1.5 bg-white hover:bg-[#FEF2F2] border border-[#E5E5DF] rounded-lg text-[#B91C1C]"
                          aria-label="حذف کلید"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: Proxy Audit Logs (Zero Horizontal Scroll) */}
      {activeTab === 'logs' && (
        <div className="space-y-2">
          {logs.length === 0 ? (
            <div className="p-4 bg-[#FBFBF9] border border-dashed border-[#E5E5DF] rounded-xl text-center text-[#8A8A82] text-[11px]">
              هنوز هیچ فراخوانی پراکسی ثبت نشده است.
            </div>
          ) : (
            <div className="max-h-72 overflow-y-auto space-y-1.5">
              {logs.map((lg) => {
                const okStatus = lg.status_code >= 200 && lg.status_code < 300;
                return (
                  <div
                    key={lg.id}
                    className="p-2.5 bg-[#FBFBF9] border border-[#EFEFEA] rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 text-[11px]"
                  >
                    <div className="flex items-center gap-2 flex-wrap min-w-0">
                      <span
                        className={`inline-flex items-center gap-0.5 font-semibold text-[10px] ${
                          lg.direction === 'outbound' ? 'text-[#0F5C52]' : 'text-[#1D4ED8]'
                        }`}
                      >
                        {lg.direction === 'outbound' ? (
                          <ArrowUpRight className="w-3 h-3" />
                        ) : (
                          <ArrowDownLeft className="w-3 h-3" />
                        )}
                        {lg.direction === 'outbound' ? 'خروجی' : 'ورودی'}
                      </span>
                      <span className="font-mono font-bold text-[#171717] text-[10.5px]">{lg.method}</span>
                      <code dir="ltr" className="font-mono text-[#5C5C57] text-[10.5px] break-all">
                        {lg.route_slug}
                      </code>
                      <span
                        className={`font-mono font-bold text-[10px] ${
                          okStatus ? 'text-[#15803D]' : 'text-[#B91C1C]'
                        }`}
                      >
                        HTTP {lg.status_code}
                      </span>
                    </div>
                    <div className="flex items-center gap-2.5 flex-wrap text-[10px] text-[#8A8A82] font-mono shrink-0">
                      <span>{lg.latency_ms}ms</span>
                      <span>{lg.actor}</span>
                      <span>{new Date(lg.created_at).toLocaleTimeString('fa-IR')}</span>
                    </div>
                    {lg.error_summary && (
                      <div className="w-full text-[10px] text-[#B91C1C] break-words sm:hidden">
                        {lg.error_summary}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: Security Posture */}
      {activeTab === 'security' && (
        <div className="space-y-3">
          {!status ? (
            <div className="p-4 text-center text-[#8A8A82] text-[11px]">در حال بارگذاری وضعیت امنیتی...</div>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                <div className="p-3 bg-[#FBFBF9] border border-[#E5E5DF] rounded-xl space-y-1">
                  <div className="text-[10px] text-[#8A8A82]">حالت اتصال API</div>
                  <div className="font-bold text-[#0F5C52] flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4" />
                    <span>فقط پراکسی سمت سرور</span>
                  </div>
                </div>
                <div className="p-3 bg-[#FBFBF9] border border-[#E5E5DF] rounded-xl space-y-1">
                  <div className="text-[10px] text-[#8A8A82]">کلید رمزنگاری AES-256-GCM</div>
                  <div
                    className={`font-bold flex items-center gap-1.5 ${
                      status.encryptionSource === 'env' ? 'text-[#0F5C52]' : 'text-[#B45309]'
                    }`}
                  >
                    {status.encryptionSource === 'env' ? (
                      <ShieldCheck className="w-4 h-4" />
                    ) : (
                      <ShieldAlert className="w-4 h-4" />
                    )}
                    <span>
                      {status.encryptionSource === 'env'
                        ? 'ثابت از PROXY_ENCRYPTION_KEY'
                        : 'موقت در حافظه (توصیه: در سرور تنظیم شود)'}
                    </span>
                  </div>
                </div>
                <div className="p-3 bg-[#FBFBF9] border border-[#E5E5DF] rounded-xl space-y-1">
                  <div className="text-[10px] text-[#8A8A82]">پروتکل خروجی و ضد SSRF</div>
                  <div className="font-bold text-[#171717]">
                    {status.allowHttpUpstream ? 'HTTP + HTTPS (هشدار امنیتی)' : 'فقط HTTPS + مسدودسازی IP داخلی'}
                  </div>
                </div>
                <div className="p-3 bg-[#FBFBF9] border border-[#E5E5DF] rounded-xl space-y-1">
                  <div className="text-[10px] text-[#8A8A82]">دامنه‌های مجاز خروجی</div>
                  <div className="font-semibold text-[#171717] break-words text-[11px]">
                    {status.allowedHosts.length > 0
                      ? status.allowedHosts.join(', ')
                      : 'همه دامنه‌های عمومی HTTPS (توصیه: API_PROXY_ALLOWED_HOSTS)'}
                  </div>
                </div>
                <div className="p-3 bg-[#FBFBF9] border border-[#E5E5DF] rounded-xl space-y-1">
                  <div className="text-[10px] text-[#8A8A82]">محدودسازی مبدأ (CORS)</div>
                  <div className="font-semibold text-[#171717] text-[11px]">
                    {status.corsAllowlistConfigured
                      ? 'دامنه‌های صریح تنظیم شده است'
                      : 'هم‌دامنه و شبکه محلی (بدون wildcard)'}
                  </div>
                </div>
                <div className="p-3 bg-[#FBFBF9] border border-[#E5E5DF] rounded-xl space-y-1">
                  <div className="text-[10px] text-[#8A8A82]">آمار لحظه‌ای</div>
                  <div className="font-mono font-bold text-[#171717] text-[11px]">
                    {status.activeRoutes} مسیر • {status.activeApiKeys} کلید • {status.totalLogs} لاگ
                  </div>
                </div>
              </div>

              <div className="p-3 bg-[#FBFBF9] border border-[#E5E5DF] rounded-xl space-y-1.5">
                <div className="font-bold text-[#171717] text-[11px]">
                  نمونه فراخوانی امن سیستم‌های بیرونی (با کلید دارای scope):
                </div>
                <pre
                  dir="ltr"
                  className="bg-white border border-[#E5E5DF] rounded-lg p-2.5 font-mono text-[10.5px] text-[#171717] overflow-x-auto text-left whitespace-pre-wrap break-all"
                >
{`curl -H "X-API-Key: meh_live_YOUR_KEY" \\
  ${typeof window !== 'undefined' ? window.location.origin : 'https://your-server.ir'}/api/v1/summary`}
                </pre>
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
};
