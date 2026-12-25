import {WifiOff} from 'lucide-react';
import {useEffect, useRef, useState} from 'react';

const VISIBLE_MS = 3200;
const FADE_MS = 500;

/**
 * Shows a compact, non-blocking toast briefly when connectivity drops so users
 * know photos continue saving locally, then automatically fades out.
 */
export function OfflineIndicator() {
  const [rendered, setRendered] = useState(
    () => typeof navigator !== 'undefined' && !navigator.onLine
  );
  const [visible, setVisible] = useState(
    () => typeof navigator !== 'undefined' && !navigator.onLine
  );
  const hideTimerRef = useRef<number | null>(null);
  const unmountTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const clearTimers = () => {
      if (hideTimerRef.current !== null) {
        window.clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }
      if (unmountTimerRef.current !== null) {
        window.clearTimeout(unmountTimerRef.current);
        unmountTimerRef.current = null;
      }
    };

    const showBriefToast = () => {
      clearTimers();
      setRendered(true);
      // Trigger fade-in on next frame
      requestAnimationFrame(() => setVisible(true));
      hideTimerRef.current = window.setTimeout(() => {
        setVisible(false);
        unmountTimerRef.current = window.setTimeout(() => {
          setRendered(false);
        }, FADE_MS);
      }, VISIBLE_MS);
    };

    const handleOnline = () => {
      clearTimers();
      setVisible(false);
      unmountTimerRef.current = window.setTimeout(() => {
        setRendered(false);
      }, FADE_MS);
    };

    const handleOffline = () => {
      showBriefToast();
    };

    if (!navigator.onLine) {
      showBriefToast();
    }

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      clearTimers();
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  if (!rendered) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className={`no-print pointer-events-none fixed bottom-3 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-full border border-amber-400/50 bg-[#181715]/95 px-3.5 py-1.5 text-[11px] font-medium text-amber-200 shadow-lg backdrop-blur-sm transition-opacity duration-500 ${
        visible ? 'opacity-100' : 'opacity-0'
      }`}
    >
      <WifiOff className="h-3.5 w-3.5 shrink-0 text-amber-300" />
      <span className="whitespace-nowrap">Offline mode · Photos still save on this device</span>
    </div>
  );
}
