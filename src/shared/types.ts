export type LayoutId = 'strip-3' | 'strip-4' | 'grid-4' | 'grid-6';

export type FilterId =
  | 'original'
  | 'vibrant'
  | 'bw'
  | 'noir'
  | 'sepia'
  | 'vintage'
  | 'warm'
  | 'cool'
  | 'pastel';

export type BorderColorId =
  | 'black'
  | 'white'
  | 'pink'
  | 'red'
  | 'blue'
  | 'purple'
  | 'yellow'
  | 'green'
  | 'brown'
  | 'gray';

export type FaceFilterId =
  | 'none'
  | 'smooth'
  | 'blemish'
  | 'contour'
  | 'glow'
  | 'rosy';

export type FontSizeScale = 'sm' | 'md' | 'lg' | 'xl';

export const FONT_SIZE_OPTIONS: Array<{id: FontSizeScale; label: string; multiplier: number}> = [
  {id: 'sm', label: 'Small', multiplier: 0.85},
  {id: 'md', label: 'Medium', multiplier: 1.0},
  {id: 'lg', label: 'Large', multiplier: 1.15},
  {id: 'xl', label: 'XL', multiplier: 1.32},
];

export function getFontSizeMultiplier(scale?: FontSizeScale): number {
  return FONT_SIZE_OPTIONS.find((opt) => opt.id === scale)?.multiplier ?? 1.0;
}

export const ADMIN_EMAIL = 'ashatmnaenliocalegre@gmail.com';
export const GUEST_RETENTION_DAYS = 7;

export type ThemeFontDisplay =
  | 'Archivo Black'
  | 'Pacifico'
  | 'Great Vibes'
  | 'Playfair Display'
  | 'Fredoka'
  | 'Silkscreen'
  | 'Space Mono'
  | 'Bebas Neue'
  // Legacy fonts kept for backwards compatibility with previously saved themes/sessions
  | 'Fraunces'
  | 'Cormorant Garamond'
  | 'Outfit'
  | 'Bricolage Grotesque'
  | 'DM Sans';

export const ALLOWED_DISPLAY_FONTS: ThemeFontDisplay[] = [
  'Playfair Display',
  'Archivo Black',
  'Pacifico',
  'Great Vibes',
  'Fredoka',
  'Bebas Neue',
  'Space Mono',
  'Silkscreen',
];

export function getFontStack(font?: ThemeFontDisplay | string): string {
  switch (font) {
    case 'Archivo Black':
      return '"Archivo Black", Impact, sans-serif';
    case 'Pacifico':
      return '"Pacifico", cursive';
    case 'Great Vibes':
      return '"Great Vibes", cursive';
    case 'Playfair Display':
      return '"Playfair Display", Georgia, serif';
    case 'Fredoka':
      return '"Fredoka", system-ui, sans-serif';
    case 'Silkscreen':
      return '"Silkscreen", ui-monospace, monospace';
    case 'Space Mono':
      return '"Space Mono", ui-monospace, monospace';
    case 'Bebas Neue':
      return '"Bebas Neue", Impact, sans-serif';
    // Legacy aliases mapped to the closest crisp loaded font
    case 'Fraunces':
    case 'Cormorant Garamond':
      return '"Playfair Display", Georgia, serif';
    case 'Bricolage Grotesque':
      return '"Archivo Black", Impact, sans-serif';
    case 'Outfit':
    case 'DM Sans':
      return '"Fredoka", system-ui, sans-serif';
    default:
      return '"Playfair Display", Georgia, serif';
  }
}

export type ThemeStyleId =
  | 'editorial'
  | 'christmas'
  | 'pixel'
  | 'cutesy'
  | 'gala'
  | 'botanical'
  | 'neon'
  | 'coastal'
  | 'autumn'
  | 'monochrome'
  | 'spooky'
  | 'royal'
  | 'sunshine'
  | 'matcha'
  | 'sakura'
  | 'coral'
  | 'winter';

