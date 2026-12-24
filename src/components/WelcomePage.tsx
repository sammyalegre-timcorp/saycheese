import {ArrowRight, Camera} from 'lucide-react';
import {useState} from 'react';
import type {BoothSettings} from '../shared/types.ts';

interface WelcomePageProps {
  settings: BoothSettings;
  onStart: () => void;
}

const HERO_IMAGE_PATH =
  '/src/assets/images/welcome_booth_cartoon_1798120165006.jpg';

export function WelcomePage({settings, onStart}: WelcomePageProps) {
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <div className="flex min-h-screen flex-col bg-[var(--theme-canvas)] text-[var(--theme-ink)] md:h-screen md:overflow-hidden">
      {/* Compact top header showing editable booth name */}
      <header className="mx-auto flex w-full max-w-6xl shrink-0 items-center justify-between gap-8 px-6 py-3 md:px-10">
        <span className="font-display text-2xl font-semibold tracking-tight text-[var(--theme-ink)] whitespace-nowrap shrink-0">
          {settings.brandName || "Sammy's"}
        </span>
        <span className="text-sm font-medium text-[var(--theme-ink-muted)] whitespace-nowrap shrink-0 tabular-nums">
          9 Shots · {settings.countdownSeconds}s Timer
        </span>
      </header>

      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-5 px-6 pb-5 pt-2 md:min-h-0 md:px-10">
        {/* Main layout: Giant How-It-Works Instructions as focal centerpiece + cartoon booth & START CTA */}
        <div className="grid flex-1 items-stretch gap-6 md:min-h-0 lg:grid-cols-12 lg:gap-8">
          {/* Left column (dominant focal point): Event title + BIG 5-step instructions */}
          <section className="flex flex-col justify-between gap-4 md:min-h-0 lg:col-span-7">
            <div className="shrink-0">
              <h1
                className="font-display text-[clamp(2rem,3.6vw,3.1rem)] font-semibold leading-[1.06] tracking-tight text-[var(--theme-ink)]"
                style={{textWrap: 'balance'}}
              >
                {settings.eventTitle}
              </h1>
              <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[var(--theme-ink-muted)] md:text-base">
                {settings.welcomeMessage}
              </p>
            </div>

            {/* Centerpiece: Large, high-contrast numbered instruction steps */}
            <ol className="grid flex-1 gap-2.5 md:min-h-0 md:grid-rows-5" aria-label="Photo booth instructions">
              {settings.instructions.map((step) => (
                <li
                  key={step.number}
                  className="flex items-center gap-4 rounded-xl border border-[var(--theme-hairline)] bg-[var(--theme-surface)] px-5 py-3 shadow-[0_6px_18px_-14px_rgba(0,0,0,0.25)] md:gap-5"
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

          {/* Right column: Cartoon illustration + prominent START CTA */}
          <aside className="flex flex-col justify-between gap-4 md:min-h-0 lg:col-span-5">
            <div className="relative flex-1 overflow-hidden rounded-xl border border-[var(--theme-hairline)] bg-[var(--theme-surface-alt)] md:min-h-0">
              {!imgFailed ? (
                <img
                  src={HERO_IMAGE_PATH}
                  alt="Cartoon illustration of friends laughing with props inside the photo booth"
                  referrerPolicy="no-referrer"
                  onError={() => setImgFailed(true)}
                  className="h-full w-full object-cover object-center"
                />
              ) : (
                <div className="flex h-full min-h-[240px] flex-col items-center justify-center gap-3 p-8 text-center">
                  <Camera className="h-10 w-10 text-[var(--theme-ink-muted)]" />
                  <p className="font-display text-xl font-semibold text-[var(--theme-ink)]">
                    {settings.eventTitle}
                  </p>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={onStart}
              className="group flex min-h-[68px] w-full shrink-0 items-center justify-center gap-3 rounded-xl bg-[var(--theme-accent)] px-10 py-4 text-xl font-bold tracking-wide text-[var(--theme-accent-text)] shadow-[0_12px_28px_-12px_rgba(0,0,0,0.35)] transition-all duration-150 hover:bg-[var(--theme-accent-hover)] active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--theme-accent)]"
            >
              <span>START</span>
              <ArrowRight className="h-6 w-6 transition-transform duration-150 group-hover:translate-x-1" />
            </button>
          </aside>
        </div>
      </main>
    </div>
  );
}
