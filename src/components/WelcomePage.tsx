import {
  ArrowRight,
  Camera,
  Check,
  Images,
  Loader2,
  LogOut,
  Palette,
  Pencil,
  Plus,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  User,
  X,
} from 'lucide-react';
import {useState} from 'react';
import {
  ALLOWED_DISPLAY_FONTS,
  DEFAULT_THEME,
  FONT_SIZE_OPTIONS,
  getFontStack,
  splitFooterLines,
  type BoothSettings,
  type BoothTheme,
  type FontSizeScale,
  type ThemeFontDisplay,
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

const HERO_IMAGE_PATH =
  '/src/assets/images/welcome_booth_cartoon_1798120165006.jpg';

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
  const [editingFooterInline, setEditingFooterInline] = useState(false);
  const [inlineFooterDraft, setInlineFooterDraft] = useState(footerText);
  const [aiPrompt, setAiPrompt] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [aiError, setAiError] = useState('');

  const footerLines = splitFooterLines(footerText);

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

  const handleSaveInlineFooter = () => {
    onSaveDevicePreset({footerText: inlineFooterDraft});
    setEditingFooterInline(false);
  };

  return (
    <div className="flex min-h-[100dvh] flex-col bg-transparent text-[var(--theme-ink)] md:h-[100dvh] md:overflow-hidden">
      {/* Compact top header showing Admin-set booth name (read-only) & account badge */}
      <header className="mx-auto flex w-full max-w-6xl shrink-0 items-center justify-between gap-3 px-4 py-2.5 md:px-10 md:py-3">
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

      <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col items-center justify-between gap-3 px-4 pb-5 pt-1 md:min-h-0 md:gap-4 md:px-10 md:pb-6">
        {/* Top compact header: Event title (shown on photostrip) + hero illustration */}
        <section className="flex w-full shrink-0 flex-col items-center justify-center gap-3 text-center sm:flex-row sm:gap-4 sm:text-left">
          <div className="h-20 w-28 shrink-0 overflow-hidden rounded-xl border border-[var(--theme-hairline)] bg-[var(--theme-surface-alt)] shadow-sm sm:h-24 sm:w-36 md:h-28 md:w-40">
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
                <Camera className="h-7 w-7 text-[var(--theme-ink-muted)]" />
              </div>
            )}
          </div>

          <div className="min-w-0 flex-1">
            <h1
              className="text-[clamp(1.6rem,3.3vw,2.6rem)] font-semibold leading-[1.08] tracking-tight text-[var(--theme-ink)]"
              style={{textWrap: 'balance', fontFamily: getFontStack(fontDisplay)}}
            >
              {eventTitle}
            </h1>
            <p className="mt-1 max-w-xl text-xs leading-snug text-[var(--theme-ink-muted)] sm:text-sm md:text-[15px]">
              {settings.welcomeMessage}
            </p>
          </div>
        </section>

        {/* CENTERPIECE: 5-step instructions + See Gallery action right inside the Instructions part */}
        <section className="flex w-full flex-1 flex-col justify-center gap-2.5 md:min-h-0">
          <div className="flex items-center justify-between gap-2 px-1">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--theme-ink-muted)]">
              How It Works
            </h2>
            <button
              type="button"
              onClick={onOpenGallery}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[var(--theme-accent)]/40 bg-[var(--theme-surface)] px-3 py-1 text-xs font-semibold text-[var(--theme-accent)] transition-colors hover:bg-[var(--theme-accent)] hover:text-[var(--theme-accent-text)] whitespace-nowrap"
            >
              <Images className="h-3.5 w-3.5" />
              <span>See Gallery</span>
            </button>
          </div>

          <ol
            className="grid w-full flex-1 gap-2 md:min-h-0 md:max-h-[430px] md:grid-rows-5 md:gap-2.5"
            aria-label="Photo booth instructions"
          >
            {settings.instructions.map((step) => (
              <li
                key={step.number}
                className="flex items-center gap-3.5 rounded-xl border border-[var(--theme-hairline)] bg-[var(--theme-surface)] px-4 py-2.5 shadow-[0_6px_18px_-14px_rgba(0,0,0,0.22)] md:gap-5 md:px-6 md:py-3"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--theme-accent)] font-mono text-base font-bold text-[var(--theme-accent-text)] tabular-nums md:h-11 md:w-11 md:text-xl">
                  {step.number}
                </span>
                <div className="min-w-0">
                  <h3 className="font-sans text-base font-bold leading-tight text-[var(--theme-ink)] md:text-lg">
                    {step.title}
                  </h3>
                  <p className="mt-0.5 text-xs leading-snug text-[var(--theme-ink-muted)] md:text-sm">
                    {step.description}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        {/* Centered prominent START button + directly editable photo strip footer line */}
        <div className="flex w-full shrink-0 flex-col items-center gap-2">
          <button
            type="button"
            onClick={onStart}
            className="group inline-flex min-h-[54px] w-full max-w-sm items-center justify-center gap-3 rounded-xl bg-[var(--theme-accent)] px-10 py-3 text-lg font-bold tracking-wide text-[var(--theme-accent-text)] shadow-[0_12px_28px_-12px_rgba(0,0,0,0.35)] transition-all duration-150 hover:bg-[var(--theme-accent-hover)] active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--theme-accent)] md:min-h-[60px] md:text-xl"
          >
            <span>START</span>
            <ArrowRight className="h-5 w-5 transition-transform duration-150 group-hover:translate-x-1 md:h-6 md:w-6" />
          </button>

          {editingFooterInline ? (
            <div className="flex w-full max-w-md flex-col gap-1.5 rounded-xl border border-[var(--theme-hairline)] bg-[var(--theme-surface)] p-2.5 shadow-sm">
              <textarea
                rows={2}
                maxLength={240}
                value={inlineFooterDraft}
                onChange={(e) => setInlineFooterDraft(e.target.value)}
                placeholder="Strip footer text (one per line)..."
                aria-label="Edit photo strip footer"
                className="w-full rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-surface-alt)] px-2.5 py-1.5 text-xs text-[var(--theme-ink)] focus:border-[var(--theme-accent)] focus:outline-none"
              />
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setInlineFooterDraft((prev) => (prev ? `${prev}\n` : ''))
                  }
                  className="inline-flex items-center gap-1 rounded-md border border-[var(--theme-hairline)] bg-[var(--theme-surface-alt)] px-2 py-1 text-[11px] font-semibold text-[var(--theme-ink)]"
                >
                  <Plus className="h-3 w-3" />
                  <span>Add Line</span>
                </button>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setEditingFooterInline(false)}
                    className="rounded-md px-2.5 py-1 text-[11px] font-semibold text-[var(--theme-ink-muted)] hover:text-[var(--theme-ink)]"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveInlineFooter}
                    className="rounded-md bg-[var(--theme-accent)] px-3 py-1 text-[11px] font-semibold text-[var(--theme-accent-text)] hover:bg-[var(--theme-accent-hover)]"
                  >
                    Save Footer
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-center gap-2 text-center text-[11px] text-[var(--theme-ink-muted)] md:text-xs">
              <span>
                {footerLines.length > 0
                  ? footerLines.join(' · ')
                  : isGuest && !userEmail
                    ? 'Guest mode · Database photos removed after 7 days'
                    : 'Instant print & sendable MP4 video keepsakes'}
              </span>
              <button
                type="button"
                onClick={() => {
                  setInlineFooterDraft(footerText);
                  setEditingFooterInline(true);
                }}
                className="inline-flex items-center gap-1 rounded-md border border-[var(--theme-hairline)] bg-[var(--theme-surface)] px-2 py-0.5 text-[11px] font-semibold text-[var(--theme-ink-muted)] transition-colors hover:border-[var(--theme-ink)] hover:text-[var(--theme-ink)]"
              >
                <Pencil className="h-2.5 w-2.5" />
                <span>Edit Footer</span>
              </button>
            </div>
          )}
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