export const ALLOWED_THEME_STYLES: ThemeStyleId[] = [
  'editorial',
  'christmas',
  'pixel',
  'cutesy',
  'gala',
  'botanical',
  'neon',
  'coastal',
  'autumn',
  'monochrome',
  'spooky',
  'royal',
  'sunshine',
  'matcha',
  'sakura',
  'coral',
  'winter',
];

export interface BoothTheme {
  id: string;
  name: string;
  prompt: string;
  description: string;
  style?: ThemeStyleId;
  canvas: string;
  surface: string;
  surfaceAlt: string;
  ink: string;
  inkMuted: string;
  hairline: string;
  accent: string;
  accentHover: string;
  accentText: string;
  darkroomBg: string;
  fontDisplay: ThemeFontDisplay;
  defaultBorderColor: BorderColorId;
}

export function resolveThemeStyle(theme?: Partial<BoothTheme> | null): ThemeStyleId {
  if (theme?.style && ALLOWED_THEME_STYLES.includes(theme.style)) {
    return theme.style;
  }
  const haystack = `${theme?.id || ''} ${theme?.name || ''} ${theme?.prompt || ''}`.toLowerCase();
  if (/christmas|xmas|holiday|santa|holly/.test(haystack)) return 'christmas';
  if (/pixel|8-bit|8bit|gameboy|sprite/.test(haystack)) return 'pixel';
  if (/cutesy|kawaii|cute|pastel|blush|strawberry/.test(haystack)) return 'cutesy';
  if (/midnight|gold|gala|new year|nye|champagne/.test(haystack)) return 'gala';
  if (/spooky|halloween|ghost|pumpkin/.test(haystack)) return 'spooky';
  if (/neon|arcade|cyber|80s|synth|disco/.test(haystack)) return 'neon';
  if (/sakura|cherry blossom/.test(haystack)) return 'sakura';
  if (/autumn|fall|harvest|thanksgiving/.test(haystack)) return 'autumn';
  if (/winter|frost|snow|ice/.test(haystack)) return 'winter';
  if (/coastal|ocean|beach|summer|sea/.test(haystack)) return 'coastal';
  if (/coral|tropical|sunset/.test(haystack)) return 'coral';
  if (/lavender|purple|royal|prom|violet/.test(haystack)) return 'royal';
  if (/sunshine|yellow|honey|daisy/.test(haystack)) return 'sunshine';
  if (/matcha|cafe|latte/.test(haystack)) return 'matcha';
  if (/sage|wedding|emerald|forest|botanical/.test(haystack)) return 'botanical';
  if (/monochrome|black and white|minimal|runway/.test(haystack)) return 'monochrome';
  return 'editorial';
}

export const DEFAULT_THEME: BoothTheme = {
  id: 'default-editorial',
  name: 'Editorial Studio',
  prompt: 'Warm archival paper with crisp charcoal ink and classic cinnabar red',
  description: 'Warm off-white studio canvas paired with stark ink and shutter red accents.',
  canvas: '#F7F6F2',
  surface: '#FFFFFF',
  surfaceAlt: '#EFEDE6',
  ink: '#111110',
  inkMuted: '#5C5A52',
  hairline: '#E2DFD7',
  accent: '#D92D45',
  accentHover: '#B82035',
  accentText: '#FFFFFF',
  darkroomBg: '#0B0B0C',
  fontDisplay: 'Playfair Display',
  defaultBorderColor: 'white',
};

export interface LayoutDefinition {
  id: LayoutId;
  name: string;
  description: string;
  photoCount: number;
  cols: number;
  rows: number;
  canvasWidth: number;
  canvasHeight: number;
}

export interface FilterDefinition {
  id: FilterId;
  name: string;
  cssFilter: string;
  description: string;
}

export interface BorderColorDefinition {
  id: BorderColorId;
  name: string;
  hex: string;
  textColor: string;
  subTextColor: string;
  swatchBorder: string;
}

export interface InstructionStep {
  number: number;
  title: string;
  description: string;
}

