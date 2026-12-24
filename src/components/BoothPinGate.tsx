import {Delete, Lock} from 'lucide-react';
import {useCallback, useEffect, useState} from 'react';
import type {BoothSettings} from '../shared/types.ts';
import {ThemeEmblem} from './ThemeBackdrop.tsx';

interface BoothPinGateProps {
  settings: BoothSettings;
  onUnlock: (pin: string) => void;
}

export function BoothPinGate({settings, onUnlock}: BoothPinGateProps) {
  const expectedPin = (settings.boothPin || '').trim();
  const [entered, setEntered] = useState('');
  const [error, setError] = useState('');
  const [shaking, setShaking] = useState(false);

  const submitPin = useCallback(
    (candidate: string) => {
      if (candidate === expectedPin) {
        setError('');
        onUnlock(expectedPin);
        return;
      }
      setError('Incorrect PIN. Please try again.');
      setShaking(true);
      window.setTimeout(() => {
        setShaking(false);
        setEntered('');
      }, 420);
    },
    [expectedPin, onUnlock]
  );

  const handleDigit = useCallback(
    (digit: string) => {
      if (shaking || entered.length >= expectedPin.length) return;
      const next = entered + digit;
      setEntered(next);
      setError('');
      if (next.length === expectedPin.length) {
        window.setTimeout(() => submitPin(next), 90);
      }
    },
    [entered, expectedPin.length, shaking, submitPin]
  );

  const handleBackspace = useCallback(() => {
    if (shaking) return;
    setEntered((prev) => prev.slice(0, -1));
    setError('');
  }, [shaking]);

  const handleClear = useCallback(() => {
    if (shaking) return;
    setEntered('');
    setError('');
  }, [shaking]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) {
        e.preventDefault();
        handleDigit(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        handleBackspace();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        handleClear();
      } else if (e.key === 'Enter' && entered.length > 0) {
        e.preventDefault();
        submitPin(entered);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [entered, handleBackspace, handleClear, handleDigit, submitPin]);

  const padKeys = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-transparent px-6 py-6 text-[var(--theme-ink)] md:h-screen md:overflow-hidden">
      <section className="flex w-full max-w-sm flex-col items-center gap-5 rounded-2xl border border-[var(--theme-hairline)] bg-[var(--theme-surface)]/95 p-7 text-center shadow-[0_20px_50px_-24px_rgba(0,0,0,0.32)] backdrop-blur-sm">
        <div className="flex flex-col items-center gap-2">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--theme-accent)]/12 text-[var(--theme-accent)]">
            <Lock className="h-6 w-6" />
          </div>
          <span className="inline-flex items-center gap-1.5 font-display text-2xl font-semibold tracking-tight text-[var(--theme-ink)]">
            <ThemeEmblem theme={settings.theme} className="h-5 w-5 text-[var(--theme-accent)]" />
            <span>{settings.brandName || "Sammy's"}</span>
          </span>
          <p className="text-xs font-medium text-[var(--theme-ink-muted)]">
            Enter PIN to unlock the photo booth
          </p>
        </div>

        {/* Masked PIN dots */}
        <div
          className={`flex items-center justify-center gap-3 py-1 transition-transform ${
            shaking ? 'translate-x-1.5' : ''
          }`}
          role="status"
          aria-live="polite"
          aria-label={`${entered.length} of ${expectedPin.length} digits entered`}
        >
          {Array.from({length: expectedPin.length}).map((_, idx) => {
            const filled = idx < entered.length;
            return (
              <span
                key={idx}
                className={`h-3.5 w-3.5 rounded-full border-2 transition-all duration-150 ${
                  error
                    ? 'border-red-500 bg-red-500'
                    : filled
                      ? 'scale-110 border-[var(--theme-accent)] bg-[var(--theme-accent)]'
                      : 'border-[var(--theme-hairline)] bg-transparent'
                }`}
              />
            );
          })}
        </div>

        {error && (
          <p role="alert" className="-mt-2 text-xs font-semibold text-red-700">
            {error}
          </p>
        )}

        {/* Touch-friendly numeric keypad */}
        <div className="grid w-full grid-cols-3 gap-2.5">
          {padKeys.map((digit) => (
            <button
              key={digit}
              type="button"
              onClick={() => handleDigit(digit)}
              className="flex h-14 items-center justify-center rounded-xl border border-[var(--theme-hairline)] bg-[var(--theme-canvas)] font-mono text-xl font-semibold text-[var(--theme-ink)] transition-colors hover:border-[var(--theme-ink)] hover:bg-[var(--theme-surface-alt)] active:scale-[0.97]"
            >
              {digit}
            </button>
          ))}
          <button
            type="button"
            onClick={handleClear}
            className="flex h-14 items-center justify-center rounded-xl border border-[var(--theme-hairline)] bg-[var(--theme-surface)] text-xs font-semibold text-[var(--theme-ink-muted)] transition-colors hover:border-[var(--theme-ink)] hover:text-[var(--theme-ink)]"
          >
            Clear
          </button>
          <button
            type="button"
            onClick={() => handleDigit('0')}
            className="flex h-14 items-center justify-center rounded-xl border border-[var(--theme-hairline)] bg-[var(--theme-canvas)] font-mono text-xl font-semibold text-[var(--theme-ink)] transition-colors hover:border-[var(--theme-ink)] hover:bg-[var(--theme-surface-alt)] active:scale-[0.97]"
          >
            0
          </button>
          <button
            type="button"
            onClick={handleBackspace}
            aria-label="Delete last digit"
            className="flex h-14 items-center justify-center rounded-xl border border-[var(--theme-hairline)] bg-[var(--theme-surface)] text-[var(--theme-ink-muted)] transition-colors hover:border-[var(--theme-ink)] hover:text-[var(--theme-ink)]"
          >
            <Delete className="h-5 w-5" />
          </button>
        </div>
      </section>
    </div>
  );
}
