import {
  ArrowRight,
  Camera,
  Check,
  Images,
  Loader2,
  LogOut,
  Palette,
  Plus,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  User,
  X,
} from 'lucide-react';
import {useEffect, useState} from 'react';
import {
  ALLOWED_DISPLAY_FONTS,
  DEFAULT_THEME,
  FONT_SIZE_OPTIONS,
  getFontStack,
  resolveThemeStyle,
  type BoothSettings,
  type BoothTheme,
  type FontSizeScale,
  type ThemeFontDisplay,
  type ThemeStyleId,
} from '../shared/types.ts';
import {READY_MADE_THEMES} from '../shared/themes.ts';
import {generateAdminTheme} from '../lib/api.ts';
import {PWAInstallButton} from './PWAInstallButton.tsx';
import {ThemeEmblem} from './ThemeBackdrop.tsx';

interface WelcomePageProps {
  settings: BoothSettings;
  brandName: string;
  eventTitle: string;
  footerText: string;
  theme: BoothTheme;
  fontDisplay: ThemeFontDisplay;
  fontSizeScale: FontSizeScale;
  userEmail: string;
  isAdmin?: boolean;
  isGuest: boolean;
  onStart: () => void;
  onOpenGallery: () => void;
  onOpenAdmin?: () => void;
  onSaveDevicePreset: (patch: {
    eventTitle?: string;
    footerText?: string;
    theme?: BoothTheme;
    fontDisplay?: ThemeFontDisplay;
    fontSizeScale?: FontSizeScale;
  }) => void;
  onResetDevicePreset: () => void;
  onSwitchAccount: () => void;
}

const THEME_HERO_IMAGES: Record<ThemeStyleId, string> = {
  editorial: '/src/assets/images/welcome_booth_cartoon_1798120165006.jpg',
  christmas: '/src/assets/images/booth_christmas_1798288918594.jpg',
  pixel: '/src/assets/images/booth_pixel_1798288918498.jpg',
  cutesy: '/src/assets/images/booth_cutesy_1798288918472.jpg',
  gala: '/src/assets/images/booth_gala_1798288920531.jpg',
  neon: '/src/assets/images/booth_neon_1798288966757.jpg',
  spooky: '/src/assets/images/booth_spooky_1798288921394.jpg',
  botanical: '/src/assets/images/booth_botanical_1798288970640.jpg',
  coastal: '/src/assets/images/booth_coastal_1798288968421.jpg',
  autumn: '/src/assets/images/booth_autumn_1798288970564.jpg',
  sakura: '/src/assets/images/booth_sakura_1798288968782.jpg',
  winter: '/src/assets/images/booth_winter_1798288990241.jpg',
  monochrome: '/src/assets/images/booth_monochrome_1798288989130.jpg',
  royal: '/src/assets/images/booth_royal_1798288990686.jpg',
  sunshine: '/src/assets/images/booth_sunshine_1798288994022.jpg',
  coral: '/src/assets/images/booth_coral_1798289012969.jpg',
  matcha: '/src/assets/images/booth_matcha_1798289014220.jpg',
};