export interface BoothSettings {
  brandName: string;
  eventTitle: string;
  welcomeMessage: string;
  layoutFooterText: string;
  countdownSeconds: number;
  enabledLayouts: LayoutId[];
  instructions: InstructionStep[];
  theme: BoothTheme;
  boothPin?: string;
  boothPinEnabled?: boolean;
  updatedAt: string;
}

export interface SessionMediaFile {
  index: number;
  filename: string;
  mimeType: string;
  size: number;
  durationMs?: number;
  url?: string;
  downloadUrl?: string;
  chunkCount?: number;
}

export interface BoothSession {
  id: string;
  deviceId?: string;
  ownerUid?: string;
  ownerEmail?: string;
  isGuest?: boolean;
  expiresAt?: string | null;
  deletedAt?: string | null;
  createdAt: string;
  layoutId: LayoutId;
  filterId: FilterId;
  faceFilterId?: FaceFilterId;
  borderColorId: BorderColorId;
  selectedIndices: number[];
  eventTitle: string;
  layoutFooterText: string;
  stripFont?: ThemeFontDisplay;
  stripFontSize?: FontSizeScale;
  stripBold?: boolean;
  stripItalic?: boolean;
  stripUnderline?: boolean;
  finalPhoto: {
    filename: string;
    mimeType: string;
    size: number;
    url?: string;
    downloadUrl?: string;
  } | null;
  finalVideo?: {
    filename: string;
    mimeType: string;
    size: number;
    durationMs?: number;
    url?: string;
    downloadUrl?: string;
    chunkCount?: number;
  } | null;
  photos: SessionMediaFile[];
  videos: SessionMediaFile[];
  shareUrl?: string;
  qrDataUrl?: string;
}

export const LAYOUTS: LayoutDefinition[] = [
  {
    id: 'strip-3',
    name: '3-Layer Layout',
    description: '3 vertically arranged photos',
    photoCount: 3,
    cols: 1,
    rows: 3,
    canvasWidth: 900,
    canvasHeight: 2350,
  },
  {
    id: 'strip-4',
    name: '4-Layer Layout',
    description: '4 vertically arranged photos',
    photoCount: 4,
    cols: 1,
    rows: 4,
    canvasWidth: 900,
    canvasHeight: 2890,
  },
  {
    id: 'grid-4',
    name: '4-Photo Grid',
    description: '4 photos in a 2×2 grid (4:5)',
    photoCount: 4,
    cols: 2,
    rows: 2,
    canvasWidth: 1460,
    canvasHeight: 2070,
  },
  {
    id: 'grid-6',
    name: '6-Layer Layout',
    description: '6 photos in a 2×3 grid (4:5)',
    photoCount: 6,
    cols: 2,
    rows: 3,
    canvasWidth: 1460,
    canvasHeight: 2940,
  },
];

export interface StripMetrics {
  padX: number;
  padTop: number;
  gap: number;
  footerHeight: number;
  cornerRadius: number;
  dividerOffsetY: number;
  titleOffsetY: number;
  subtitleGapY: number;
  titleFontSize: number;
  subtitleFontSize: number;
}

export function getStripMetrics(layoutId: LayoutId): StripMetrics {
  switch (layoutId) {
    case 'grid-4':
      return {
        padX: 70,
        padTop: 70,
        gap: 40,
        footerHeight: 360,
        cornerRadius: 12,
        dividerOffsetY: 72,
        titleOffsetY: 170,
        subtitleGapY: 74,
        titleFontSize: 70,
        subtitleFontSize: 30,
      };
    case 'grid-6':
      return {
        padX: 70,
        padTop: 70,
        gap: 40,
        footerHeight: 390,
        cornerRadius: 12,
        dividerOffsetY: 78,
        titleOffsetY: 184,
        subtitleGapY: 78,
        titleFontSize: 72,
        subtitleFontSize: 31,
      };
    case 'strip-3':
      return {
        padX: 64,
        padTop: 64,
        gap: 34,
        footerHeight: 360,
        cornerRadius: 10,
        dividerOffsetY: 72,
        titleOffsetY: 170,
        subtitleGapY: 68,
        titleFontSize: 60,
        subtitleFontSize: 27,
      };
    case 'strip-4':
    default:
      return {
        padX: 64,
        padTop: 64,
        gap: 34,
        footerHeight: 360,
        cornerRadius: 10,
        dividerOffsetY: 72,
        titleOffsetY: 170,
        subtitleGapY: 68,
        titleFontSize: 60,
        subtitleFontSize: 27,
      };
  }
}

