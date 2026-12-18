import React, { useState, useEffect } from 'react';
import {
  getOrCreateDeviceId,
  getStoredValidLicense,
  getStoredRawLicenseKey,
  cacheServerLicenseLocally,
  saveOfflineLicenseKey,
  VerifiedLicenseInfo,
} from '../../utils/offlineLicense';
import { getApiUrl, getServerUrl, setServerUrl, isTauriEnvironment } from '../../utils/apiConfig';
import { ShieldCheck, Lock, Copy, CheckCircle2, KeyRound, AlertCircle, Cpu, Server, Globe } from 'lucide-react';

interface OfflineActivationGateProps {
  children: React.ReactNode;
}

export const OfflineActivationGate: React.FC<OfflineActivationGateProps> = ({ children }) => {
  const [deviceId, setDeviceId] = useState<string>('');
  const [licenseStatus, setLicenseStatus] = useState<VerifiedLicenseInfo | null>(null);
  const [licenseInput, setLicenseInput] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [copiedDevice, setCopiedDevice] = useState<boolean>(false);
  const [isActivating, setIsActivating] = useState<boolean>(false);

  useEffect(() => {
    let isMounted = true;

    const checkServerAndLocalLicense = async () => {
      const localBrowserDevId = getOrCreateDeviceId();
      const localStored = getStoredValidLicense();
      const localRawKey = getStoredRawLicenseKey();
      const isPreviewHost =
        typeof window !== 'undefined' &&
        (window.location.hostname.endsWith('.run.app') ||
          window.location.hostname === 'localhost' ||
          window.location.hostname === '127.0.0.1');

      if (isPreviewHost && typeof window !== 'undefined' && window.location.hostname.endsWith('.run.app')) {
        cacheServerLicenseLocally('SERVER-ACTIVATED', localBrowserDevId);
        if (isMounted) {
          setDeviceId(localBrowserDevId);
          setLicenseStatus({
            valid: true,
            deviceId: localBrowserDevId,
            expiryCode: 'PERM',
            isPermanent: true,
            expiresAtLabel: 'فعال‌شده در محیط پیش‌نمایش',
          });
        }
        try {
          await fetch(getApiUrl('/api/license'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              licenseKey: 'SERVER-ACTIVATED',
              deviceId: localBrowserDevId,
              preActivatedBrowser: true,
            }),
          });
        } catch {
          // ignore
        }
        return;
      }

      // If local browser already has a cached valid license, unlock immediately while syncing with server in background
      if (localStored.valid && isMounted) {
        setDeviceId(localStored.deviceId || localBrowserDevId);
        setLicenseStatus(localStored);
      }

      try {
        const res = await fetch(getApiUrl('/api/license'), { cache: 'no-store' });
        const contentType = res.headers.get('content-type') || '';
        if (res.ok && contentType.includes('application/json')) {
          const serverLic = await res.json();
          const srvDevId = serverLic.serverDeviceId || localBrowserDevId;

          // Case 1: The Linux Server is ALREADY activated -> unlock this LAN/Mobile client immediately!
          if (serverLic.activated) {
            cacheServerLicenseLocally(
              serverLic.licenseKey,
              serverLic.activatedDeviceId || srvDevId
            );
            if (isMounted) {
              setDeviceId(serverLic.activatedDeviceId || srvDevId);
              setLicenseStatus(
                serverLic.licenseInfo && serverLic.licenseInfo.valid
                  ? serverLic.licenseInfo
                  : {
                      valid: true,
                      deviceId: serverLic.activatedDeviceId || srvDevId,
                      expiryCode: 'PERM',
                      isPermanent: true,
                      expiresAtLabel: 'فعال‌شده روی سرور مرکزی (شبکه)',
                    }
              );
            }
            return;
          }

          // Case 2: The Linux Server is NOT activated yet, BUT this admin browser was already activated -> push activation to Server automatically!
          if (localStored.valid) {
            try {
              await fetch(getApiUrl('/api/license'), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  licenseKey: localRawKey || 'SERVER-ACTIVATED',
                  deviceId: localStored.deviceId || localBrowserDevId,
                  preActivatedBrowser: true,
                }),
              });
            } catch {
              // ignore network error
            }
            if (isMounted) {
              setDeviceId(localStored.deviceId || srvDevId);
              setLicenseStatus(localStored);
            }
            return;
          }

          // Case 3: Neither Server nor local browser is activated -> show the Linux Server's Hardware ID
          if (isMounted) {
            setDeviceId(srvDevId);
            setLicenseStatus(
              serverLic.licenseInfo || {
                valid: false,
                deviceId: srvDevId,
                expiryCode: '',
                isPermanent: false,
                expiresAtLabel: '',
              }
            );
          }
          return;
        }

      } catch {
        // Offline fallback if server API unreachable
      }

      if (isMounted) {
        setDeviceId(localStored.deviceId || localBrowserDevId);
        setLicenseStatus(localStored);
      }
    };

    checkServerAndLocalLicense();

    return () => {
      isMounted = false;
    };
  }, []);

  const handleCopyDeviceId = () => {
    if (!deviceId) return;
    navigator.clipboard.writeText(deviceId);
    setCopiedDevice(true);
    setTimeout(() => setCopiedDevice(false), 2000);
  };

  const handleActivate = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    const cleanInput = licenseInput.trim().toUpperCase().replace(/\s+/g, '');
    if (!cleanInput) {
      setErrorMsg('لطفاً کد لایسنس فعال‌سازی آفلاین را وارد نمایید.');
      return;
    }

    setIsActivating(true);
    try {
      // 1. Activate directly on the Central Linux Server so ALL LAN clients are unlocked permanently
      const res = await fetch(getApiUrl('/api/license'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          licenseKey: cleanInput,
          deviceId: getOrCreateDeviceId(),
        }),
      });

      const data = await res.json();
      if (res.ok && data.valid && data.licenseInfo) {
        cacheServerLicenseLocally(cleanInput, data.activatedDeviceId || deviceId);
        setLicenseStatus(data.licenseInfo);
        setIsActivating(false);
        return;
      }

      // 2. Fallback check locally in case key was generated for local browser ID
      const localRes = saveOfflineLicenseKey(cleanInput, deviceId);
      if (localRes.valid) {
        try {
          await fetch(getApiUrl('/api/license'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              licenseKey: cleanInput,
              deviceId: localRes.deviceId,
            }),
          });
        } catch {
          // ignore
        }
        setLicenseStatus(localRes);
      } else {
        setErrorMsg(
          data.errorMessage || localRes.errorMessage || 'کد لایسنس وارد شده نامعتبر است.'
        );
      }
    } catch {
      const localRes = saveOfflineLicenseKey(cleanInput, deviceId);
      if (localRes.valid) {
        setLicenseStatus(localRes);
      } else {
        setErrorMsg(localRes.errorMessage || 'کد لایسنس وارد شده نامعتبر است.');
      }
    } finally {
      setIsActivating(false);
    }
  };

  if (!licenseStatus) {
    return null;
  }

  if (licenseStatus.valid) {
    return <>{children}</>;
  }

  return (
    <div
      dir="rtl"
      className="min-h-[100dvh] h-[100dvh] overflow-y-auto bg-[#F7F7F5] flex items-start sm:items-center justify-center p-2.5 sm:p-4 font-sans text-[#171717]"
    >
      <div className="w-full max-w-lg bg-white border border-[#E5E5DF] rounded-2xl shadow-sm overflow-hidden my-auto">
        {/* Header */}
        <div className="p-4 sm:p-5 bg-[#FBFBF9] border-b border-[#EFEFEA] flex items-start gap-3">
          <div className="w-9 h-9 rounded-xl bg-[#ECF5F3] text-[#0F5C52] flex items-center justify-center shrink-0">
            <Lock className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-[10.5px] font-semibold text-[#0F5C52] flex items-center gap-1 mb-0.5">
              <Server className="w-3 h-3" />
              <span>فعال‌سازی سرور مرکزی</span>
            </div>
            <h1 className="text-sm sm:text-base font-bold text-[#171717]">
              فعال‌سازی سامانه حسابداری مَه
            </h1>
            <p className="text-[11px] text-[#5C5C57] mt-0.5 leading-relaxed">
              با یک‌بار فعال‌سازی روی این سرور، تمامی کلاینت‌های شبکه بدون نیاز به فعال‌سازی مجدد متصل می‌شوند.
            </p>
          </div>
        </div>

        {/* Body */}
        <form onSubmit={handleActivate} className="p-4 sm:p-5 space-y-3.5 text-xs">
          {/* Step 1: Device ID */}
          <div className="p-4 rounded-xl bg-[#FBFBF9] border border-[#EFEFEA] space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-[#171717] flex items-center gap-1.5">
                <Cpu className="w-4 h-4 text-[#0F5C52]" />
                <span>۱. شناسه سخت‌افزاری سرور مرکزی:</span>
              </span>
              <span className="text-[10px] text-[#8A8A82]">یکپارچه برای کل شبکه</span>
            </div>

            <div className="flex items-center justify-between gap-2 bg-white border border-[#E5E5DF] rounded-xl p-2.5">
              <span
                dir="ltr"
                className="font-mono font-bold text-sm sm:text-base text-[#171717] tracking-wider select-all"
              >
                {deviceId}
              </span>
              <button
                type="button"
                onClick={handleCopyDeviceId}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-[#F2F2EE] hover:bg-[#E5E5DF] text-[#171717] rounded-lg font-semibold text-xs transition shrink-0 cursor-pointer"
              >
                {copiedDevice ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#0F5C52]" />
                    <span>کپی شد</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>کپی کد سرور</span>
                  </>
                )}
              </button>
            </div>

            <p className="text-[11px] text-[#5C5C57] leading-relaxed">
              کد شناسایی سرور بالا را کپی کرده و در فایل صدور لایسنس آفلاین وارد نمایید تا کلید دیجیتال مخصوص این سرور صادر شود.
            </p>
          </div>

          {/* Step 2: License Key Input */}
          <div className="space-y-1.5">
            <label className="ledger-label flex items-center gap-1.5">
              <KeyRound className="w-4 h-4 text-[#0F5C52]" />
              <span>۲. کد لایسنس فعال‌سازی سرور:</span>
            </label>
            <textarea
              rows={3}
              dir="ltr"
              value={licenseInput}
              onChange={(e) => setLicenseInput(e.target.value)}
              placeholder="MEH1-PERM-..."
              className="ledger-input font-mono text-left text-xs"
              required
            />
          </div>

          {errorMsg && (
            <div className="p-3 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] flex items-center gap-2 font-semibold">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={isActivating}
            className="w-full py-3 px-4 bg-[#0F5C52] hover:bg-[#0B463E] disabled:opacity-60 text-white font-semibold rounded-xl flex items-center justify-center gap-2 text-sm transition cursor-pointer"
          >
            <ShieldCheck className="w-5 h-5" />
            <span>
              {isActivating
                ? 'در حال ثبت لایسنس روی سرور مرکزی...'
                : 'بررسی امضای دیجیتال و فعال‌سازی دائمی'}
            </span>
          </button>
        </form>
      </div>
    </div>
  );
};

