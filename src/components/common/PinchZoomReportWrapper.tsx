import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ZoomIn, ZoomOut, Maximize2 } from 'lucide-react';
import { toPersianDigits } from '../../utils/dateUtils';

interface PinchZoomReportWrapperProps {
  children: React.ReactNode;
  /** Minimum full desktop design width of the report table (px) */
  contentMinWidth?: number;
  /** Alias for contentMinWidth */
  minTableWidth?: number;
  className?: string;
}

function getTouchDistance(t1: Touch, t2: Touch): number {
  const dx = t1.clientX - t2.clientX;
  const dy = t1.clientY - t2.clientY;
  return Math.hypot(dx, dy);
}

/**
 * Mobile Fit-to-Screen + Native Non-Passive Two-Finger Pinch-to-Zoom Report Container.
 * Dynamically measures the true natural width of wide tabular reports and cleanly scales
 * them to 100% of the mobile viewport width (ZERO horizontal scroll / ZERO clipping).
 * Supports smooth two-finger pinch zoom, double-tap toggle, and RTL-aware panning when zoomed.
 */
export const PinchZoomReportWrapper: React.FC<PinchZoomReportWrapperProps> = ({
  children,
  contentMinWidth,
  minTableWidth,
  className = '',
}) => {
  const targetMinWidth = contentMinWidth ?? minTableWidth ?? 780;

  const viewportRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);

  const [containerWidth, setContainerWidth] = useState<number>(0);
  const [measuredContentWidth, setMeasuredContentWidth] = useState<number>(targetMinWidth);
  const [contentHeight, setContentHeight] = useState<number>(0);
  const [userZoom, setUserZoom] = useState<number>(1); // 1 = fitted 100% to viewport width
  const [panX, setPanX] = useState<number>(0);

  // Refs for native non-passive touch listeners so Chrome Android pinch works smoothly
  const stateRef = useRef({
    userZoom: 1,
    panX: 0,
    baseFitScale: 1,
    maxPan: 0,
    isScaledDown: false,
  });

  const pinchRef = useRef<{
    active: boolean;
    startDist: number;
    startZoom: number;
  }>({ active: false, startDist: 0, startZoom: 1 });

  const dragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    startPanX: number;
    lockedAxis: 'none' | 'x' | 'y';
  }>({ active: false, startX: 0, startY: 0, startPanX: 0, lockedAxis: 'none' });

  const lastTapRef = useRef<number>(0);

  // Measure viewport width + actual unscaled inner report width & height
  useLayoutEffect(() => {
    const vp = viewportRef.current;
    const ct = contentRef.current;
    if (!vp || !ct) return;

    const measure = () => {
      const vpWidth = vp.clientWidth;
      if (vpWidth > 0) setContainerWidth(vpWidth);

      // Inspect widest table or direct child so 9-10 column tables never clip even if wider than targetMinWidth
      let widest = targetMinWidth;
      const tables = ct.querySelectorAll('table');
      tables.forEach((tbl) => {
        if (tbl.scrollWidth > widest) {
          widest = tbl.scrollWidth;
        }
      });
      if (ct.scrollWidth > widest) {
        widest = ct.scrollWidth;
      }

      setMeasuredContentWidth(Math.max(targetMinWidth, widest));
      setContentHeight(ct.scrollHeight);
    };

    measure();
    const ro = new ResizeObserver(() => measure());
    ro.observe(vp);
    ro.observe(ct);
    const mo = new MutationObserver(() => {
      requestAnimationFrame(measure);
    });
    mo.observe(ct, { childList: true, subtree: true });

    return () => {
      ro.disconnect();
      mo.disconnect();
    };
  }, [targetMinWidth]);

  const naturalWidth = Math.max(measuredContentWidth, containerWidth || measuredContentWidth);
  const baseFitScale =
    containerWidth > 0 && containerWidth < naturalWidth
      ? Math.max(0.28, containerWidth / naturalWidth)
      : 1;

  const maxUserZoom = Math.max(3, Number((1.35 / baseFitScale).toFixed(2)));
  const clampedUserZoom = Math.min(maxUserZoom, Math.max(1, userZoom));
  const effectiveScale = Math.min(2.6, Math.max(baseFitScale, baseFitScale * clampedUserZoom));
  const isScaledDown = baseFitScale < 0.99;
  const isZoomedIn = clampedUserZoom > 1.02;

  // Clamp horizontal pan within visible bounds when zoomed in (RTL: origin top-right, positive panX reveals left columns)
  const maxPan = Math.max(0, naturalWidth * effectiveScale - containerWidth);
  const clampedPanX = isZoomedIn ? Math.min(maxPan, Math.max(0, panX)) : 0;

  stateRef.current = {
    userZoom: clampedUserZoom,
    panX: clampedPanX,
    baseFitScale,
    maxPan,
    isScaledDown,
  };

  // Native non-passive touch listeners for true 2-finger pinch-to-zoom & smooth panning on Android/iOS
  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;

    const onTouchStart = (e: TouchEvent) => {
      const s = stateRef.current;
      if (e.touches.length === 2) {
        pinchRef.current = {
          active: true,
          startDist: getTouchDistance(e.touches[0], e.touches[1]),
          startZoom: s.userZoom,
        };
        dragRef.current.active = false;
      } else if (e.touches.length === 1) {
        const now = Date.now();
        if (now - lastTapRef.current < 280 && (s.isScaledDown || s.userZoom > 1.02)) {
          lastTapRef.current = 0;
          if (s.userZoom > 1.05) {
            setUserZoom(1);
            setPanX(0);
          } else {
            // Double-tap zooms cleanly to ~100% readable desktop size
            const readableZoom = Math.min(maxUserZoom, Math.max(1.8, 1 / s.baseFitScale));
            setUserZoom(readableZoom);
          }
          return;
        }
        lastTapRef.current = now;

        if (s.userZoom > 1.02) {
          dragRef.current = {
            active: true,
            startX: e.touches[0].clientX,
            startY: e.touches[0].clientY,
            startPanX: s.panX,
            lockedAxis: 'none',
          };
        }
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      const s = stateRef.current;
      if (e.touches.length === 2 && pinchRef.current.active) {
        e.preventDefault();
        const dist = getTouchDistance(e.touches[0], e.touches[1]);
        if (pinchRef.current.startDist > 0) {
          const ratio = dist / pinchRef.current.startDist;
          const nextZoom = Math.min(maxUserZoom, Math.max(1, pinchRef.current.startZoom * ratio));
          setUserZoom(nextZoom);
          if (nextZoom <= 1.02) setPanX(0);
        }
      } else if (e.touches.length === 1 && dragRef.current.active && s.userZoom > 1.02) {
        const dx = e.touches[0].clientX - dragRef.current.startX;
        const dy = e.touches[0].clientY - dragRef.current.startY;
        if (dragRef.current.lockedAxis === 'none') {
          if (Math.abs(dx) > 6 || Math.abs(dy) > 6) {
            dragRef.current.lockedAxis = Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y';
          }
        }
        if (dragRef.current.lockedAxis === 'x') {
          e.preventDefault();
          const nextPan = Math.min(s.maxPan, Math.max(0, dragRef.current.startPanX + dx));
          setPanX(nextPan);
        }
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) {
        pinchRef.current.active = false;
      }
      if (e.touches.length === 0) {
        dragRef.current.active = false;
        dragRef.current.lockedAxis = 'none';
      }
    };

    vp.addEventListener('touchstart', onTouchStart, { passive: true });
    vp.addEventListener('touchmove', onTouchMove, { passive: false });
    vp.addEventListener('touchend', onTouchEnd, { passive: true });
    vp.addEventListener('touchcancel', onTouchEnd, { passive: true });

    return () => {
      vp.removeEventListener('touchstart', onTouchStart);
      vp.removeEventListener('touchmove', onTouchMove);
      vp.removeEventListener('touchend', onTouchEnd);
      vp.removeEventListener('touchcancel', onTouchEnd);
    };
  }, [maxUserZoom]);

  const handleResetFit = () => {
    setUserZoom(1);
    setPanX(0);
  };

  const handleZoomDelta = (delta: number) => {
    setUserZoom((prev) => {
      const next = Math.min(maxUserZoom, Math.max(1, Number((prev + delta).toFixed(2))));
      if (next <= 1.01) setPanX(0);
      return next;
    });
  };

  const scaledHeight =
    contentHeight > 0 && (isScaledDown || isZoomedIn)
      ? Math.ceil(contentHeight * effectiveScale) + 2
      : undefined;

  return (
    <div className={`w-full max-w-full overflow-hidden ${className}`}>
      {/* Compact Zoom Control Bar — automatically shown on phones / compact screens or when zoomed */}
      {(isScaledDown || isZoomedIn) && (
        <div className="flex items-center justify-between gap-2 px-2.5 py-1 bg-[#F7F7F5] border-b border-[#E5E5DF] text-[11px] text-[#5C5C57] print:hidden">
          <span className="truncate font-medium">
            {isZoomedIn ? 'بزرگ‌نمایی فعال · با یک انگشت جابه‌جا شوید' : 'فیت کامل صفحه · با دو انگشت زوم کنید'}
          </span>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => handleZoomDelta(-0.4)}
              disabled={clampedUserZoom <= 1.01}
              className="p-1 rounded bg-white border border-[#DCDBD4] text-[#2E2E2B] disabled:opacity-40"
              title="کوچک‌نمایی"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleResetFit}
              className="px-2 py-0.5 rounded bg-white border border-[#DCDBD4] font-mono tabular-nums text-[#171717] font-semibold"
              title="بازگشت به حالت فیت صفحه"
            >
              {clampedUserZoom <= 1.02 ? 'فیت' : `${toPersianDigits(Math.round(effectiveScale * 100))}٪`}
            </button>
            <button
              type="button"
              onClick={() => handleZoomDelta(0.45)}
              disabled={clampedUserZoom >= maxUserZoom - 0.05}
              className="p-1 rounded bg-white border border-[#DCDBD4] text-[#2E2E2B] disabled:opacity-40"
              title="بزرگ‌نمایی"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            {isZoomedIn && (
              <button
                type="button"
                onClick={handleResetFit}
                className="p-1 rounded bg-[#0F5C52] text-white"
                title="فیت صفحه"
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Fit-to-screen Viewport (ZERO horizontal scroll) */}
      <div
        ref={viewportRef}
        className="w-full overflow-hidden relative print:!h-auto print:!overflow-visible"
        style={{
          height: scaledHeight ? `${scaledHeight}px` : undefined,
          touchAction: 'pan-y',
        }}
      >
        <div
          ref={contentRef}
          className="print:!w-full print:!transform-none"
          style={
            isScaledDown || isZoomedIn
              ? {
                  width: `${naturalWidth}px`,
                  transform: `translateX(${clampedPanX}px) scale(${effectiveScale})`,
                  transformOrigin: 'top right',
                }
              : undefined
          }
        >
          {children}
        </div>
      </div>
    </div>
  );
};