export function WelcomePage({
  settings,
  brandName,
  eventTitle,
  footerText,
  theme,
  fontDisplay,
  fontSizeScale,
  userEmail,
  isAdmin = false,
  isGuest,
  onStart,
  onOpenGallery,
  onOpenAdmin,
  onSaveDevicePreset,
  onResetDevicePreset,
  onSwitchAccount,
}: WelcomePageProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const [showCustomizer, setShowCustomizer] = useState(false);
  const [draftEventTitle, setDraftEventTitle] = useState(eventTitle);
  const [draftFooterText, setDraftFooterText] = useState(footerText);
  const [aiPrompt, setAiPrompt] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [aiError, setAiError] = useState('');

  const themeStyle = resolveThemeStyle(theme);
  const heroImageSrc = THEME_HERO_IMAGES[themeStyle] || THEME_HERO_IMAGES.editorial;

  useEffect(() => {
    setImgFailed(false);
  }, [heroImageSrc]);

  const openCustomizer = () => {
    setDraftEventTitle(eventTitle);
    setDraftFooterText(footerText);
    setAiError('');
    setShowCustomizer(true);
  };

  const handleGenerateTheme = async () => {
    const clean = aiPrompt.trim();
    if (!clean || isGenerating) return;
    setIsGenerating(true);
    setAiError('');
    try {
      const created = await generateAdminTheme(clean);
      onSaveDevicePreset({
        theme: created,
        fontDisplay: created.fontDisplay || fontDisplay,
      });
      setAiPrompt('');
    } catch (err) {
      setAiError(
        err instanceof Error
          ? err.message
          : 'Could not generate a custom theme right now.'
      );
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <div className="flex min-h-[100dvh] flex-col bg-transparent text-[var(--theme-ink)] landscape:h-[100dvh] landscape:overflow-hidden md:h-[100dvh] md:overflow-hidden">
      {/* Compact top header showing Admin-set booth name (read-only) & account badge */}
      <header className="flex w-full shrink-0 items-center justify-between gap-3 px-6 py-3 sm:px-10 md:px-14 lg:px-20 xl:px-24">
        <span className="inline-flex min-w-0 items-center gap-2 text-xl font-semibold tracking-tight text-[var(--theme-ink)] md:text-2xl">
          <ThemeEmblem theme={theme} className="h-5 w-5 shrink-0 text-[var(--theme-accent)]" />
          <span className="truncate" style={{fontFamily: getFontStack(fontDisplay)}}>
            {brandName || "Sammy's"}
          </span>
        </span>

        <div className="flex shrink-0 items-center gap-2">
          <span className="hidden text-xs font-medium text-[var(--theme-ink-muted)] tabular-nums sm:inline md:text-sm">
            6–9 Shots · {settings.countdownSeconds}s Timer
          </span>

          {isAdmin && onOpenAdmin && (
            <button
              type="button"
              onClick={onOpenAdmin}
              title="Open Admin Dashboard"
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[var(--theme-accent)] px-2.5 py-1 text-xs font-semibold text-[var(--theme-accent-text)] transition-colors hover:bg-[var(--theme-accent-hover)] whitespace-nowrap"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>Admin</span>
            </button>
          )}

          <PWAInstallButton />

          <button
            type="button"
            onClick={openCustomizer}
            title="Customize event title, footer, theme & font for this device"
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-surface)] px-2.5 py-1 text-xs font-semibold text-[var(--theme-ink)] transition-colors hover:border-[var(--theme-ink)] whitespace-nowrap"
          >
            <Palette className="h-3.5 w-3.5 text-[var(--theme-accent)]" />
            <span className="hidden sm:inline">Customize</span>
          </button>

          <button
            type="button"
            onClick={onSwitchAccount}
            title={userEmail ? `Signed in as ${userEmail}` : 'Guest mode (7-day retention)'}
            className="inline-flex min-h-[36px] max-w-[160px] items-center gap-1.5 rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-surface)] px-2.5 py-1 text-xs font-medium text-[var(--theme-ink-muted)] transition-colors hover:border-[var(--theme-ink)] hover:text-[var(--theme-ink)]"
          >
            {userEmail ? (
              <>
                <span className="truncate">{userEmail}</span>
                <LogOut className="h-3.5 w-3.5 shrink-0" />
              </>
            ) : (
              <>
                <User className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{isGuest ? 'Guest · 7d' : 'Sign In'}</span>
              </>
            )}
          </button>
        </div>
      </header>

      <main className="flex w-full flex-1 flex-col items-center justify-between gap-4 px-6 pb-6 pt-2 sm:px-10 landscape:min-h-0 landscape:gap-5 landscape:pb-6 md:min-h-0 md:px-14 lg:px-20 xl:px-24">
        {/* Top header: Event title (shown on photostrip) + still theme-matched hero illustration */}
        <section className="flex w-full shrink-0 flex-col items-center justify-center gap-3 text-center sm:flex-row sm:gap-6 sm:text-left landscape:flex-row landscape:gap-6 landscape:text-left">
          <div className="h-24 w-32 shrink-0 overflow-hidden rounded-2xl border border-[var(--theme-hairline)] bg-[var(--theme-surface-alt)] shadow-sm sm:h-28 sm:w-40 md:h-32 md:w-48 lg:h-36 lg:w-52">
            {!imgFailed ? (
              <img
                src={heroImageSrc}
                alt={`Photo booth illustration for ${theme.name || 'the current theme'}`}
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
              className="text-[clamp(1.75rem,3.6vw,3rem)] font-semibold leading-[1.06] tracking-tight text-[var(--theme-ink)]"
              style={{textWrap: 'balance', fontFamily: getFontStack(fontDisplay)}}
            >
              {eventTitle}
            </h1>
            <p className="mt-1.5 max-w-3xl text-sm leading-snug text-[var(--theme-ink-muted)] md:text-base lg:text-lg">
              {settings.welcomeMessage}
            </p>
          </div>
        </section>

        {/* CENTERPIECE: 5-step instructions + See Gallery action right inside the Instructions part */}
        <section className="flex w-full flex-1 flex-col justify-center gap-3 landscape:min-h-0 landscape:gap-4 md:min-h-0">
          <div className="flex shrink-0 items-center justify-between gap-2 px-0.5">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--theme-ink-muted)] md:text-sm">
              How It Works
            </h2>
            <button
              type="button"
              onClick={onOpenGallery}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[var(--theme-accent)]/40 bg-[var(--theme-surface)] px-3.5 py-1.5 text-xs font-semibold text-[var(--theme-accent)] transition-colors hover:bg-[var(--theme-accent)] hover:text-[var(--theme-accent-text)] whitespace-nowrap md:text-sm"
            >
              <Images className="h-4 w-4" />
              <span>See Gallery</span>
            </button>
          </div>

          <ol
            className="grid w-full grid-cols-1 gap-2.5 portrait:flex-1 portrait:grid-rows-5 landscape:flex-none landscape:grid-cols-5 landscape:gap-3 md:landscape:gap-4 lg:landscape:gap-5"
            aria-label="Photo booth instructions"
          >
            {settings.instructions.map((step) => (
              <li
                key={step.number}
                className="relative flex flex-row items-center gap-4 overflow-hidden rounded-2xl border border-[var(--theme-hairline)] bg-[var(--theme-surface)] px-5 py-3 shadow-[0_8px_24px_-16px_rgba(0,0,0,0.22)] landscape:min-h-[190px] landscape:flex-col landscape:items-start landscape:justify-between landscape:gap-4 landscape:p-5 md:landscape:min-h-[220px] md:landscape:p-6 lg:landscape:min-h-[250px] lg:landscape:p-7"
              >
                <span
                  aria-hidden="true"
                  className="absolute inset-x-0 top-0 hidden h-1.5 bg-[var(--theme-accent)]/85 landscape:block"
                />
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--theme-accent)] font-mono text-lg font-bold text-[var(--theme-accent-text)] tabular-nums sm:h-11 sm:w-11 landscape:h-11 landscape:w-11 lg:landscape:h-14 lg:landscape:w-14 landscape:text-xl lg:landscape:text-2xl">
                  {step.number}
                </span>
                <div className="min-w-0">
                  <h3 className="font-sans text-base font-bold leading-tight text-[var(--theme-ink)] sm:text-lg landscape:text-base md:landscape:text-lg lg:landscape:text-xl">
                    {step.title}
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-[var(--theme-ink-muted)] sm:text-sm landscape:mt-1.5 landscape:text-xs md:landscape:text-sm lg:landscape:text-[15px]">
                    {step.description}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        {/* Centered prominent START button */}
        <div className="flex w-full shrink-0 flex-col items-center">
          <button
            type="button"
            onClick={onStart}
            className="group inline-flex min-h-[56px] w-full max-w-md items-center justify-center gap-3 rounded-xl bg-[var(--theme-accent)] px-12 py-3.5 text-lg font-bold tracking-wide text-[var(--theme-accent-text)] shadow-[0_12px_28px_-12px_rgba(0,0,0,0.35)] transition-all duration-150 hover:bg-[var(--theme-accent-hover)] active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--theme-accent)] md:min-h-[64px] md:text-xl"
          >
            <span>START</span>
            <ArrowRight className="h-5 w-5 transition-transform duration-150 group-hover:translate-x-1 md:h-6 md:w-6" />
          </button>
        </div>
      </main>

      {/* Per-device Event Title, Footer, Theme, Font (8 options) & Size Customizer Modal */}
      {showCustomizer && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 backdrop-blur-[2px] sm:p-6"
          onClick={() => setShowCustomizer(false)}
        >
          <div
            className="flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[var(--theme-hairline)] bg-[var(--theme-surface)] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex shrink-0 items-center justify-between gap-4 border-b border-[var(--theme-hairline)] px-5 py-3.5">
              <div>
                <h2 className="font-display text-xl font-semibold text-[var(--theme-ink)]">
                  Customize This Device
                </h2>
                <p className="text-xs text-[var(--theme-ink-muted)]">
                  Event Title &amp; Footer appear on your photo strip. Saved only on this device.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCustomizer(false)}
                aria-label="Close customizer"
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--theme-hairline)] text-[var(--theme-ink-muted)] hover:border-[var(--theme-ink)] hover:text-[var(--theme-ink)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto p-5">
              {/* Event Title (Shown on Photo Strip) */}
              <div>
                <label
                  htmlFor="device-event-title"
                  className="text-xs font-semibold uppercase tracking-wide text-[var(--theme-ink-muted)]"
                >
                  Event Title (Shown on Photo Strip)
                </label>
                <div className="mt-1.5 flex gap-2">
                  <input
                    id="device-event-title"
                    type="text"
                    maxLength={80}
                    value={draftEventTitle}
                    onChange={(e) => setDraftEventTitle(e.target.value)}
                    placeholder={settings.eventTitle}
                    className="min-h-[42px] flex-1 rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-surface-alt)] px-3 text-sm text-[var(--theme-ink)] focus:border-[var(--theme-accent)] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      onSaveDevicePreset({
                        eventTitle: draftEventTitle.trim() || settings.eventTitle,
                      })
                    }
                    className="min-h-[42px] rounded-lg bg-[var(--theme-accent)] px-4 text-xs font-semibold text-[var(--theme-accent-text)] hover:bg-[var(--theme-accent-hover)] whitespace-nowrap"
                  >
                    Apply Title
                  </button>
                </div>
              </div>

              {/* Footer Lines (Shown on Photo Strip) */}
              <div>
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="device-footer-text"
                    className="text-xs font-semibold uppercase tracking-wide text-[var(--theme-ink-muted)]"
                  >
                    Strip Footer Lines (Shown on Photo Strip)
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setDraftFooterText((prev) => (prev ? `${prev}\n` : ''))
                    }
                    className="inline-flex items-center gap-1 rounded-md border border-[var(--theme-hairline)] bg-[var(--theme-surface-alt)] px-2 py-1 text-[11px] font-semibold text-[var(--theme-ink)]"
                  >
                    <Plus className="h-3 w-3" />
                    <span>Add Line</span>
                  </button>
                </div>
                <textarea
                  id="device-footer-text"
                  rows={3}
                  maxLength={240}
                  value={draftFooterText}
                  onChange={(e) => setDraftFooterText(e.target.value)}
                  placeholder="Add date, hashtag, or message (one per line)"
                  className="mt-1.5 w-full rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-surface-alt)] px-3 py-2 text-sm text-[var(--theme-ink)] focus:border-[var(--theme-accent)] focus:outline-none"
                />
                <div className="mt-1.5 flex justify-end">
                  <button
                    type="button"
                    onClick={() => onSaveDevicePreset({footerText: draftFooterText})}
                    className="min-h-[36px] rounded-lg bg-[var(--theme-accent)] px-4 text-xs font-semibold text-[var(--theme-accent-text)] hover:bg-[var(--theme-accent-hover)] whitespace-nowrap"
                  >
                    Apply Footer
                  </button>
                </div>
              </div>

              {/* Font Picker (8 options) */}
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-[var(--theme-ink-muted)]">
                  Font Style (8 options)
                </p>
                <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {ALLOWED_DISPLAY_FONTS.map((font) => {
                    const active = fontDisplay === font;
                    return (
                      <button
                        key={font}
                        type="button"
                        onClick={() =>
                          onSaveDevicePreset({
                            fontDisplay: font,
                            theme: {...theme, fontDisplay: font},
                          })
                        }
                        className={`flex min-h-[42px] items-center justify-center rounded-lg px-2.5 py-2 text-sm transition-all ${
                          active
                            ? 'bg-[var(--theme-accent)] text-[var(--theme-accent-text)] shadow-sm'
                            : 'border border-[var(--theme-hairline)] bg-[var(--theme-surface-alt)] text-[var(--theme-ink)] hover:border-[var(--theme-ink)]'
                        }`}
                        style={{fontFamily: getFontStack(font)}}
                      >
                        <span className="truncate">{font}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Font Size Scale */}
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-[var(--theme-ink-muted)]">
                  Text Size Preset
                </p>
                <div className="mt-2 grid grid-cols-4 gap-2">
                  {FONT_SIZE_OPTIONS.map((opt) => {
                    const active = fontSizeScale === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onSaveDevicePreset({fontSizeScale: opt.id})}
                        className={`flex min-h-[38px] items-center justify-center rounded-lg text-xs font-semibold transition-all ${
                          active
                            ? 'bg-[var(--theme-ink)] text-[var(--theme-surface)]'
                            : 'border border-[var(--theme-hairline)] bg-[var(--theme-surface-alt)] text-[var(--theme-ink)] hover:border-[var(--theme-ink)]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Ready-Made App Themes */}
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-[var(--theme-ink-muted)]">
                  App Theme (This Device)
                </p>
                <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {[DEFAULT_THEME, ...READY_MADE_THEMES].map((preset) => {
                    const active = theme.id === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() =>
                          onSaveDevicePreset({
                            theme: preset,
                            fontDisplay: preset.fontDisplay || fontDisplay,
                          })
                        }
                        className={`flex items-center gap-2.5 rounded-xl border p-2.5 text-left transition-all ${
                          active
                            ? 'border-[var(--theme-accent)] ring-2 ring-[var(--theme-accent)]/35'
                            : 'border-[var(--theme-hairline)] hover:border-[var(--theme-ink)]'
                        }`}
                        style={{backgroundColor: preset.canvas}}
                      >
                        <span
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full shadow-inner"
                          style={{backgroundColor: preset.accent}}
                        >
                          {active && (
                            <Check className="h-3.5 w-3.5" style={{color: preset.accentText}} />
                          )}
                        </span>
                        <div className="min-w-0">
                          <span
                            className="block truncate text-xs font-semibold"
                            style={{color: preset.ink}}
                          >
                            {preset.name}
                          </span>
                          <span
                            className="block truncate text-[10px] opacity-75"
                            style={{color: preset.inkMuted}}
                          >
                            {preset.fontDisplay}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Optional AI Theme Prompt */}
              <div className="rounded-xl border border-[var(--theme-hairline)] bg-[var(--theme-surface-alt)] p-3.5">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-[var(--theme-ink)]">
                  <Sparkles className="h-3.5 w-3.5 text-[var(--theme-accent)]" />
                  <span>Generate Custom Theme (Optional)</span>
                </p>
                <div className="mt-2 flex gap-2">
                  <input
                    type="text"
                    value={aiPrompt}
                    onChange={(e) => setAiPrompt(e.target.value)}
                    placeholder="e.g., Tropical beach sunset with coral"
                    className="min-h-[40px] flex-1 rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-surface)] px-3 text-xs text-[var(--theme-ink)] focus:border-[var(--theme-accent)] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => void handleGenerateTheme()}
                    disabled={isGenerating || !aiPrompt.trim()}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[var(--theme-ink)] px-3.5 text-xs font-semibold text-[var(--theme-surface)] disabled:opacity-50"
                  >
                    {isGenerating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Create'}
                  </button>
                </div>
                {aiError && <p className="mt-1.5 text-[11px] text-red-600">{aiError}</p>}
              </div>
            </div>

            <div className="flex shrink-0 items-center justify-between gap-3 border-t border-[var(--theme-hairline)] bg-[var(--theme-surface-alt)] px-5 py-3">
              <button
                type="button"
                onClick={() => {
                  onResetDevicePreset();
                  setDraftEventTitle(settings.eventTitle);
                  setDraftFooterText(settings.layoutFooterText);
                }}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--theme-ink-muted)] hover:text-[var(--theme-ink)]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Reset this device</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onSaveDevicePreset({
                    eventTitle: draftEventTitle.trim() || settings.eventTitle,
                    footerText: draftFooterText,
                  });
                  setShowCustomizer(false);
                }}
                className="min-h-[40px] rounded-lg bg-[var(--theme-accent)] px-6 text-sm font-semibold text-[var(--theme-accent-text)] hover:bg-[var(--theme-accent-hover)]"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
