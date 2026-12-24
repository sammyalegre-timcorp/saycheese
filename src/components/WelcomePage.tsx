import {ArrowRight, Camera, Lock} from 'lucide-react';
import {useState} from 'react';
import type {BoothSettings} from '../shared/types.ts';
import {ThemeEmblem} from './ThemeBackdrop.tsx';

interface WelcomePageProps {
  settings: BoothSettings;
  onStart: () => void;
  onLock?: () => void;
}

const HERO_IMAGE_PATH =
  '/src/assets/images/welcome_booth_cartoon_1798120165006.jpg';

export function WelcomePage({settings, onStart, onLock}: WelcomePageProps) {
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <div className="flex min-h-screen flex-col bg-transparent text-[var(--theme-ink)] md:h-screen md:overflow-hidden">
      {/* Compact top header showing editable booth name */}
      <header className="mx-auto flex w-full max-w-6xl shrink-0 items-center justify-between gap-8 px-6 py-3 md:px-10">
        <span className="inline-flex items-center gap-2 font-display text-2xl font-semibold tracking-tight text-[var(--theme-ink)] whitespace-nowrap shrink-0">
          <ThemeEmblem theme={settings.theme} className="h-5 w-5 text-[var(--theme-accent)]" />
          <span>{settings.brandName || "Sammy's"}</span>
        </span>
        <div className="flex items-center gap-3 whitespace-nowrap shrink-0">
          <span className="text-sm font-medium text-[var(--theme-ink-muted)] tabular-nums">
            9 Shots · {settings.countdownSeconds}s Timer
          </span>
          {onLock && (
            <button
              type="button"
              onClick={onLock}
              aria-label="Lock photo booth"
              title="Lock booth"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-surface)] text-[var(--theme-ink-muted)] transition-colors hover:border-[var(--theme-ink)] hover:text-[var(--theme-ink)]"
            >
              <Lock className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col items-center justify-between gap-4 px-6 pb-6 pt-1 md:min-h-0 md:px-10">
        {/* Top compact header: Event title + smaller cartoon photo */}
        <section className="flex w-full shrink-0 flex-col items-center justify-center gap-4 text-center sm:flex-row sm:text-left">
          <div className="h-24 w-32 shrink-0 overflow-hidden rounded-xl border border-[var(--theme-hairline)] bg-[var(--theme-surface-alt)] shadow-sm sm:h-28 sm:w-40">
            {!imgFailed ? (
              <img
                src={HERO_IMAGE_PATH}
                alt="Cartoon illustration of friends laughing with props inside the photo booth"
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="h-full w-full object-cover object-center"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center">
                <Camera className="h-8 w-8 text-[var(--theme-ink-muted)]" />
              </div>
            )}
          </div>

          <div className="min-w-0 flex-1">
            <h1
              className="font-display text-[clamp(1.75rem,3.4vw,2.75rem)] font-semibold leading-[1.08] tracking-tight text-[var(--theme-ink)]"
              style={{textWrap: 'balance'}}
            >
              {settings.eventTitle}
            </h1>
            <p className="mt-1.5 max-w-xl text-sm leading-snug text-[var(--theme-ink-muted)] md:text-[15px]">
              {settings.welcomeMessage}
            </p>
          </div>
        </section>

        {/* CENTERPIECE: Big, clear 5-step instructions dead-center in the middle */}
        <section className="flex w-full flex-1 flex-col justify-center md:min-h-0">
          <ol
            className="grid w-full flex-1 gap-2.5 md:min-h-0 md:max-h-[460px] md:grid-rows-5"
            aria-label="Photo booth instructions"
          >
            {settings.instructions.map((step) => (
              <li
                key={step.number}
                className="flex items-center gap-4 rounded-xl border border-[var(--theme-hairline)] bg-[var(--theme-surface)] px-5 py-3 shadow-[0_6px_18px_-14px_rgba(0,0,0,0.22)] md:gap-5 md:px-6"
              >
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-[var(--theme-accent)] font-mono text-lg font-bold text-[var(--theme-accent-text)] tabular-nums md:h-12 md:w-12 md:text-xl">
                  {step.number}
                </span>
                <div className="min-w-0">
                  <h2 className="font-sans text-lg font-bold leading-tight text-[var(--theme-ink)] md:text-xl">
                    {step.title}
                  </h2>
                  <p className="mt-0.5 text-sm leading-snug text-[var(--theme-ink-muted)] md:text-base">
                    {step.description}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        {/* Centered prominent START button */}
        <div className="flex w-full shrink-0 flex-col items-center gap-1.5">
          <button
            type="button"
            onClick={onStart}
            className="group inline-flex min-h-[60px] w-full max-w-sm items-center justify-center gap-3 rounded-xl bg-[var(--theme-accent)] px-10 py-3.5 text-xl font-bold tracking-wide text-[var(--theme-accent-text)] shadow-[0_12px_28px_-12px_rgba(0,0,0,0.35)] transition-all duration-150 hover:bg-[var(--theme-accent-hover)] active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--theme-accent)]"
          >
            <span>START</span>
            <ArrowRight className="h-6 w-6 transition-transform duration-150 group-hover:translate-x-1" />
          </button>
          <span className="text-xs text-[var(--theme-ink-muted)]">
            Instant print &amp; QR video keepsakes
          </span>
        </div>
      </main>
    </div>
  );
}