export function splitFooterLines(footerText: string): string[] {
  if (!footerText) return [];
  return footerText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .slice(0, 4);
}

export const FILTERS: FilterDefinition[] = [
  {
    id: 'original',
    name: 'Original',
    cssFilter: 'none',
    description: 'Natural, untouched capture',
  },
  {
    id: 'vibrant',
    name: 'Colored',
    cssFilter: 'saturate(2.05) contrast(1.18) brightness(1.06)',
    description: 'Punchy, vivid color boost',
  },
  {
    id: 'bw',
    name: 'Black & White',
    cssFilter: 'grayscale(100%) contrast(1.15) brightness(1.03)',
    description: 'Crisp classic monochrome',
  },
  {
    id: 'noir',
    name: 'Noir Film',
    cssFilter: 'grayscale(100%) contrast(1.58) brightness(0.9)',
    description: 'Dramatic high-contrast darkroom',
  },
  {
    id: 'sepia',
    name: 'Sepia',
    cssFilter: 'sepia(92%) contrast(1.08) brightness(0.97)',
    description: 'Warm archival bronze tone',
  },
  {
    id: 'vintage',
    name: 'Vintage',
    cssFilter: 'sepia(42%) contrast(0.88) brightness(1.08) saturate(0.76)',
    description: 'Soft faded film print',
  },
  {
    id: 'warm',
    name: 'Warm Gold',
    cssFilter: 'sepia(28%) saturate(1.38) brightness(1.06) hue-rotate(-10deg)',
    description: 'Golden sunset studio glow',
  },
  {
    id: 'cool',
    name: 'Cool Arctic',
    cssFilter: 'contrast(1.1) saturate(1.12) brightness(1.04) hue-rotate(18deg)',
    description: 'Crisp daylight blue shift',
  },
  {
    id: 'pastel',
    name: 'Dreamy Pastel',
    cssFilter: 'brightness(1.14) contrast(0.86) saturate(1.28) hue-rotate(-8deg)',
    description: 'Airy soft pastel haze',
  },
];

export const BORDER_COLORS: BorderColorDefinition[] = [
  {
    id: 'black',
    name: 'Black',
    hex: '#141413',
    textColor: '#F7F6F2',
    subTextColor: '#A8A69E',
    swatchBorder: '#141413',
  },
  {
    id: 'white',
    name: 'White',
    hex: '#FFFFFF',
    textColor: '#141413',
    subTextColor: '#6B6961',
    swatchBorder: '#D4D1C7',
  },
  {
    id: 'pink',
    name: 'Pink',
    hex: '#F6C2D2',
    textColor: '#3B1222',
    subTextColor: '#6E354A',
    swatchBorder: '#E5A3B7',
  },
  {
    id: 'red',
    name: 'Red',
    hex: '#B82035',
    textColor: '#FFF7F8',
    subTextColor: '#F2C7CE',
    swatchBorder: '#9A172A',
  },
  {
    id: 'blue',
    name: 'Blue',
    hex: '#1E4378',
    textColor: '#F5F8FD',
    subTextColor: '#BFD0EB',
    swatchBorder: '#16335D',
  },
  {
    id: 'purple',
    name: 'Purple',
    hex: '#4F2D75',
    textColor: '#FAF7FD',
    subTextColor: '#D6C5EB',
    swatchBorder: '#3C205C',
  },
  {
    id: 'yellow',
    name: 'Yellow',
    hex: '#F3C94B',
    textColor: '#2B2106',
    subTextColor: '#5C4810',
    swatchBorder: '#D9AE2E',
  },
  {
    id: 'green',
    name: 'Green',
    hex: '#1F5B42',
    textColor: '#F4FBF7',
    subTextColor: '#BEDCC9',
    swatchBorder: '#174532',
  },
  {
    id: 'brown',
    name: 'Brown',
    hex: '#5D3D2B',
    textColor: '#FAF5F1',
    subTextColor: '#DEC8B9',
    swatchBorder: '#462C1E',
  },
  {
    id: 'gray',
    name: 'Gray',
    hex: '#7A7D82',
    textColor: '#FFFFFF',
    subTextColor: '#E1E3E6',
    swatchBorder: '#616469',
  },
];

