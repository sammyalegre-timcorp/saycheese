import {
  ArrowLeft,
  Check,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Minus,
  Palette,
  Plus,
  QrCode,
  RotateCcw,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import {useCallback, useEffect, useRef, useState} from 'react';
import {
  deleteAdminSession,
  fetchAdminSessions,
  fetchBoothSettings,
  generateAdminTheme,
  resetAdminSettings,
  saveAdminSettings,
} from '../lib/api.ts';
import {
  deleteFirestoreSession,
  listFirestoreSessions,
} from '../lib/firebaseSessions.ts';
import {buildSessionShareUrl, generateQrDataUrl} from '../lib/qr.ts';
import {
  DEFAULT_THEME,
  LAYOUTS,
  resolveThemeStyle,
  type BoothSession,
  type BoothSettings,
  type BoothTheme,
  type LayoutId,
} from '../shared/types.ts';
import {PhotoStripPreview} from './PhotoStripPreview.tsx';
import {getThemeStyleLabel, ThemeEmblem} from './ThemeBackdrop.tsx';

interface AdminPageProps {
  onSettingsUpdated: (settings: BoothSettings) => void;
  onThemePreview: (theme: BoothTheme) => void;
  onGoToBooth: () => void;
  onOpenSession: (sessionId: string) => void;
}

type AdminTab = 'theme' | 'event' | 'controls' | 'instructions' | 'sessions';

const SAMPLE_PREVIEW_IMAGE =
  '/src/assets/images/welcome_booth_cartoon_1798120165006.jpg';

const READY_MADE_THEMES: BoothTheme[] = [
  {
    id: 'preset-christmas-red',
    name: 'Christmas Red',
    style: 'christmas',
    prompt: 'Christmas themed with red as the main color',
    description: 'Snowy cream paired with classic holly red and evergreen ink.',
    canvas: '#FBF6F4',
    surface: '#FFFFFF',
    surfaceAlt: '#F3E7E3',
    ink: '#1C2E24',
    inkMuted: '#5C4440',
    hairline: '#E6D2CC',
    accent: '#B91C2E',
    accentHover: '#961524',
    accentText: '#FFFFFF',
    darkroomBg: '#121916',
    fontDisplay: 'Playfair Display',
    defaultBorderColor: 'red',
  },
  {
    id: 'preset-pixel-arcade',
    name: 'Pixel Arcade',
    style: 'pixel',
    prompt: 'Retro 8-bit pixel game arcade theme',
    description: 'Crisp retro CRT indigo with pixel display typography and electric lime.',
    canvas: '#121329',
    surface: '#1A1C3A',
    surfaceAlt: '#24274E',
    ink: '#F4F7FF',
    inkMuted: '#B8C1EC',
    hairline: '#343A6E',
    accent: '#39D353',
    accentHover: '#2BB643',
    accentText: '#0A160D',
    darkroomBg: '#090A17',
    fontDisplay: 'Silkscreen',
    defaultBorderColor: 'black',
  },
  {
    id: 'preset-cutesy-pastel',
    name: 'Cutesy Pastel',
    style: 'cutesy',
    prompt: 'Cutesy pastel kawaii celebration theme',
    description: 'Sweet strawberry milk cream with playful rounded type and berry pink.',
    canvas: '#FFF5F8',
    surface: '#FFFFFF',
    surfaceAlt: '#FCE6EE',
    ink: '#472135',
    inkMuted: '#82506A',
    hairline: '#F3CFD9',
    accent: '#F05D95',
    accentHover: '#D9447D',
    accentText: '#FFFFFF',
    darkroomBg: '#1D0F17',
    fontDisplay: 'Fredoka',
    defaultBorderColor: 'pink',
  },
  {
    id: 'preset-midnight-gold',
    name: 'Midnight Gold',
    style: 'gala',
    prompt: 'Midnight gold New Year’s Eve gala',
    description: 'Deep tuxedo obsidian lit by warm champagne gold.',
    canvas: '#0F1014',
    surface: '#171920',
    surfaceAlt: '#21242E',
    ink: '#F8F4EC',
    inkMuted: '#BEB5A2',
    hairline: '#2D313D',
    accent: '#D4A843',
    accentHover: '#BE922D',
    accentText: '#111110',
    darkroomBg: '#07080A',
    fontDisplay: 'Playfair Display',
    defaultBorderColor: 'black',
  },
  {
    id: 'preset-sage-wedding',
    name: 'Sage Wedding',
    style: 'botanical',
    prompt: 'Sage garden outdoor wedding',
    description: 'Soft linen ivory with botanical sage accents.',
    canvas: '#F6F7F3',
    surface: '#FFFFFF',
    surfaceAlt: '#E9EDE3',
    ink: '#223127',
    inkMuted: '#55665A',
    hairline: '#D6DDD0',
    accent: '#4F6F58',
    accentHover: '#3E5945',
    accentText: '#FFFFFF',
    darkroomBg: '#101612',
    fontDisplay: 'Fraunces',
    defaultBorderColor: 'green',
  },
  {
    id: 'preset-neon-arcade',
    name: 'Neon Arcade',
    style: 'neon',
    prompt: 'Retro 80s neon arcade birthday',
    description: 'Electric twilight slate powered by arcade magenta.',
    canvas: '#120E24',
    surface: '#1B1533',
    surfaceAlt: '#251D44',
    ink: '#F8F5FF',
    inkMuted: '#C5B9E6',
    hairline: '#362B61',
    accent: '#E83A8C',
    accentHover: '#CC2875',
    accentText: '#FFFFFF',
    darkroomBg: '#090612',
    fontDisplay: 'Bricolage Grotesque',
    defaultBorderColor: 'purple',
  },
  {
    id: 'preset-blush-rose',
    name: 'Blush Rose',
    style: 'cutesy',
    prompt: 'Blush pink rose celebration',
    description: 'Silky rosewater canvas with romantic berry accents.',
    canvas: '#FCF4F7',
    surface: '#FFFFFF',
    surfaceAlt: '#F5E4EB',
    ink: '#381625',
    inkMuted: '#73485B',
    hairline: '#EAD1DC',
    accent: '#C9386B',
    accentHover: '#A82A57',
    accentText: '#FFFFFF',
    darkroomBg: '#180B11',
    fontDisplay: 'Playfair Display',
    defaultBorderColor: 'pink',
  },
  {
    id: 'preset-coastal-blue',
    name: 'Coastal Blue',
    style: 'coastal',
    prompt: 'Warm coastal sunset brunch',
    description: 'Sunlit sea-glass cream with crisp coastal navy.',
    canvas: '#F4F8FB',
    surface: '#FFFFFF',
    surfaceAlt: '#E5EFF7',
    ink: '#13283D',
    inkMuted: '#4A647A',
    hairline: '#D0DFEC',
    accent: '#1E5FA8',
    accentHover: '#164A85',
    accentText: '#FFFFFF',
    darkroomBg: '#0A131C',
    fontDisplay: 'Outfit',
    defaultBorderColor: 'blue',
  },
  {
    id: 'preset-autumn-harvest',
    name: 'Autumn Harvest',
    style: 'autumn',
    prompt: 'Cozy autumn harvest festival',
    description: 'Toasted parchment warmed by spiced terracotta.',
    canvas: '#FAF4EC',
    surface: '#FFFFFF',
    surfaceAlt: '#F0E3D3',
    ink: '#2D1D14',
    inkMuted: '#694D3E',
    hairline: '#E2CEB8',
    accent: '#B54A24',
    accentHover: '#963A1A',
    accentText: '#FFFFFF',
    darkroomBg: '#140E0B',
    fontDisplay: 'Fraunces',
    defaultBorderColor: 'brown',
  },
  {
    id: 'preset-monochrome',
    name: 'Monochrome',
    style: 'monochrome',
    prompt: 'Minimalist black and white fashion show',
    description: 'Stark gallery white with razor-sharp charcoal contrast.',
    canvas: '#F5F5F5',
    surface: '#FFFFFF',
    surfaceAlt: '#E8E8E8',
    ink: '#0E0E0E',
    inkMuted: '#525252',
    hairline: '#D4D4D4',
    accent: '#141414',
    accentHover: '#2B2B2B',
    accentText: '#FFFFFF',
    darkroomBg: '#080808',
    fontDisplay: 'DM Sans',
    defaultBorderColor: 'black',
  },
  {
    id: 'preset-spooky-halloween',
    name: 'Spooky Night',
    style: 'spooky',
    prompt: 'Spooky Halloween party with pumpkin orange',
    description: 'Charcoal plum dusk lit up by carved pumpkin orange.',
    canvas: '#15101C',
    surface: '#20182A',
    surfaceAlt: '#2C2239',
    ink: '#FAF3E8',
    inkMuted: '#C9BACF',
    hairline: '#3E3150',
    accent: '#F06A1A',
    accentHover: '#CF540C',
    accentText: '#FFFFFF',
    darkroomBg: '#0A070E',
    fontDisplay: 'Bricolage Grotesque',
    defaultBorderColor: 'black',
  },
  {
    id: 'preset-royal-lavender',
    name: 'Royal Lavender',
    style: 'royal',
    prompt: 'Royal lavender prom night theme',
    description: 'Airy lilac mist accented by deep plum and violet.',
    canvas: '#F7F4FB',
    surface: '#FFFFFF',
    surfaceAlt: '#ECE5F5',
    ink: '#281A3D',
    inkMuted: '#5E4B78',
    hairline: '#DDD2EC',
    accent: '#6838A8',
    accentHover: '#532A8A',
    accentText: '#FFFFFF',
    darkroomBg: '#120C1C',
    fontDisplay: 'Outfit',
    defaultBorderColor: 'purple',
  },
  {
    id: 'preset-golden-sunshine',
    name: 'Golden Sunshine',
    style: 'sunshine',
    prompt: 'Cheerful yellow sunshine birthday theme',
    description: 'Warm buttercream paper brightened by honey amber.',
    canvas: '#FDF9EE',
    surface: '#FFFFFF',
    surfaceAlt: '#F4ECCF',
    ink: '#2B220A',
    inkMuted: '#66562C',
    hairline: '#E6D9B3',
    accent: '#C98A00',
    accentHover: '#A67200',
    accentText: '#FFFFFF',
    darkroomBg: '#171207',
    fontDisplay: 'Fredoka',
    defaultBorderColor: 'yellow',
  },
  {
    id: 'preset-emerald-forest',
    name: 'Emerald Forest',
    style: 'botanical',
    prompt: 'Lush emerald forest botanical theme',
    description: 'Mint-tinted linen paired with deep forest emerald.',
    canvas: '#F3F8F5',
    surface: '#FFFFFF',
    surfaceAlt: '#E2EEE7',
    ink: '#122B20',
    inkMuted: '#436355',
    hairline: '#CBE0D4',
    accent: '#18704B',
    accentHover: '#11573A',
    accentText: '#FFFFFF',
    darkroomBg: '#09140F',
    fontDisplay: 'Outfit',
    defaultBorderColor: 'green',
  },
  {
    id: 'preset-matcha-cafe',
    name: 'Matcha Cafe',
    style: 'matcha',
    prompt: 'Cozy matcha latte cafe aesthetic',
    description: 'Warm oat milk paper with ceremonial matcha green.',
    canvas: '#F6F5EE',
    surface: '#FFFFFF',
    surfaceAlt: '#E9E9DA',
    ink: '#252B1E',
    inkMuted: '#58614D',
    hairline: '#D8DAC7',
    accent: '#5C7B47',
    accentHover: '#496337',
    accentText: '#FFFFFF',
    darkroomBg: '#11140E',
    fontDisplay: 'Fraunces',
    defaultBorderColor: 'green',
  },
  {
    id: 'preset-cherry-blossom',
    name: 'Cherry Blossom',
    style: 'sakura',
    prompt: 'Japanese sakura cherry blossom spring theme',
    description: 'Pale sakura petal canvas with plum blossom contrast.',
    canvas: '#FFF6F8',
    surface: '#FFFFFF',
    surfaceAlt: '#F8E7EC',
    ink: '#3C1D28',
    inkMuted: '#784C5C',
    hairline: '#EED4DC',
    accent: '#D85A82',
    accentHover: '#BA4269',
    accentText: '#FFFFFF',
    darkroomBg: '#1A0D12',
    fontDisplay: 'Playfair Display',
    defaultBorderColor: 'pink',
  },
  {
    id: 'preset-sunset-coral',
    name: 'Sunset Coral',
    style: 'coral',
    prompt: 'Vibrant tropical sunset coral party theme',
    description: 'Sun-baked peach sand energized by tropical coral.',
    canvas: '#FDF5F1',
    surface: '#FFFFFF',
    surfaceAlt: '#F7E5DC',
    ink: '#331B16',
    inkMuted: '#6F4941',
    hairline: '#ECD1C6',
    accent: '#D95338',
    accentHover: '#B84027',
    accentText: '#FFFFFF',
    darkroomBg: '#170C09',
    fontDisplay: 'Bricolage Grotesque',
    defaultBorderColor: 'red',
  },
  {
    id: 'preset-winter-wonderland',
    name: 'Winter Frost',
    style: 'winter',
    prompt: 'Icy winter wonderland blue and silver theme',
    description: 'Crisp snowflake white paired with glacial sapphire.',
    canvas: '#F2F7FC',
    surface: '#FFFFFF',
    surfaceAlt: '#E2EDF7',
    ink: '#13263B',
    inkMuted: '#4A637D',
    hairline: '#CDDCEB',
    accent: '#276EB0',
    accentHover: '#1D568C',
    accentText: '#FFFFFF',
    darkroomBg: '#0A131E',
    fontDisplay: 'Playfair Display',
    defaultBorderColor: 'blue',
  },
];

export function AdminPage({
  onSettingsUpdated,
  onThemePreview,
  onGoToBooth,
  onOpenSession,
}: AdminPageProps) {
  const [draft, setDraft] = useState<BoothSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState('');
  const [saveError, setSaveError] = useState('');
  const [confirmReset, setConfirmReset] = useState(false);

  const [themePrompt, setThemePrompt] = useState('');
  const [generatingTheme, setGeneratingTheme] = useState(false);
  const [themeError, setThemeError] = useState('');

  const [sessions, setSessions] = useState<BoothSession[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(false);
  const [activeTab, setActiveTab] = useState<AdminTab>('theme');
  const [qrModalSession, setQrModalSession] = useState<BoothSession | null>(null);
  const [qrModalDataUrl, setQrModalDataUrl] = useState('');
  const [qrCopied, setQrCopied] = useState(false);
  const [showPin, setShowPin] = useState(false);

  const onThemePreviewRef = useRef(onThemePreview);
  useEffect(() => {
    onThemePreviewRef.current = onThemePreview;
  }, [onThemePreview]);

  const loadAdminData = useCallback(async () => {
    setLoading(true);
    setLoadingSessions(true);
    try {
      const [settingsData, serverSessionsResult, firestoreSessionsResult] =
        await Promise.all([
          fetchBoothSettings(),
          fetchAdminSessions().catch(() => [] as BoothSession[]),
          listFirestoreSessions(50).catch(() => [] as BoothSession[]),
        ]);

      // Merge unique sessions by id, preferring the richer record
      const mergedMap = new Map<string, BoothSession>();
      const richness = (s: BoothSession) =>
        (s.finalPhoto ? 10 : 0) + s.photos.length + s.videos.length;

      for (const s of [...firestoreSessionsResult, ...serverSessionsResult]) {
        const existing = mergedMap.get(s.id);
        if (!existing || richness(s) > richness(existing)) {
          mergedMap.set(s.id, s);
        }
      }

      const merged = Array.from(mergedMap.values()).sort((a, b) =>
        a.createdAt < b.createdAt ? 1 : -1
      );

      setDraft(settingsData);
      setThemePrompt(settingsData.theme?.prompt || '');
      setSessions(merged);
      if (settingsData.theme) {
        onThemePreviewRef.current(settingsData.theme);
      }
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Failed to load admin data.');
    } finally {
      setLoading(false);
      setLoadingSessions(false);
    }
  }, []);

  useEffect(() => {
    void loadAdminData();
  }, [loadAdminData]);

  const toggleLayout = (layoutId: LayoutId) => {
    if (!draft) return;
    const exists = draft.enabledLayouts.includes(layoutId);
    if (exists && draft.enabledLayouts.length === 1) {
      return;
    }
    const next = exists
      ? draft.enabledLayouts.filter((id) => id !== layoutId)
      : [...draft.enabledLayouts, layoutId];
    setDraft({...draft, enabledLayouts: next});
    setSaveMessage('');
  };

  const updateInstruction = (
    idx: number,
    field: 'title' | 'description',
    value: string
  ) => {
    if (!draft) return;
    const next = draft.instructions.map((step, i) =>
      i === idx ? {...step, [field]: value} : step
    );
    setDraft({...draft, instructions: next});
    setSaveMessage('');
  };

  const handleSave = async (nextDraft?: BoothSettings) => {
    const payload = nextDraft ?? draft;
    if (!payload) return;
    const cleanedPin = (payload.boothPin ?? '1234').replace(/\D/g, '').slice(0, 8);
    if (payload.boothPinEnabled !== false && cleanedPin.length > 0 && cleanedPin.length < 4) {
      setSaveError('Booth PIN must be 4 to 8 digits (or turn the lock off).');
      return;
    }
    const normalizedPayload: BoothSettings = {
      ...payload,
      boothPin: cleanedPin || (payload.boothPinEnabled !== false ? '1234' : ''),
      boothPinEnabled: payload.boothPinEnabled !== false && (cleanedPin.length >= 4 || payload.boothPinEnabled === undefined),
    };
    setSaving(true);
    setSaveError('');
    setSaveMessage('');
    try {
      const updated = await saveAdminSettings(normalizedPayload);
      setDraft(updated);
      onSettingsUpdated(updated);
      onThemePreview(updated.theme);
      setSaveMessage('Changes saved and applied across the photo booth.');
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Could not save settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleGenerateTheme = async (promptOverride?: string) => {
    const prompt = (promptOverride ?? themePrompt).trim();
    if (!prompt || !draft) {
      setThemeError('Describe the event theme you want to create.');
      return;
    }
    setThemePrompt(prompt);
    setGeneratingTheme(true);
    setThemeError('');
    setSaveMessage('');
    try {
      const generated = await generateAdminTheme(prompt);
      const updatedDraft = {...draft, theme: generated};
      setDraft(updatedDraft);
      onThemePreview(generated);
      // Persist immediately so reloading or returning to the booth keeps the theme
      await handleSave(updatedDraft);
      setSaveMessage(`Theme "${generated.name}" generated and applied to the entire app.`);
    } catch (err) {
      setThemeError(
        err instanceof Error
          ? err.message
          : 'Could not generate a theme right now. Please try again.'
      );
    } finally {
      setGeneratingTheme(false);
    }
  };

  const handleApplyReadyTheme = async (theme: BoothTheme) => {
    if (!draft) return;
    setThemeError('');
    setThemePrompt(theme.prompt);
    const updatedDraft = {...draft, theme};
    setDraft(updatedDraft);
    onThemePreview(theme);
    await handleSave(updatedDraft);
    setSaveMessage(`Theme "${theme.name}" applied across the entire app.`);
  };

  const handleOpenSessionQr = async (s: BoothSession) => {
    setQrModalSession(s);
    setQrCopied(false);
    setQrModalDataUrl(s.qrDataUrl || '');
    try {
      const shareUrl = s.shareUrl || buildSessionShareUrl(s.id);
      const qr = s.qrDataUrl || (await generateQrDataUrl(shareUrl));
      setQrModalDataUrl(qr);
    } catch {
      // Keep blank gracefully if QR generation fails
    }
  };

  const handleCopyQrLink = async () => {
    if (!qrModalSession) return;
    const shareUrl = qrModalSession.shareUrl || buildSessionShareUrl(qrModalSession.id);
    try {
      await navigator.clipboard.writeText(shareUrl);
      setQrCopied(true);
      setTimeout(() => setQrCopied(false), 2000);
    } catch {
      // Clipboard may be blocked
    }
  };

  const handleResetThemeOnly = async () => {
    if (!draft) return;
    const updatedDraft = {...draft, theme: {...DEFAULT_THEME}};
    setDraft(updatedDraft);
    setThemePrompt(DEFAULT_THEME.prompt);
    onThemePreview(DEFAULT_THEME);
    setThemeError('');
    await handleSave(updatedDraft);
  };

  const handleResetAll = async () => {
    setSaving(true);
    setSaveError('');
    setSaveMessage('');
    try {
      const reset = await resetAdminSettings();
      setDraft(reset);
      setThemePrompt(reset.theme.prompt);
      onSettingsUpdated(reset);
      onThemePreview(reset.theme);
      setConfirmReset(false);
      setSaveMessage('All settings and theme restored to defaults.');
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Could not reset settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteSession = async (sessionId: string) => {
    try {
      const results = await Promise.allSettled([
        deleteAdminSession(sessionId),
        deleteFirestoreSession(sessionId),
      ]);
      const anySucceeded = results.some((r) => r.status === 'fulfilled');
      if (anySucceeded) {
        setSessions((prev) => prev.filter((s) => s.id !== sessionId));
      } else {
        setSaveError('Could not delete session.');
      }
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Could not delete session.');
    }
  };

  if (loading && !draft) {
    return (
      <div className="flex h-screen items-center justify-center bg-[var(--theme-canvas)]">
        <Loader2 className="h-7 w-7 animate-spin text-[var(--theme-accent)]" />
      </div>
    );
  }

  const tabs: {id: AdminTab; label: string}[] = [
    {id: 'theme', label: 'Theme Maker'},
    {id: 'event', label: 'Event & Title'},
    {id: 'controls', label: 'Timer & Layouts'},
    {id: 'instructions', label: 'Instructions'},
    {id: 'sessions', label: `Sessions (${sessions.length})`},
  ];

  const activeTheme = draft?.theme || DEFAULT_THEME;

  return (
    <div className="flex min-h-screen flex-col bg-transparent text-[var(--theme-ink)] md:h-screen md:overflow-hidden">
      {/* Top Bar */}
      <header className="shrink-0 border-b border-[var(--theme-hairline)] bg-[var(--theme-surface)]/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-3 md:px-10">
          <div className="flex min-w-0 items-center gap-6">
            <span className="inline-flex items-center gap-2 font-display text-xl font-semibold tracking-tight text-[var(--theme-ink)] whitespace-nowrap shrink-0">
              <ThemeEmblem theme={activeTheme} className="h-4.5 w-4.5 text-[var(--theme-accent)]" />
              <span>{draft?.brandName || "Sammy's"}</span>
            </span>
            <nav className="hidden items-center gap-4 text-sm font-medium lg:flex">
              {tabs.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`whitespace-nowrap shrink-0 border-b-2 py-1 transition-colors tabular-nums ${
                    activeTab === tab.id
                      ? 'border-[var(--theme-accent)] text-[var(--theme-ink)]'
                      : 'border-transparent text-[var(--theme-ink-muted)] hover:text-[var(--theme-ink)]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </nav>
          </div>

          <button
            type="button"
            onClick={onGoToBooth}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-canvas)] px-4 py-1.5 text-xs font-semibold text-[var(--theme-ink)] transition-colors hover:border-[var(--theme-ink)] whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Open Booth</span>
          </button>
        </div>

        {/* Tablet/mobile tab bar */}
        <div className="flex gap-1.5 overflow-x-auto border-t border-[var(--theme-hairline)] px-4 py-2 lg:hidden">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 tabular-nums ${
                activeTab === tab.id
                  ? 'bg-[var(--theme-accent)] text-[var(--theme-accent-text)]'
                  : 'text-[var(--theme-ink-muted)] hover:bg-[var(--theme-surface-alt)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </header>

      {/* Main single-screen workspace */}
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-4 px-6 py-4 md:min-h-0 md:px-10">
        {saveError && (
          <p
            role="alert"
            className="shrink-0 rounded-lg border border-red-400/40 bg-red-500/10 px-4 py-2 text-xs font-medium text-red-700"
          >
            {saveError}
          </p>
        )}

        {saveMessage && (
          <p
            role="status"
            className="shrink-0 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-4 py-2 text-xs font-medium text-emerald-700"
          >
            {saveMessage}
          </p>
        )}

        {/* TAB 1: AI THEME MAKER */}
        {activeTab === 'theme' && draft && (
          <div className="grid flex-1 gap-6 md:min-h-0 lg:grid-cols-12">
            <section className="flex flex-col justify-between gap-3 rounded-xl border border-[var(--theme-hairline)] bg-[var(--theme-surface)] p-4 md:min-h-0 lg:col-span-7">
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h1 className="font-display text-xl font-semibold tracking-tight text-[var(--theme-ink)]">
                      AI Theme Maker
                    </h1>
                    <p className="mt-0.5 text-xs text-[var(--theme-ink-muted)]">
                      Transforms colors, card shapes, icons, and animations across the entire app.
                    </p>
                  </div>
                  <Palette className="h-5 w-5 shrink-0 text-[var(--theme-accent)]" />
                </div>

                <div>
                  <label
                    htmlFor="theme-prompt-input"
                    className="block text-xs font-semibold text-[var(--theme-ink)]"
                  >
                    Custom theme prompt
                  </label>
                  <div className="mt-1 flex flex-col gap-2 sm:flex-row">
                    <textarea
                      id="theme-prompt-input"
                      rows={1}
                      maxLength={280}
                      value={themePrompt}
                      onChange={(e) => {
                        setThemePrompt(e.target.value);
                        setThemeError('');
                      }}
                      placeholder="e.g., Retro pixel arcade birthday with bright lime accents"
                      className="min-h-[42px] flex-1 resize-none rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-canvas)] px-3 py-2 text-sm text-[var(--theme-ink)] focus:border-[var(--theme-ink)] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => void handleGenerateTheme()}
                      disabled={generatingTheme}
                      className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg bg-[var(--theme-accent)] px-5 py-2 text-xs font-semibold text-[var(--theme-accent-text)] transition-colors hover:bg-[var(--theme-accent-hover)] disabled:opacity-65 whitespace-nowrap shrink-0"
                    >
                      {generatingTheme ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          <span>Generating...</span>
                        </>
                      ) : (
                        <span>Generate Theme</span>
                      )}
                    </button>
                  </div>
                </div>

                <div>
                  <p className="text-xs font-semibold text-[var(--theme-ink-muted)]">
                    Ready-made themes ({READY_MADE_THEMES.length})
                  </p>
                  <div className="mt-1.5 grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                    {READY_MADE_THEMES.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        disabled={saving || generatingTheme}
                        onClick={() => void handleApplyReadyTheme(preset)}
                        className={`inline-flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-left text-xs font-medium transition-colors disabled:opacity-50 ${
                          activeTheme.id === preset.id
                            ? 'border-[var(--theme-accent)] bg-[var(--theme-surface-alt)] text-[var(--theme-ink)] ring-1 ring-[var(--theme-accent)]'
                            : 'border-[var(--theme-hairline)] bg-[var(--theme-canvas)] text-[var(--theme-ink)] hover:border-[var(--theme-ink)]'
                        }`}
                      >
                        <span
                          className="flex h-5 w-5 shrink-0 items-center justify-center rounded border border-black/15"
                          style={{backgroundColor: preset.canvas, color: preset.accent}}
                          title={preset.name}
                        >
                          <ThemeEmblem theme={preset} className="h-3 w-3" />
                        </span>
                        <span className="truncate">{preset.name}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {themeError && (
                  <p
                    role="alert"
                    className="rounded-lg border border-red-400/40 bg-red-500/10 px-3.5 py-2 text-xs font-medium text-red-700"
                  >
                    {themeError}
                  </p>
                )}
              </div>

              {/* Active palette summary */}
              <div className="border-t border-[var(--theme-hairline)] pt-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div>
                    <p className="inline-flex items-center gap-2 font-display text-lg font-semibold text-[var(--theme-ink)]">
                      <ThemeEmblem theme={activeTheme} className="h-4.5 w-4.5 text-[var(--theme-accent)]" />
                      <span>Active: {activeTheme.name}</span>
                    </p>
                    <p className="text-xs text-[var(--theme-ink-muted)]">
                      {activeTheme.description} · Style: {getThemeStyleLabel(resolveThemeStyle(activeTheme))} · Font: {activeTheme.fontDisplay}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleResetThemeOnly()}
                    disabled={saving || generatingTheme}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--theme-ink-muted)] hover:text-[var(--theme-ink)]"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Default Theme</span>
                  </button>
                </div>

                <div className="mt-3 grid grid-cols-5 gap-2.5">
                  {[
                    {label: 'Canvas', hex: activeTheme.canvas},
                    {label: 'Surface', hex: activeTheme.surface},
                    {label: 'Text', hex: activeTheme.ink},
                    {label: 'Muted', hex: activeTheme.inkMuted},
                    {label: 'Accent', hex: activeTheme.accent},
                  ].map((swatch) => (
                    <div key={swatch.label} className="flex items-center gap-2">
                      <span
                        className="h-6 w-6 shrink-0 rounded border border-black/15"
                        style={{backgroundColor: swatch.hex}}
                      />
                      <div className="min-w-0">
                        <p className="truncate text-[11px] font-semibold text-[var(--theme-ink)]">
                          {swatch.label}
                        </p>
                        <p className="truncate font-mono text-[10px] text-[var(--theme-ink-muted)]">
                          {swatch.hex}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </section>

            {/* Right: Live preview of theme on booth UI + strip */}
            <aside className="flex flex-col items-center justify-center gap-3 overflow-hidden rounded-xl border border-[var(--theme-hairline)] bg-[var(--theme-surface-alt)] p-5 md:min-h-0 lg:col-span-5">
              <p className="shrink-0 text-xs font-medium text-[var(--theme-ink-muted)]">
                Live preview on photo strip
              </p>
              <div className="flex min-h-0 w-full flex-1 items-center justify-center overflow-hidden">
                <PhotoStripPreview
                  layoutId={draft.enabledLayouts[0] || 'strip-4'}
                  borderColorId={activeTheme.defaultBorderColor}
                  images={[
                    SAMPLE_PREVIEW_IMAGE,
                    SAMPLE_PREVIEW_IMAGE,
                    SAMPLE_PREVIEW_IMAGE,
                    SAMPLE_PREVIEW_IMAGE,
                    SAMPLE_PREVIEW_IMAGE,
                    SAMPLE_PREVIEW_IMAGE,
                  ]}
                  eventTitle={draft.eventTitle}
                  footerText={draft.layoutFooterText}
                />
              </div>
              <div className="shrink-0 text-center">
                <span className="inline-flex rounded-lg bg-[var(--theme-accent)] px-5 py-2 text-xs font-semibold text-[var(--theme-accent-text)]">
                  Sample START Button
                </span>
              </div>
            </aside>
          </div>
        )}

        {/* TAB 2: EVENT & TITLE */}
        {activeTab === 'event' && draft && (
          <div className="grid flex-1 gap-6 md:min-h-0 lg:grid-cols-12">
            <section className="flex flex-col justify-between gap-4 rounded-xl border border-[var(--theme-hairline)] bg-[var(--theme-surface)] p-6 lg:col-span-7">
              <div className="space-y-3.5">
                <h1 className="font-display text-2xl font-semibold text-[var(--theme-ink)]">
                  Booth Name &amp; Event Title
                </h1>
                <div>
                  <label
                    htmlFor="brand-name-input"
                    className="block text-sm font-medium text-[var(--theme-ink)]"
                  >
                    Booth name (top corner across all pages)
                  </label>
                  <input
                    id="brand-name-input"
                    type="text"
                    maxLength={48}
                    value={draft.brandName}
                    onChange={(e) => {
                      setDraft({...draft, brandName: e.target.value});
                      setSaveMessage('');
                    }}
                    placeholder="Sammy's"
                    className="mt-1 w-full rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-canvas)] px-4 py-2 text-sm text-[var(--theme-ink)] focus:border-[var(--theme-ink)] focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="event-title-input"
                    className="block text-sm font-medium text-[var(--theme-ink)]"
                  >
                    Event title (welcome page &amp; final strip)
                  </label>
                  <input
                    id="event-title-input"
                    type="text"
                    maxLength={80}
                    value={draft.eventTitle}
                    onChange={(e) => {
                      setDraft({...draft, eventTitle: e.target.value});
                      setSaveMessage('');
                    }}
                    className="mt-1 w-full rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-canvas)] px-4 py-2 text-sm text-[var(--theme-ink)] focus:border-[var(--theme-ink)] focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="footer-text-input"
                    className="block text-sm font-medium text-[var(--theme-ink)]"
                  >
                    Footer lines below event title (press Enter for another line)
                  </label>
                  <textarea
                    id="footer-text-input"
                    rows={3}
                    maxLength={240}
                    value={draft.layoutFooterText}
                    onChange={(e) => {
                      setDraft({...draft, layoutFooterText: e.target.value});
                      setSaveMessage('');
                    }}
                    placeholder={'December 24, 2026\nMemories Made Together'}
                    className="mt-1 w-full resize-none rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-canvas)] px-4 py-2 text-sm leading-snug text-[var(--theme-ink)] focus:border-[var(--theme-ink)] focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="welcome-message-input"
                    className="block text-sm font-medium text-[var(--theme-ink)]"
                  >
                    Welcome page message
                  </label>
                  <textarea
                    id="welcome-message-input"
                    rows={2}
                    maxLength={400}
                    value={draft.welcomeMessage}
                    onChange={(e) => {
                      setDraft({...draft, welcomeMessage: e.target.value});
                      setSaveMessage('');
                    }}
                    className="mt-1 w-full rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-canvas)] px-4 py-2 text-sm text-[var(--theme-ink)] focus:border-[var(--theme-ink)] focus:outline-none"
                  />
                </div>
              </div>
              <p className="text-xs text-[var(--theme-ink-muted)]">
                Updates apply immediately to the live preview and to all future sessions once saved.
              </p>
            </section>

            <aside className="flex flex-col items-center justify-center overflow-hidden rounded-xl border border-[var(--theme-hairline)] bg-[var(--theme-surface-alt)] p-5 md:min-h-0 lg:col-span-5">
              <p className="mb-3 shrink-0 text-xs font-medium text-[var(--theme-ink-muted)]">
                Live event title preview
              </p>
              <div className="flex min-h-0 w-full flex-1 items-center justify-center overflow-hidden">
                <PhotoStripPreview
                  layoutId={draft.enabledLayouts[0] || 'strip-4'}
                  borderColorId={activeTheme.defaultBorderColor}
                  images={[
                    SAMPLE_PREVIEW_IMAGE,
                    SAMPLE_PREVIEW_IMAGE,
                    SAMPLE_PREVIEW_IMAGE,
                    SAMPLE_PREVIEW_IMAGE,
                    SAMPLE_PREVIEW_IMAGE,
                    SAMPLE_PREVIEW_IMAGE,
                  ]}
                  eventTitle={draft.eventTitle}
                  footerText={draft.layoutFooterText}
                />
              </div>
            </aside>
          </div>
        )}

        {/* TAB 3: TIMER, LAYOUTS & BOOTH PIN */}
        {activeTab === 'controls' && draft && (
          <div className="flex flex-1 flex-col gap-5 md:min-h-0">
            <div className="grid flex-1 gap-5 md:min-h-0 lg:grid-cols-2">
              <section className="flex flex-col justify-center gap-4 rounded-xl border border-[var(--theme-hairline)] bg-[var(--theme-surface)] p-5">
                <div className="flex items-center justify-between gap-4">
                  <h1 className="font-display text-2xl font-semibold text-[var(--theme-ink)]">
                    Countdown Timer
                  </h1>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      aria-label="Decrease countdown seconds"
                      disabled={draft.countdownSeconds <= 2}
                      onClick={() => {
                        setDraft({
                          ...draft,
                          countdownSeconds: Math.max(2, draft.countdownSeconds - 1),
                        });
                        setSaveMessage('');
                      }}
                      className="flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-canvas)] text-[var(--theme-ink)] transition-colors hover:border-[var(--theme-ink)] disabled:opacity-40"
                    >
                      <Minus className="h-4 w-4" />
                    </button>
                    <span className="min-w-[3rem] text-center font-mono text-xl font-semibold text-[var(--theme-accent)] tabular-nums">
                      {draft.countdownSeconds}s
                    </span>
                    <button
                      type="button"
                      aria-label="Increase countdown seconds"
                      disabled={draft.countdownSeconds >= 15}
                      onClick={() => {
                        setDraft({
                          ...draft,
                          countdownSeconds: Math.min(15, draft.countdownSeconds + 1),
                        });
                        setSaveMessage('');
                      }}
                      className="flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-canvas)] text-[var(--theme-ink)] transition-colors hover:border-[var(--theme-ink)] disabled:opacity-40"
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                  </div>
                </div>
                <p className="text-sm text-[var(--theme-ink-muted)]">
                  Duration before each of the 9 pictures is captured (2–15 seconds). Default is 5 seconds.
                </p>
                <div className="flex flex-wrap gap-2 pt-1">
                  {[3, 4, 5, 7, 10].map((sec) => {
                    const active = draft.countdownSeconds === sec;
                    return (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => {
                          setDraft({...draft, countdownSeconds: sec});
                          setSaveMessage('');
                        }}
                        className={`min-h-[42px] rounded-lg px-5 py-2 font-mono text-sm font-semibold tabular-nums transition-colors ${
                          active
                            ? 'bg-[var(--theme-accent)] text-[var(--theme-accent-text)]'
                            : 'border border-[var(--theme-hairline)] bg-[var(--theme-canvas)] text-[var(--theme-ink)] hover:border-[var(--theme-ink)]'
                        }`}
                      >
                        {sec}s
                      </button>
                    );
                  })}
                </div>
                <div className="flex items-center gap-3 pt-1">
                  <span className="font-mono text-xs text-[var(--theme-ink-muted)] tabular-nums">2s</span>
                  <input
                    type="range"
                    min={2}
                    max={15}
                    step={1}
                    aria-label="Countdown duration in seconds"
                    value={draft.countdownSeconds}
                    onChange={(e) => {
                      const nextVal = Math.min(15, Math.max(2, Number(e.target.value) || 5));
                      setDraft({...draft, countdownSeconds: nextVal});
                      setSaveMessage('');
                    }}
                    className="h-2 flex-1 cursor-pointer accent-[var(--theme-accent)]"
                  />
                  <span className="font-mono text-xs text-[var(--theme-ink-muted)] tabular-nums">15s</span>
                </div>
              </section>

              <section className="flex flex-col justify-center gap-4 rounded-xl border border-[var(--theme-hairline)] bg-[var(--theme-surface)] p-5">
                <div>
                  <h2 className="font-display text-2xl font-semibold text-[var(--theme-ink)]">
                    Available Photo Layouts
                  </h2>
                  <p className="mt-1 text-sm text-[var(--theme-ink-muted)]">
                    Enable or disable layouts guests can pick. At least one layout stays active.
                  </p>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  {LAYOUTS.map((layout) => {
                    const enabled = draft.enabledLayouts.includes(layout.id);
                    const locked = enabled && draft.enabledLayouts.length === 1;
                    return (
                      <button
                        key={layout.id}
                        type="button"
                        onClick={() => toggleLayout(layout.id)}
                        disabled={locked}
                        aria-pressed={enabled}
                        className={`flex items-center justify-between gap-3 rounded-lg border px-4 py-3 text-left transition-colors ${
                          enabled
                            ? 'border-[var(--theme-ink)] bg-[var(--theme-canvas)]'
                            : 'border-[var(--theme-hairline)] bg-[var(--theme-surface)] opacity-60 hover:opacity-100'
                        } disabled:cursor-not-allowed`}
                      >
                        <div>
                          <p className="text-sm font-semibold text-[var(--theme-ink)]">
                            {layout.name}
                          </p>
                          <p className="text-xs text-[var(--theme-ink-muted)]">
                            {layout.description}
                          </p>
                        </div>
                        <span
                          className={`flex h-6 w-6 shrink-0 items-center justify-center rounded border ${
                            enabled
                              ? 'border-[var(--theme-accent)] bg-[var(--theme-accent)] text-[var(--theme-accent-text)]'
                              : 'border-[var(--theme-hairline)] bg-[var(--theme-surface)] text-transparent'
                          }`}
                        >
                          <Check className="h-3.5 w-3.5" />
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>
            </div>

            {/* Compact Booth Access PIN control */}
            <section className="flex shrink-0 flex-col gap-3 rounded-xl border border-[var(--theme-hairline)] bg-[var(--theme-surface)] p-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[var(--theme-accent)]/12 text-[var(--theme-accent)]">
                  <Lock className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="font-display text-lg font-semibold leading-tight text-[var(--theme-ink)]">
                    Main Page PIN Lock
                  </h2>
                  <p className="mt-0.5 text-xs text-[var(--theme-ink-muted)]">
                    Keep the photo booth private behind a 4–8 digit PIN. QR download links stay open for guests.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  role="switch"
                  aria-checked={draft.boothPinEnabled !== false}
                  onClick={() => {
                    setDraft({
                      ...draft,
                      boothPinEnabled: draft.boothPinEnabled === false,
                      boothPin: draft.boothPin || '1234',
                    });
                    setSaveMessage('');
                  }}
                  className={`inline-flex min-h-[40px] items-center gap-2 rounded-lg border px-3.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                    draft.boothPinEnabled !== false
                      ? 'border-[var(--theme-accent)] bg-[var(--theme-accent)] text-[var(--theme-accent-text)]'
                      : 'border-[var(--theme-hairline)] bg-[var(--theme-canvas)] text-[var(--theme-ink-muted)]'
                  }`}
                >
                  <span>{draft.boothPinEnabled !== false ? 'PIN Required' : 'Unlocked'}</span>
                </button>

                <div className="relative flex items-center">
                  <input
                    id="booth-pin-input"
                    type={showPin ? 'text' : 'password'}
                    inputMode="numeric"
                    maxLength={8}
                    disabled={draft.boothPinEnabled === false}
                    aria-label="Main page PIN code"
                    placeholder="1234"
                    value={draft.boothPin ?? '1234'}
                    onChange={(e) => {
                      const digits = e.target.value.replace(/\D/g, '').slice(0, 8);
                      setDraft({...draft, boothPin: digits});
                      setSaveMessage('');
                    }}
                    className="min-h-[40px] w-36 rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-canvas)] pl-3 pr-9 font-mono text-sm font-semibold tracking-widest text-[var(--theme-ink)] focus:border-[var(--theme-ink)] focus:outline-none disabled:opacity-45"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPin((v) => !v)}
                    aria-label={showPin ? 'Hide PIN' : 'Show PIN'}
                    className="absolute right-2.5 text-[var(--theme-ink-muted)] hover:text-[var(--theme-ink)]"
                  >
                    {showPin ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
            </section>
          </div>
        )}

        {/* TAB 4: WELCOME INSTRUCTIONS */}
        {activeTab === 'instructions' && draft && (
          <section className="flex flex-1 flex-col justify-between gap-3 rounded-xl border border-[var(--theme-hairline)] bg-[var(--theme-surface)] p-5 md:min-h-0">
            <div className="shrink-0">
              <h1 className="font-display text-2xl font-semibold text-[var(--theme-ink)]">
                Welcome Page Instructions
              </h1>
              <p className="text-xs text-[var(--theme-ink-muted)]">
                Customize all 5 steps shown on the photo booth start screen.
              </p>
            </div>
            <div className="grid flex-1 gap-3 md:min-h-0 md:grid-rows-5">
              {draft.instructions.map((step, idx) => (
                <div
                  key={step.number}
                  className="grid items-center gap-3 rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-canvas)] px-4 py-2 sm:grid-cols-12"
                >
                  <span className="font-mono text-xs font-semibold text-[var(--theme-accent)] tabular-nums sm:col-span-1">
                    0{step.number}
                  </span>
                  <input
                    type="text"
                    value={step.title}
                    aria-label={`Step ${step.number} title`}
                    onChange={(e) => updateInstruction(idx, 'title', e.target.value)}
                    className="rounded border border-[var(--theme-hairline)] bg-[var(--theme-surface)] px-3 py-1.5 text-sm font-semibold text-[var(--theme-ink)] focus:border-[var(--theme-ink)] focus:outline-none sm:col-span-4"
                  />
                  <input
                    type="text"
                    value={step.description}
                    aria-label={`Step ${step.number} description`}
                    onChange={(e) => updateInstruction(idx, 'description', e.target.value)}
                    className="rounded border border-[var(--theme-hairline)] bg-[var(--theme-surface)] px-3 py-1.5 text-sm text-[var(--theme-ink-muted)] focus:border-[var(--theme-ink)] focus:outline-none sm:col-span-7"
                  />
                </div>
              ))}
            </div>
          </section>
        )}

        {/* TAB 5: SESSIONS */}
        {activeTab === 'sessions' && (
          <section className="flex flex-1 flex-col gap-4 overflow-y-auto md:min-h-0">
            <div className="shrink-0">
              <h1 className="font-display text-2xl font-semibold text-[var(--theme-ink)]">
                Captured Sessions
              </h1>
              <p className="text-sm text-[var(--theme-ink-muted)]">
                Recent guest sessions synced to Firebase with photos, final strips, and countdown video clips.
              </p>
            </div>

            {loadingSessions ? (
              <div className="flex justify-center py-12">
                <Loader2 className="h-6 w-6 animate-spin text-[var(--theme-accent)]" />
              </div>
            ) : sessions.length === 0 ? (
              <div className="rounded-xl border border-[var(--theme-hairline)] bg-[var(--theme-surface)] p-10 text-center">
                <p className="text-sm text-[var(--theme-ink-muted)]">
                  No photo booth sessions have been captured yet.
                </p>
              </div>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {sessions.map((s) => (
                  <div
                    key={s.id}
                    className="flex flex-col overflow-hidden rounded-xl border border-[var(--theme-hairline)] bg-[var(--theme-surface)]"
                  >
                    <div className="flex h-36 items-center justify-center bg-[var(--theme-surface-alt)] p-3">
                      {s.finalPhoto?.url ? (
                        <img
                          src={s.finalPhoto.url}
                          alt={`Session ${s.id}`}
                          className="max-h-full w-auto rounded shadow"
                        />
                      ) : s.photos[0]?.url ? (
                        <img
                          src={s.photos[0].url}
                          alt={`Session ${s.id}`}
                          className="max-h-full w-auto rounded"
                        />
                      ) : (
                        <span className="text-xs text-[var(--theme-ink-muted)]">No preview</span>
                      )}
                    </div>
                    <div className="flex flex-1 flex-col justify-between gap-2 p-3.5">
                      <div>
                        <p className="font-mono text-[11px] font-medium text-[var(--theme-ink-muted)]">
                          {s.id}
                        </p>
                        <p className="truncate text-sm font-semibold text-[var(--theme-ink)]">
                          {s.eventTitle}
                        </p>
                        <p className="text-xs text-[var(--theme-ink-muted)] tabular-nums">
                          {s.photos.length} photos · {s.videos.length} clips
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--theme-hairline)] pt-2">
                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => onOpenSession(s.id)}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--theme-ink)] hover:text-[var(--theme-accent)]"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                            <span>Open</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleOpenSessionQr(s)}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--theme-accent)] hover:opacity-80"
                          >
                            <QrCode className="h-3.5 w-3.5" />
                            <span>QR Code</span>
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleDeleteSession(s.id)}
                          aria-label={`Delete session ${s.id}`}
                          className="inline-flex items-center gap-1 text-xs font-medium text-red-700 hover:underline"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Delete</span>
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </main>

      {/* Docked Save / Reset action bar */}
      {activeTab !== 'sessions' && draft && (
        <footer className="shrink-0 border-t border-[var(--theme-hairline)] bg-[var(--theme-surface)] px-6 py-3 md:px-10">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4">
            {!confirmReset ? (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                disabled={saving || generatingTheme}
                className="inline-flex min-h-[40px] items-center gap-2 text-xs font-semibold text-[var(--theme-ink-muted)] transition-colors hover:text-[var(--theme-ink)]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Reset All to Defaults</span>
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-red-700">
                  Restore defaults?
                </span>
                <button
                  type="button"
                  onClick={() => void handleResetAll()}
                  disabled={saving}
                  className="rounded-lg bg-[var(--theme-ink)] px-3 py-1.5 text-xs font-semibold text-[var(--theme-surface)]"
                >
                  Confirm Reset
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="rounded-lg border border-[var(--theme-hairline)] px-3 py-1.5 text-xs font-medium text-[var(--theme-ink-muted)]"
                >
                  Cancel
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={saving || generatingTheme}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[var(--theme-accent)] px-7 py-2.5 text-sm font-semibold text-[var(--theme-accent-text)] transition-colors hover:bg-[var(--theme-accent-hover)] disabled:opacity-65 whitespace-nowrap"
            >
              {saving ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              <span>Save Changes</span>
            </button>
          </div>
        </footer>
      )}

      {/* Session QR Modal */}
      {qrModalSession && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          onClick={() => setQrModalSession(null)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-[var(--theme-hairline)] bg-[var(--theme-surface)] p-6 text-center shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="text-left">
                <h2 className="font-display text-xl font-semibold text-[var(--theme-ink)]">
                  {qrModalSession.eventTitle}
                </h2>
                <p className="font-mono text-[11px] text-[var(--theme-ink-muted)]">
                  {qrModalSession.id}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setQrModalSession(null)}
                aria-label="Close QR code modal"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--theme-ink-muted)] hover:bg-[var(--theme-surface-alt)] hover:text-[var(--theme-ink)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 flex justify-center rounded-xl border border-[var(--theme-hairline)] bg-white p-4">
              {qrModalDataUrl ? (
                <img
                  src={qrModalDataUrl}
                  alt={`QR code for session ${qrModalSession.id}`}
                  className="h-60 w-60 object-contain"
                />
              ) : (
                <div className="flex h-60 w-60 items-center justify-center">
                  <Loader2 className="h-7 w-7 animate-spin text-[var(--theme-ink-muted)]" />
                </div>
              )}
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2.5">
              {qrModalDataUrl && (
                <a
                  href={qrModalDataUrl}
                  download={`qr-${qrModalSession.id}.png`}
                  className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg bg-[var(--theme-ink)] px-3 py-2 text-xs font-semibold text-[var(--theme-surface)] hover:opacity-90"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Download QR</span>
                </a>
              )}
              <button
                type="button"
                onClick={() => void handleCopyQrLink()}
                className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-canvas)] px-3 py-2 text-xs font-semibold text-[var(--theme-ink)] hover:border-[var(--theme-ink)]"
              >
                {qrCopied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>Copy Link</span>
                  </>
                )}
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                const sid = qrModalSession.id;
                setQrModalSession(null);
                onOpenSession(sid);
              }}
              className="mt-2.5 inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-lg bg-[var(--theme-accent)] px-4 py-2 text-xs font-semibold text-[var(--theme-accent-text)] hover:bg-[var(--theme-accent-hover)]"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>Open Download Page</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
