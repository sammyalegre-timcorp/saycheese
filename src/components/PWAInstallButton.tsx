import {Download, X} from 'lucide-react';
import {useEffect, useState} from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{outcome: 'accepted' | 'dismissed'; platform: string}>;
}

/**
 * Optional, subtle install button shown only when supported (hidden when already installed).
 * The booth link works offline automatically without requiring installation.
 */
export function PWAInstallButton() {
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  useEffect(() => {
    const standalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as {standalone?: boolean}).standalone === true;
    setIsInstalled(standalone);

    const ua = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(ua));

    const handlePrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const handleInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handlePrompt);
    window.addEventListener('appinstalled', handleInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', handlePrompt);
      window.removeEventListener('appinstalled', handleInstalled);
    };
  }, []);

  if (isInstalled) return null;

  if (deferredPrompt) {
    return (
      <button
        type="button"
        onClick={() => {
          void (async () => {
            await deferredPrompt.prompt();
            const choice = await deferredPrompt.userChoice;
            if (choice.outcome === 'accepted') {
              setIsInstalled(true);
              setDeferredPrompt(null);
            }
          })();
        }}
        title="Save shortcut for instant offline access"
        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-surface)] px-2.5 py-1 text-xs font-semibold text-[var(--theme-ink)] transition-colors hover:border-[var(--theme-ink)] whitespace-nowrap"
      >
        <Download className="h-3.5 w-3.5 text-[var(--theme-accent)]" />
        <span className="hidden md:inline">Save App</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          title="Add to Home Screen for instant offline access"
          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-surface)] px-2.5 py-1 text-xs font-semibold text-[var(--theme-ink)] transition-colors hover:border-[var(--theme-ink)] whitespace-nowrap"
        >
          <Download className="h-3.5 w-3.5 text-[var(--theme-accent)]" />
          <span className="hidden md:inline">Save</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
            onClick={() => setShowIOSGuide(false)}
          >
            <div
              className="w-full max-w-sm rounded-2xl border border-[var(--theme-hairline)] bg-[var(--theme-surface)] p-5 text-[var(--theme-ink)] shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-lg font-semibold">
                  Save for Offline Access
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Close"
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--theme-hairline)] text-[var(--theme-ink-muted)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-[var(--theme-ink-muted)]">
                The booth link already works offline once loaded. To pin it to your iPhone or iPad home screen:
              </p>
              <ol className="mt-2 space-y-1 text-xs text-[var(--theme-ink)]">
                <li>1. Tap the <strong>Share</strong> button in Safari.</li>
                <li>2. Tap <strong>Add to Home Screen</strong>.</li>
              </ol>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}