export const TOTAL_CAPTURE_SHOTS = 9;

export const DEFAULT_SETTINGS: BoothSettings = {
  brandName: "Sammy's",
  eventTitle: 'The Winter Gala 2026',
  welcomeMessage:
    'Step into the frame, strike your best poses, and take home printed keepsakes along with behind-the-scenes clips from every countdown.',
  layoutFooterText: 'December 24, 2026 · Memories Made Together',
  countdownSeconds: 5,
  enabledLayouts: ['strip-3', 'strip-4', 'grid-4', 'grid-6'],
  instructions: [
    {
      number: 1,
      title: 'Choose Layout',
      description: 'Select your preferred photo strip layout.',
    },
    {
      number: 2,
      title: 'Take Pictures',
      description: 'Get ready! You will have 5 seconds before each picture is taken.',
    },
    {
      number: 3,
      title: 'Choose Pictures',
      description: 'Select your favorite shots from the 9 pictures captured.',
    },
    {
      number: 4,
      title: 'Edit Your Photos',
      description: 'Customize your pictures using filters and border colors.',
    },
    {
      number: 5,
      title: 'Print & Save',
      description: 'Scan the QR code to download your finished photo and video.',
    },
  ],
  theme: DEFAULT_THEME,
  boothPin: '1234',
  boothPinEnabled: true,
  updatedAt: new Date(0).toISOString(),
};

export function isBoothPinActive(settings?: Partial<BoothSettings> | null): boolean {
  if (!settings) return false;
  if (settings.boothPinEnabled === false) return false;
  const pin = (settings.boothPin ?? '1234').trim();
  return /^\d{4,8}$/.test(pin);
}

export function getLayoutById(id: LayoutId): LayoutDefinition {
  return LAYOUTS.find((l) => l.id === id) ?? LAYOUTS[1];
}

/**
 * Layouts with 3 or 4 photos capture 6 shots; the 6-photo layout captures 9 shots.
 */
export function getCaptureShotCount(layoutId: LayoutId): number {
  const layout = getLayoutById(layoutId);
  return layout.photoCount <= 4 ? 6 : 9;
}

/**
 * Exact width / height ratio of a single photo slot in the given layout
 * so the camera captures exactly what appears in the final strip with zero surprise cropping.
 */
export function getSlotAspectRatio(layoutId: LayoutId): number {
  const layout = getLayoutById(layoutId);
  const metrics = getStripMetrics(layout.id);
  const gridWidth = layout.canvasWidth - metrics.padX * 2;
  const gridHeight = layout.canvasHeight - metrics.padTop - metrics.footerHeight;
  const cellW = (gridWidth - metrics.gap * (layout.cols - 1)) / layout.cols;
  const cellH = (gridHeight - metrics.gap * (layout.rows - 1)) / layout.rows;
  return cellW / cellH;
}

export function getFilterById(id: FilterId): FilterDefinition {
  return FILTERS.find((f) => f.id === id) ?? FILTERS[0];
}

export function getBorderColorById(id: BorderColorId): BorderColorDefinition {
  return BORDER_COLORS.find((c) => c.id === id) ?? BORDER_COLORS[1];
}
