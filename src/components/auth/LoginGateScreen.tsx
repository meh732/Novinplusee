import React, { useState } from 'react';
import {
  Lock,
  User,
  Eye,
  EyeOff,
  ShieldCheck,
  AlertCircle,
  LogIn,
  UserPlus,
  RefreshCw,
  Loader2,
  Server,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  RotateCcw,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { getServerUrl, setServerUrl, isTauriEnvironment } from '../../utils/apiConfig';
import { getRememberedMobileUsername, isMobileOrPwaMode } from '../../utils/pwaEnv';

interface LoginGateScreenProps {
  companyName?: string;
}

function normalizeServerInput(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.origin + parsed.pathname.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

export const LoginGateScreen: React.FC<LoginGateScreenProps> = ({ companyName }) => {
  const { isLoading, authError, hasUsers, login, bootstrapAdmin, refreshAuthStatus } = useAuth();

  const isMobilePwa = isMobileOrPwaMode();
  const [fullName, setFullName] = useState('مدیر کل سیستم');
  const [username, setUsername] = useState(() => (isMobilePwa ? getRememberedMobileUsername() : ''));
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isTauri = isTauriEnvironment();
  const isElectronClient = typeof window !== 'undefined' && Boolean(window.electronClientAPI?.isElectronClient);
  const activeServerUrl = getServerUrl();

  const [serverPanelOpen, setServerPanelOpen] = useState<boolean>(isTauri);
  const [serverInput, setServerInput] = useState<string>(activeServerUrl || 'http://192.168.1.10:3000');
  const [testingServer, setTestingServer] = useState(false);
  const [serverFeedback, setServerFeedback] = useState<{ ok: boolean; message: string } | null>(null);

  const isBootstrapMode = !isLoading && !authError && !hasUsers;
  const showServerPanel = serverPanelOpen || Boolean(authError);

  const handleTestAndSaveServer = async (connectAfterTest: boolean) => {
    const normalized = normalizeServerInput(serverInput);
    if (normalized === null) {
      setServerFeedback({
        ok: false,
        message: 'فرمت آدرس سرور معتبر نیست. مثال: https://acc.example.ir یا http://192.168.1.10:3000',
      });
      return;
    }

    setTestingServer(true);
    setServerFeedback(null);
    const targetHealthUrl = normalized ? `${normalized}/api/health` : '/api/health';

    try {
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 6000);
      const res = await fetch(targetHealthUrl, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      window.clearTimeout(timeout);

      if (!res.ok) {
        setServerFeedback({
          ok: false,
          message: `سرور پاسخ خطا داد (کد ${res.status}). پورت و آدرس را بررسی کنید.`,
        });
        setTestingServer(false);
        return;
      }

      const data = (await res.json().catch(() => ({}))) as { dbEngine?: string; status?: string };
      setServerFeedback({
        ok: true,
        message: `اتصال به سرور برقرار شد${data.dbEngine ? ` (${data.dbEngine})` : ''}.`,
      });

      if (connectAfterTest) {
        setServerUrl(normalized);
        setError(null);
        await refreshAuthStatus();
      }
    } catch {
      setServerFeedback({
        ok: false,
        message: 'امکان برقراری ارتباط با این آدرس نیست. از روشن بودن سرور مرکزی و فایروال مطمئن شوید.',
      });
    } finally {
      setTestingServer(false);
    }
  };

  const handleResetServerUrl = async () => {
    setServerUrl('');
    setServerInput(isTauri ? 'http://localhost:3000' : '');
    setServerFeedback({ ok: true, message: 'آدرس سرور به حالت پیش‌فرض بازگشت.' });
    await refreshAuthStatus();
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !password) {
      setError('نام کاربری و رمز عبور را وارد کنید.');
      return;
    }
    setSubmitting(true);
    setError(null);
    const res = await login(username.trim(), password);
    setSubmitting(false);
    if (!res.ok) {
      setError(res.error || 'نام کاربری یا رمز عبور نادرست است.');
    }
  };

  const handleBootstrapSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUser = username.trim().toLowerCase();
    if (!fullName.trim()) {
      setError('نام و نام خانوادگی مدیر کل را وارد کنید.');
      return;
    }
    if (!/^[a-z0-9_.-]{3,32}$/.test(cleanUser)) {
      setError('نام کاربری باید حداقل ۳ کاراکتر انگلیسی، عدد یا _ و . باشد (مثلاً admin).');
      return;
    }
    if (password.length < 8) {
      setError('رمز عبور مدیر کل باید حداقل ۸ کاراکتر باشد.');
      return;
    }
    if (password !== confirmPassword) {
      setError('رمز عبور و تکرار آن با هم یکسان نیستند.');
      return;
    }

    setSubmitting(true);
    setError(null);
    const res = await bootstrapAdmin({
      username: cleanUser,
      fullName: fullName.trim(),
      password,
    });
    setSubmitting(false);
    if (!res.ok) {
      setError(res.error || 'خطا در ایجاد حساب مدیر کل');
    }
  };

  return (
    <div
      dir="rtl"
      className="min-h-[100dvh] w-full bg-[#F7F7F5] flex items-center justify-center p-3 sm:p-4 text-[#171717] overflow-y-auto"
    >
      <div className="w-full max-w-sm bg-white border border-[#E5E5DF] rounded-2xl shadow-sm overflow-hidden my-auto">
        {/* Header */}
        <div className="px-5 py-4 bg-[#FBFBF9] border-b border-[#EFEFEA] text-center space-y-2">
          <div className="w-11 h-11 rounded-2xl bg-[#ECF5F3] text-[#0F5C52] flex items-center justify-center mx-auto border border-[#C6E2DC]">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-base font-bold text-[#171717]">
              {companyName || 'حسابداری مَه'}
            </h1>
            <p className="text-[11px] text-[#5C5C57] mt-0.5">
              {isLoading
                ? 'در حال بررسی وضعیت امنیتی سامانه...'
                : isBootstrapMode
                ? 'راه‌اندازی اولیه اجباری — تعریف حساب مدیر کل'
                : 'ورود اجباری با نام کاربری و رمز عبور رمزنگاری‌شده'}
            </p>
          </div>
        </div>

        {/* Loading State */}
        {isLoading ? (
          <div className="p-8 flex flex-col items-center justify-center gap-3 text-[#5C5C57]">
            <Loader2 className="w-6 h-6 text-[#0F5C52] animate-spin" />
            <span className="text-xs font-medium">لطفاً چند لحظه صبر کنید...</span>
          </div>
        ) : authError ? (
          /* Server Unreachable Error State — Never bypasses auth */
          <div className="p-5 space-y-4">
            <div className="p-3 bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] rounded-xl text-xs font-semibold flex items-start gap-2 leading-relaxed">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{authError}</span>
            </div>
            <button
              type="button"
              onClick={() => void refreshAuthStatus()}
              className="w-full py-2.5 px-4 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-xl text-sm font-semibold flex items-center justify-center gap-2 transition"
            >
              <RefreshCw className="w-4 h-4" />
              <span>تلاش مجدد اتصال</span>
            </button>
          </div>
        ) : isBootstrapMode ? (
          /* First-run Mandatory Admin Setup */
          <form onSubmit={handleBootstrapSubmit} className="p-5 space-y-3.5">
            <div className="p-2.5 bg-[#ECF5F3] border border-[#C6E2DC] text-[#0F5C52] rounded-xl text-[11px] leading-relaxed">
              ورود به سامانه اجباری است. برای اولین اجرا، نام کاربری و رمز عبور{' '}
              <strong>مدیر کل</strong> را بسازید. پس از ورود می‌توانید برای سایر همکاران حساب با دسترسی محدود تعریف کنید.
            </div>

            {error && (
              <div className="p-2.5 bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] rounded-xl text-xs font-semibold flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <div className="space-y-1">
              <label className="block text-xs font-semibold text-[#171717]">نام و نام خانوادگی مدیر</label>
              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="مثلاً مهندس محمدی"
                className="w-full px-3 py-2.5 bg-[#FBFBF9] border border-[#E5E5DF] focus:border-[#0F5C52] focus:bg-white rounded-xl text-sm outline-none transition"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-semibold text-[#171717]">نام کاربری (انگلیسی)</label>
              <div className="relative">
                <User className="w-4 h-4 text-[#8A8A82] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  dir="ltr"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="admin"
                  className="w-full pr-9 pl-3 py-2.5 bg-[#FBFBF9] border border-[#E5E5DF] focus:border-[#0F5C52] focus:bg-white rounded-xl text-sm font-mono text-left outline-none transition"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-semibold text-[#171717]">رمز عبور (حداقل ۸ کاراکتر)</label>
              <div className="relative">
                <Lock className="w-4 h-4 text-[#8A8A82] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  dir="ltr"
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full pr-9 pl-10 py-2.5 bg-[#FBFBF9] border border-[#E5E5DF] focus:border-[#0F5C52] focus:bg-white rounded-xl text-sm font-mono text-left outline-none transition"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 p-1 text-[#8A8A82] hover:text-[#171717]"
                  aria-label="نمایش یا مخفی کردن رمز عبور"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-semibold text-[#171717]">تکرار رمز عبور</label>
              <div className="relative">
                <Lock className="w-4 h-4 text-[#8A8A82] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  dir="ltr"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full pr-9 pl-3 py-2.5 bg-[#FBFBF9] border border-[#E5E5DF] focus:border-[#0F5C52] focus:bg-white rounded-xl text-sm font-mono text-left outline-none transition"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 px-4 bg-[#0F5C52] hover:bg-[#0B463E] disabled:opacity-60 text-white rounded-xl text-sm font-semibold flex items-center justify-center gap-2 transition"
            >
              <UserPlus className="w-4 h-4" />
              <span>{submitting ? 'در حال ثبت...' : 'ایجاد مدیر کل و ورود به سامانه'}</span>
            </button>
          </form>
        ) : (
          /* Standard Mandatory Login */
          <form onSubmit={handleLoginSubmit} autoComplete={isMobilePwa ? 'on' : 'off'} className="p-5 space-y-4">
            {error && (
              <div className="p-2.5 bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] rounded-xl text-xs font-semibold flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-[#171717]">نام کاربری</label>
              <div className="relative">
                <User className="w-4 h-4 text-[#8A8A82] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  name="username"
                  dir="ltr"
                  autoComplete={isMobilePwa ? 'username' : 'off'}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="admin"
                  className="w-full pr-9 pl-3 py-2.5 bg-[#FBFBF9] border border-[#E5E5DF] focus:border-[#0F5C52] focus:bg-white rounded-xl text-sm font-mono text-left outline-none transition"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-[#171717]">رمز عبور</label>
              <div className="relative">
                <Lock className="w-4 h-4 text-[#8A8A82] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  name="password"
                  dir="ltr"
                  autoComplete={isMobilePwa ? 'current-password' : 'new-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full pr-9 pl-10 py-2.5 bg-[#FBFBF9] border border-[#E5E5DF] focus:border-[#0F5C52] focus:bg-white rounded-xl text-sm font-mono text-left outline-none transition"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 p-1 text-[#8A8A82] hover:text-[#171717]"
                  aria-label="نمایش یا مخفی کردن رمز عبور"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 px-4 bg-[#0F5C52] hover:bg-[#0B463E] disabled:opacity-60 text-white rounded-xl text-sm font-semibold flex items-center justify-center gap-2 transition"
            >
              <LogIn className="w-4 h-4" />
              <span>{submitting ? 'در حال بررسی...' : 'ورود به سامانه'}</span>
            </button>

            <p className="text-[11px] text-center text-[#8A8A82] leading-relaxed">
              {isMobilePwa
                ? 'در نسخه موبایل و PWA نشست شما به‌صورت امن ذخیره می‌ماند تا نیاز به ورود مکرر نباشد.'
                : 'در نسخه کامپیوتر جهت امنیت بیشتر، اطلاعات ورود و نشست پس از بستن صفحه ذخیره نمی‌ماند.'}
            </p>
          </form>
        )}

        {/* Central Server Connection Switcher (Tauri Client / Electron Client / Remote LAN) */}
        <div className="border-t border-[#EFEFEA] bg-[#FBFBF9] px-5 py-3">
          {isElectronClient ? (
            <button
              type="button"
              onClick={() => void window.electronClientAPI?.openConnectScreen()}
              className="w-full py-2 px-3 bg-white border border-[#E5E5DF] hover:border-[#0F5C52] rounded-xl text-xs font-semibold text-[#171717] flex items-center justify-between transition"
            >
              <span className="flex items-center gap-2 text-[#0F5C52]">
                <Server className="w-3.5 h-3.5" />
                <span>تغییر آدرس سرور مرکزی</span>
              </span>
              <span dir="ltr" className="text-[10px] font-mono text-[#5C5C57] truncate max-w-[140px]">
                {window.location.origin}
              </span>
            </button>
          ) : (
            <div>
              <button
                type="button"
                onClick={() => setServerPanelOpen((v) => !v)}
                className="w-full flex items-center justify-between text-xs font-semibold text-[#5C5C57] hover:text-[#171717] transition"
              >
                <span className="flex items-center gap-1.5">
                  <Server className="w-3.5 h-3.5 text-[#0F5C52]" />
                  <span>{isTauri ? 'اتصال کلاینت به سرور مرکزی' : 'تنظیم آدرس سرور مرکزی'}</span>
                </span>
                <span className="flex items-center gap-1 text-[10px] font-mono text-[#8A8A82]">
                  {activeServerUrl ? (
                    <span dir="ltr" className="truncate max-w-[115px]">{activeServerUrl.replace(/^https?:\/\//, '')}</span>
                  ) : (
                    <span>سرور فعلی</span>
                  )}
                  {showServerPanel ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                </span>
              </button>

              {showServerPanel && (
                <div className="mt-3 space-y-2.5 pt-2.5 border-t border-[#EFEFEA]">
                  <p className="text-[11px] text-[#5C5C57] leading-relaxed">
                    آدرس سرور لینوکس یا سرور ویندوز شبکه (بدون نیاز به نصب PostgreSQL روی این سیستم) را وارد کنید:
                  </p>
                  <input
                    type="text"
                    dir="ltr"
                    value={serverInput}
                    onChange={(e) => setServerInput(e.target.value)}
                    placeholder="https://acc.example.ir یا http://192.168.1.10:3000"
                    className="w-full px-3 py-2 bg-white border border-[#E5E5DF] focus:border-[#0F5C52] rounded-xl text-xs font-mono text-left outline-none transition"
                  />

                  {serverFeedback && (
                    <div
                      className={`p-2 rounded-lg text-[11px] font-medium flex items-start gap-1.5 ${
                        serverFeedback.ok
                          ? 'bg-[#ECF5F3] border border-[#C6E2DC] text-[#0F5C52]'
                          : 'bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C]'
                      }`}
                    >
                      {serverFeedback.ok ? (
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      ) : (
                        <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      )}
                      <span>{serverFeedback.message}</span>
                    </div>
                  )}

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={testingServer}
                      onClick={() => void handleTestAndSaveServer(true)}
                      className="flex-1 py-2 px-3 bg-[#0F5C52] hover:bg-[#0B463E] disabled:opacity-60 text-white rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition"
                    >
                      {testingServer ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Server className="w-3.5 h-3.5" />}
                      <span>تست و اتصال به سرور</span>
                    </button>
                    {activeServerUrl && (
                      <button
                        type="button"
                        disabled={testingServer}
                        onClick={() => void handleResetServerUrl()}
                        title="بازگشت به سرور پیش‌فرض"
                        className="p-2 bg-white border border-[#E5E5DF] hover:border-[#B91C1C] hover:text-[#B91C1C] text-[#5C5C57] rounded-xl transition"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
