import {GoogleGenAI} from '@google/genai';
import crypto from 'crypto';
import dotenv from 'dotenv';
import express, {type NextFunction, type Request, type Response} from 'express';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import QRCode from 'qrcode';
import {
  ALLOWED_DISPLAY_FONTS,
  ALLOWED_THEME_STYLES,
  BORDER_COLORS,
  DEFAULT_SETTINGS,
  DEFAULT_THEME,
  FILTERS,
  LAYOUTS,
  type BoothSession,
  type BoothSettings,
  type BoothTheme,
  type BorderColorId,
  type FilterId,
  type LayoutId,
  type SessionMediaFile,
  type ThemeFontDisplay,
  type ThemeStyleId,
} from './src/shared/types.ts';
import {
  createR2PresignedUpload,
  deleteR2SessionObjects,
  isR2Configured,
  listR2SessionsAndUsage,
  putR2Object,
  putR2SessionMeta,
  R2_MAX_FILE_SIZE_BYTES,
  sanitizeR2SessionMeta,
  validateR2UploadTarget,
} from './src/server/r2.ts';
import {verifyAdminAuthHeader} from './src/server/verifyAdmin.ts';

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const SESSIONS_DIR = path.resolve(DATA_DIR, 'sessions');
const SETTINGS_FILE = path.resolve(DATA_DIR, 'settings.json');
const LEGACY_ADMIN_CRED_FILE = path.resolve(DATA_DIR, 'admin.json');

fs.mkdirSync(SESSIONS_DIR, {recursive: true});

// Clean up any legacy admin credential file if present
if (fs.existsSync(LEGACY_ADMIN_CRED_FILE)) {
  try {
    fs.unlinkSync(LEGACY_ADMIN_CRED_FILE);
  } catch {
    // Ignore cleanup errors
  }
}

const VALID_SESSION_ID = /^[a-zA-Z0-9_-]{8,48}$/;
const VALID_FILENAME =
  /^(final\.(png|jpg|webp)|final-video\.(webm|mp4|mov)|photo-[0-8]\.(jpg|png|webp)|video-[0-8]\.(webm|mp4|mov))$/;

const ALLOWED_IMAGE_MIME: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

const ALLOWED_VIDEO_MIME: Record<string, string> = {
  'video/webm': 'webm',
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
};

const VALID_LAYOUT_IDS = new Set<LayoutId>(LAYOUTS.map((l) => l.id));
const VALID_FILTER_IDS = new Set<FilterId>(FILTERS.map((f) => f.id));
const VALID_BORDER_IDS = new Set<BorderColorId>(BORDER_COLORS.map((b) => b.id));

function isInsideDir(targetPath: string, baseDir: string): boolean {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(targetPath);
  return resolvedTarget.startsWith(resolvedBase + path.sep);
}

const VALID_HEX = /^#[0-9a-fA-F]{6}$/;
const VALID_FONT_SET = new Set<string>(ALLOWED_DISPLAY_FONTS);
const VALID_STYLE_SET = new Set<string>(ALLOWED_THEME_STYLES);

function sanitizeHex(value: unknown, fallback: string): string {
  if (typeof value === 'string' && VALID_HEX.test(value.trim())) {
    return value.trim().toUpperCase();
  }
  return fallback;
}

function sanitizeTheme(input: unknown, fallback: BoothTheme): BoothTheme {
  const obj = typeof input === 'object' && input !== null ? (input as Record<string, unknown>) : {};
  const fontDisplay =
    typeof obj.fontDisplay === 'string' && VALID_FONT_SET.has(obj.fontDisplay)
      ? (obj.fontDisplay as ThemeFontDisplay)
      : fallback.fontDisplay;
  const defaultBorderColor =
    typeof obj.defaultBorderColor === 'string' &&
    VALID_BORDER_IDS.has(obj.defaultBorderColor as BorderColorId)
      ? (obj.defaultBorderColor as BorderColorId)
      : fallback.defaultBorderColor;

  const style =
    typeof obj.style === 'string' && VALID_STYLE_SET.has(obj.style)
      ? (obj.style as ThemeStyleId)
      : undefined;

  return {
    id:
      typeof obj.id === 'string' && obj.id.trim().length > 0
        ? obj.id.trim().slice(0, 64)
        : fallback.id,
    name:
      typeof obj.name === 'string' && obj.name.trim().length > 0
        ? obj.name.trim().slice(0, 48)
        : fallback.name,
    prompt:
      typeof obj.prompt === 'string'
        ? obj.prompt.trim().slice(0, 280)
        : fallback.prompt,
    description:
      typeof obj.description === 'string' && obj.description.trim().length > 0
        ? obj.description.trim().slice(0, 180)
        : fallback.description,
    ...(style ? {style} : {}),
    canvas: sanitizeHex(obj.canvas, fallback.canvas),
    surface: sanitizeHex(obj.surface, fallback.surface),
    surfaceAlt: sanitizeHex(obj.surfaceAlt, fallback.surfaceAlt),
    ink: sanitizeHex(obj.ink, fallback.ink),
    inkMuted: sanitizeHex(obj.inkMuted, fallback.inkMuted),
    hairline: sanitizeHex(obj.hairline, fallback.hairline),
    accent: sanitizeHex(obj.accent, fallback.accent),
    accentHover: sanitizeHex(obj.accentHover, fallback.accentHover),
    accentText: sanitizeHex(obj.accentText, fallback.accentText),
    darkroomBg: sanitizeHex(obj.darkroomBg, fallback.darkroomBg),
    fontDisplay,
    defaultBorderColor,
  };
}

let geminiClient: GoogleGenAI | null = null;
function getGeminiClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  if (!geminiClient) {
    geminiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {headers: {'User-Agent': 'aistudio-build'}},
    });
  }
  return geminiClient;
}

function sanitizeSettings(input: unknown, fallback: BoothSettings): BoothSettings {
  const obj = typeof input === 'object' && input !== null ? (input as Record<string, unknown>) : {};
  const brandName =
    typeof obj.brandName === 'string' && obj.brandName.trim().length > 0
      ? obj.brandName.trim().slice(0, 48)
      : fallback.brandName;
  const eventTitle =
    typeof obj.eventTitle === 'string' && obj.eventTitle.trim().length > 0
      ? obj.eventTitle.trim().slice(0, 80)
      : fallback.eventTitle;
  const welcomeMessage =
    typeof obj.welcomeMessage === 'string' && obj.welcomeMessage.trim().length > 0
      ? obj.welcomeMessage.trim().slice(0, 400)
      : fallback.welcomeMessage;
  const layoutFooterText =
    typeof obj.layoutFooterText === 'string'
      ? obj.layoutFooterText.trim().slice(0, 240)
      : fallback.layoutFooterText;
  const rawCountdown = Number(obj.countdownSeconds);
  const countdownSeconds =
    Number.isFinite(rawCountdown) && rawCountdown >= 2 && rawCountdown <= 15
      ? Math.round(rawCountdown)
      : fallback.countdownSeconds;

  let enabledLayouts = fallback.enabledLayouts;
  if (Array.isArray(obj.enabledLayouts)) {
    const filtered = Array.from(
      new Set(
        obj.enabledLayouts.filter(
          (id): id is LayoutId => typeof id === 'string' && VALID_LAYOUT_IDS.has(id as LayoutId)
        )
      )
    );
    if (filtered.length > 0) {
      enabledLayouts = filtered;
    }
  }

  let instructions = fallback.instructions;
  if (Array.isArray(obj.instructions) && obj.instructions.length === 5) {
    instructions = obj.instructions.map((item, idx) => {
      const step = typeof item === 'object' && item !== null ? (item as Record<string, unknown>) : {};
      return {
        number: idx + 1,
        title:
          typeof step.title === 'string' && step.title.trim().length > 0
            ? step.title.trim().slice(0, 48)
            : fallback.instructions[idx].title,
        description:
          typeof step.description === 'string' && step.description.trim().length > 0
            ? step.description.trim().slice(0, 180)
            : fallback.instructions[idx].description,
      };
    });
  }

  const theme = obj.theme ? sanitizeTheme(obj.theme, fallback.theme) : fallback.theme;

  const rawPin =
    typeof obj.boothPin === 'string'
      ? obj.boothPin.replace(/\D/g, '').slice(0, 8)
      : fallback.boothPin ?? '1234';
  const boothPin = rawPin.length >= 4 || rawPin.length === 0 ? rawPin : fallback.boothPin ?? '1234';
  const boothPinEnabled =
    typeof obj.boothPinEnabled === 'boolean'
      ? obj.boothPinEnabled
      : fallback.boothPinEnabled ?? true;

  return {
    brandName,
    eventTitle,
    welcomeMessage,
    layoutFooterText,
    countdownSeconds,
    enabledLayouts,
    instructions,
    theme,
    boothPin,
    boothPinEnabled,
    updatedAt: new Date().toISOString(),
  };
}

function readSettings(): BoothSettings {
  try {
    if (!fs.existsSync(SETTINGS_FILE)) {
      return {...DEFAULT_SETTINGS, updatedAt: new Date().toISOString()};
    }
    const raw = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8'));
    return sanitizeSettings(raw, DEFAULT_SETTINGS);
  } catch {
    return {...DEFAULT_SETTINGS, updatedAt: new Date().toISOString()};
  }
}

function writeSettings(settings: BoothSettings): void {
  const tmpFile = `${SETTINGS_FILE}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(settings, null, 2), 'utf8');
  fs.renameSync(tmpFile, SETTINGS_FILE);
}

function getBaseUrl(req: Request): string {
  const envAppUrl = (process.env.APP_URL || '').trim();
  if (envAppUrl && envAppUrl !== 'MY_APP_URL') {
    try {
      const parsed = new URL(envAppUrl);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.origin;
      }
    } catch {
      // Fall back to request host
    }
  }
  const protoHeader = req.headers['x-forwarded-proto'];
  const proto =
    typeof protoHeader === 'string' ? protoHeader.split(',')[0].trim() : req.protocol || 'http';
  const hostHeader = req.headers['x-forwarded-host'];
  const host =
    typeof hostHeader === 'string'
      ? hostHeader.split(',')[0].trim()
      : req.get('host') || `localhost:${PORT}`;
  return `${proto}://${host}`;
}

function getSessionDir(sessionId: string): string | null {
  if (!VALID_SESSION_ID.test(sessionId)) {
    return null;
  }
  const dir = path.resolve(SESSIONS_DIR, sessionId);
  if (!isInsideDir(dir, SESSIONS_DIR)) {
    return null;
  }
  return dir;
}

function readSessionMeta(sessionId: string): BoothSession | null {
  const dir = getSessionDir(sessionId);
  if (!dir) {
    return null;
  }
  const metaPath = path.resolve(dir, 'meta.json');
  if (!isInsideDir(metaPath, dir) || !fs.existsSync(metaPath)) {
    return null;
  }
  try {
    return JSON.parse(fs.readFileSync(metaPath, 'utf8')) as BoothSession;
  } catch {
    return null;
  }
}

function writeSessionMeta(session: BoothSession): void {
  const dir = getSessionDir(session.id);
  if (!dir) {
    throw new Error('Invalid session directory');
  }
  fs.mkdirSync(dir, {recursive: true});
  const metaPath = path.resolve(dir, 'meta.json');
  const tmpPath = `${metaPath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(session, null, 2), 'utf8');
  fs.renameSync(tmpPath, metaPath);
}

function ensureSessionMeta(sessionId: string, fallbackLayoutId?: unknown): BoothSession | null {
  const dir = getSessionDir(sessionId);
  if (!dir) {
    return null;
  }
  const existing = readSessionMeta(sessionId);
  if (existing) {
    return existing;
  }
  const settings = readSettings();
  const layoutId: LayoutId =
    typeof fallbackLayoutId === 'string' && VALID_LAYOUT_IDS.has(fallbackLayoutId as LayoutId)
      ? (fallbackLayoutId as LayoutId)
      : settings.enabledLayouts[0] || 'strip-4';
  const recreated: BoothSession = {
    id: sessionId,
    createdAt: new Date().toISOString(),
    layoutId,
    filterId: 'original',
    borderColorId: settings.theme?.defaultBorderColor || 'white',
    selectedIndices: [],
    eventTitle: settings.eventTitle,
    layoutFooterText: settings.layoutFooterText,
    finalPhoto: null,
    photos: [],
    videos: [],
  };
  writeSessionMeta(recreated);
  return recreated;
}

async function decorateSession(req: Request, session: BoothSession): Promise<BoothSession> {
  const baseUrl = getBaseUrl(req);
  const shareUrl = `${baseUrl}/session/${encodeURIComponent(session.id)}`;
  const qrDataUrl = await QRCode.toDataURL(shareUrl, {
    width: 480,
    margin: 2,
    color: {dark: '#111110', light: '#FFFFFF'},
  });

  const fileUrl = (filename: string, download = false) =>
    `/api/sessions/${encodeURIComponent(session.id)}/files/${encodeURIComponent(filename)}${
      download ? '?download=1' : ''
    }`;

  return {
    ...session,
    shareUrl,
    qrDataUrl,
    finalPhoto: session.finalPhoto
      ? {
          ...session.finalPhoto,
          url: fileUrl(session.finalPhoto.filename),
          downloadUrl: fileUrl(session.finalPhoto.filename, true),
        }
      : null,
    finalVideo: session.finalVideo
      ? {
          ...session.finalVideo,
          url: fileUrl(session.finalVideo.filename),
          downloadUrl: fileUrl(session.finalVideo.filename, true),
        }
      : null,
    photos: [...session.photos]
      .sort((a, b) => a.index - b.index)
      .map((p) => ({
        ...p,
        url: fileUrl(p.filename),
        downloadUrl: fileUrl(p.filename, true),
      })),
    videos: [...session.videos]
      .sort((a, b) => a.index - b.index)
      .map((v) => ({
        ...v,
        url: fileUrl(v.filename),
        downloadUrl: fileUrl(v.filename, true),
      })),
  };
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: R2_MAX_FILE_SIZE_BYTES,
    files: 1,
  },
});

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({limit: '1mb'}));

  app.get('/api/health', (_req, res) => {
    res.json({ok: true});
  });

  // Cloudflare R2 configuration status (never exposes credentials or bucket details)
  app.get('/api/r2/status', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({configured: isR2Configured()});
  });

  // Upload full-quality photo or video directly to Cloudflare R2 (server-side credentials only)
  app.post('/api/r2/upload', upload.single('file'), async (req, res) => {
    if (!isR2Configured()) {
      res.status(503).json({
        ok: false,
        configured: false,
        error: 'Cloudflare R2 storage is not configured yet.',
      });
      return;
    }

    const file = req.file;
    if (!file || !file.buffer || file.buffer.length === 0) {
      res.status(400).json({error: 'No file uploaded.'});
      return;
    }

    const validated = validateR2UploadTarget({
      deviceId: req.body?.deviceId,
      sessionId: req.body?.sessionId,
      kind: req.body?.kind,
      index: req.body?.index,
      mimeType: file.mimetype,
      durationMs: req.body?.durationMs,
    });
    if (!validated.ok) {
      res.status(400).json({error: validated.error});
      return;
    }

    try {
      const saved = await putR2Object({
        target: validated.target,
        body: file.buffer,
      });
      res.json({ok: true, ...saved});
    } catch (err) {
      console.error('R2 upload error:', err);
      res.status(502).json({error: 'Could not upload media to Cloudflare R2.'});
    }
  });

  // Generate a short-lived presigned PUT URL for direct browser -> R2 upload
  app.post('/api/r2/presign', async (req, res) => {
    if (!isR2Configured()) {
      res.status(503).json({
        ok: false,
        configured: false,
        error: 'Cloudflare R2 storage is not configured yet.',
      });
      return;
    }

    const size = Number(req.body?.size);
    if (!Number.isInteger(size) || size <= 0 || size > R2_MAX_FILE_SIZE_BYTES) {
      res.status(400).json({error: 'File size must be between 1 byte and 50 MB.'});
      return;
    }

    const validated = validateR2UploadTarget({
      deviceId: req.body?.deviceId,
      sessionId: req.body?.sessionId,
      kind: req.body?.kind,
      index: req.body?.index,
      mimeType: req.body?.contentType,
      durationMs: req.body?.durationMs,
    });
    if (!validated.ok) {
      res.status(400).json({error: validated.error});
      return;
    }

    try {
      const presigned = await createR2PresignedUpload({
        target: validated.target,
        size,
      });
      res.json({ok: true, ...presigned});
    } catch (err) {
      console.error('R2 presign error:', err);
      res.status(502).json({error: 'Could not prepare upload to Cloudflare R2.'});
    }
  });

  // Save lightweight session metadata JSON directly to R2 so Admin can list sessions with 0 Firestore reads
  app.post('/api/r2/meta', async (req, res) => {
    if (!isR2Configured()) {
      res.status(503).json({
        ok: false,
        configured: false,
        error: 'Cloudflare R2 storage is not configured yet.',
      });
      return;
    }

    const sanitized = sanitizeR2SessionMeta(req.body);
    if (!sanitized.ok) {
      res.status(400).json({error: sanitized.error});
      return;
    }

    try {
      const metaUrl = await putR2SessionMeta(sanitized.meta, {partial: sanitized.partial});
      res.json({ok: true, metaUrl});
    } catch (err) {
      console.error('R2 meta save error:', err);
      res.status(502).json({error: 'Could not save session index to Cloudflare R2.'});
    }
  });

  // Admin-only: list sessions & exact storage totals directly from R2 (zero Firestore reads, zero video downloads)
  app.get('/api/r2/admin/sessions', async (req, res) => {
    const authCheck = await verifyAdminAuthHeader(req.headers.authorization);
    if (!authCheck.ok) {
      res.status(authCheck.status).json({error: authCheck.error});
      return;
    }

    if (!isR2Configured()) {
      res.status(503).json({
        ok: false,
        configured: false,
        error: 'Cloudflare R2 storage is not configured yet.',
      });
      return;
    }

    try {
      const forceRefresh = req.query.refresh === '1';
      const data = await listR2SessionsAndUsage({forceRefresh});
      res.setHeader('Cache-Control', 'no-store');
      res.json({ok: true, configured: true, ...data});
    } catch (err) {
      console.error('R2 admin list error:', err);
      res.status(502).json({error: 'Could not list sessions from Cloudflare R2.'});
    }
  });

  // Admin-only: permanently delete all files in a session folder from Cloudflare R2
  app.delete('/api/r2/admin/session', async (req, res) => {
    const authCheck = await verifyAdminAuthHeader(req.headers.authorization);
    if (!authCheck.ok) {
      res.status(authCheck.status).json({error: authCheck.error});
      return;
    }

    if (!isR2Configured()) {
      res.status(503).json({ok: false, error: 'Cloudflare R2 storage is not configured yet.'});
      return;
    }

    const deviceId = typeof req.query.deviceId === 'string' ? req.query.deviceId.trim() : '';
    const sessionId = typeof req.query.sessionId === 'string' ? req.query.sessionId.trim() : '';
    if (!deviceId || !sessionId) {
      res.status(400).json({error: 'Missing deviceId or sessionId.'});
      return;
    }

    try {
      const result = await deleteR2SessionObjects(deviceId, sessionId);
      res.setHeader('Cache-Control', 'no-store');
      res.json({ok: true, ...result});
    } catch (err) {
      console.error('R2 admin delete error:', err);
      const msg = err instanceof Error ? err.message : 'Could not delete session from Cloudflare R2.';
      const status = msg.includes('Invalid ') ? 400 : 502;
      res.status(status).json({error: msg});
    }
  });

  // Public settings
  app.get('/api/settings', (_req, res) => {
    res.json(readSettings());
  });

  // Admin update settings (open access per user request)
  app.put('/api/admin/settings', (req, res) => {
    const current = readSettings();
    const updated = sanitizeSettings(req.body, current);
    writeSettings(updated);
    res.json(updated);
  });

  // Admin reset settings
  app.post('/api/admin/reset', (_req, res) => {
    const reset: BoothSettings = {
      ...DEFAULT_SETTINGS,
      instructions: DEFAULT_SETTINGS.instructions.map((s) => ({...s})),
      enabledLayouts: [...DEFAULT_SETTINGS.enabledLayouts],
      theme: {...DEFAULT_THEME},
      updatedAt: new Date().toISOString(),
    };
    writeSettings(reset);
    res.json(reset);
  });

  // Admin AI Theme Maker via Gemini Interactions API
  app.post('/api/admin/generate-theme', async (req, res) => {
    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
    if (prompt.length < 3 || prompt.length > 280) {
      res.status(400).json({error: 'Please enter a short theme description (3–280 characters).'});
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Gemini API key is not configured yet. Add GEMINI_API_KEY in Settings → Secrets to generate themes.',
      });
      return;
    }

    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        store: false,
        system_instruction:
          'You are an expert UI color and typography director for an event photo booth app. ' +
          'Generate a cohesive, accessible, high-contrast color palette and display font that matches the requested event theme. ' +
          'Ensure WCAG AA readability: ink on canvas/surface must have strong contrast (>= 7:1 preferred), ' +
          'inkMuted on canvas/surface must be readable (>= 4.5:1), and accentText on accent buttons must have strong contrast (>= 4.5:1). ' +
          'Supports both light and dark themes (if the user asks for midnight, neon, noir, cyberpunk, gala night, etc., use a rich dark canvas with crisp light ink). ' +
          'All colors must be 6-digit hex codes like #1A2B3C. ' +
          'fontDisplay must be one of: Playfair Display, Archivo Black, Pacifico, Great Vibes, Fredoka, Bebas Neue, Space Mono, Silkscreen. ' +
          'defaultBorderColor must be one of: black, white, pink, red, blue, purple, yellow, green, brown, gray. ' +
          `style picks the app-wide icon and animation motif and must be one of: ${ALLOWED_THEME_STYLES.join(', ')}.`,
        input: `Create a photo booth app theme for this event: "${prompt}"`,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              name: {type: 'string', description: 'Short 2-4 word theme name.'},
              description: {type: 'string', description: 'One concise sentence describing the mood and palette.'},
              style: {
                type: 'string',
                enum: ALLOWED_THEME_STYLES,
                description: 'Visual style preset controlling animated icons, card shapes, and trim motifs.',
              },
              canvas: {type: 'string', description: 'Main app background hex color.'},
              surface: {type: 'string', description: 'Card/panel surface hex color.'},
              surfaceAlt: {type: 'string', description: 'Subtle preview well hex color.'},
              ink: {type: 'string', description: 'Primary high-contrast text hex color.'},
              inkMuted: {type: 'string', description: 'Secondary readable muted text hex color.'},
              hairline: {type: 'string', description: 'Subtle border divider hex color.'},
              accent: {type: 'string', description: 'Primary CTA button and active highlight hex color.'},
              accentHover: {type: 'string', description: 'Slightly darker/richer hover hex color for accent.'},
              accentText: {type: 'string', description: 'High-contrast text color placed on top of accent.'},
              darkroomBg: {type: 'string', description: 'Very dark background hex color for the camera capture screen.'},
              fontDisplay: {
                type: 'string',
                enum: ['Playfair Display', 'Archivo Black', 'Pacifico', 'Great Vibes', 'Fredoka', 'Bebas Neue', 'Space Mono', 'Silkscreen'],
              },
              defaultBorderColor: {
                type: 'string',
                enum: ['black', 'white', 'pink', 'red', 'blue', 'purple', 'yellow', 'green', 'brown', 'gray'],
              },
            },
            required: [
              'name',
              'description',
              'canvas',
              'surface',
              'surfaceAlt',
              'ink',
              'inkMuted',
              'hairline',
              'accent',
              'accentHover',
              'accentText',
              'darkroomBg',
              'fontDisplay',
              'defaultBorderColor',
            ],
          },
        },
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        res.status(502).json({error: 'Theme generator returned an empty response. Please try again.'});
        return;
      }

      const parsed = JSON.parse(rawText) as Record<string, unknown>;
      const theme = sanitizeTheme(
        {
          ...parsed,
          id: `theme_${crypto.randomBytes(6).toString('hex')}`,
          prompt,
        },
        DEFAULT_THEME
      );
      res.json({theme});
    } catch (err) {
      console.error('Theme generation error:', err);
      res.status(502).json({
        error: 'Could not generate a theme right now. Please check your Gemini API key or try again.',
      });
    }
  });

  // Admin list recent sessions
  app.get('/api/admin/sessions', async (req, res) => {
    try {
      const entries = fs.readdirSync(SESSIONS_DIR, {withFileTypes: true});
      const sessions: BoothSession[] = [];
      for (const entry of entries) {
        if (!entry.isDirectory() || !VALID_SESSION_ID.test(entry.name)) {
          continue;
        }
        const meta = readSessionMeta(entry.name);
        if (meta) {
          sessions.push(await decorateSession(req, meta));
        }
      }
      sessions.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
      res.json({sessions: sessions.slice(0, 100)});
    } catch {
      res.status(500).json({error: 'Could not load sessions.'});
    }
  });

  // Admin delete session
  app.delete('/api/admin/sessions/:sessionId', (req, res) => {
    const dir = getSessionDir(String(req.params.sessionId || ''));
    if (!dir || !fs.existsSync(dir)) {
      res.status(404).json({error: 'Session not found.'});
      return;
    }
    fs.rmSync(dir, {recursive: true, force: true});
    res.json({ok: true});
  });

  // Create new photo booth session
  app.post('/api/sessions', async (req, res) => {
    try {
      const settings = readSettings();
      const id = `ab_${crypto.randomBytes(8).toString('hex')}`;
      const layoutInput = req.body?.layoutId;
      const layoutId: LayoutId =
        typeof layoutInput === 'string' && VALID_LAYOUT_IDS.has(layoutInput as LayoutId)
          ? (layoutInput as LayoutId)
          : settings.enabledLayouts[0] || 'strip-4';

      const session: BoothSession = {
        id,
        createdAt: new Date().toISOString(),
        layoutId,
        filterId: 'original',
        borderColorId: 'white',
        selectedIndices: [],
        eventTitle: settings.eventTitle,
        layoutFooterText: settings.layoutFooterText,
        finalPhoto: null,
        photos: [],
        videos: [],
      };
      writeSessionMeta(session);
      res.status(201).json(await decorateSession(req, session));
    } catch {
      res.status(500).json({error: 'Failed to create photo booth session.'});
    }
  });

  // Upload a photo, video clip, or final edited strip for a session
  app.post(
    '/api/sessions/:sessionId/media',
    upload.single('file'),
    (req, res) => {
      try {
        const sessionId = String(req.params.sessionId || '');
        const session = ensureSessionMeta(sessionId, req.body?.layoutId);
        const dir = getSessionDir(sessionId);
        if (!session || !dir) {
          res.status(400).json({error: 'Invalid session ID.'});
          return;
        }

        const file = req.file;
        if (!file || !file.buffer || file.buffer.length === 0) {
          res.status(400).json({error: 'No file uploaded.'});
          return;
        }

        const kind = String(req.body?.kind || '');
        const baseMime = (file.mimetype || '').split(';')[0].trim().toLowerCase();

        if (kind === 'final') {
          const ext = ALLOWED_IMAGE_MIME[baseMime];
          if (!ext) {
            res.status(400).json({error: 'Unsupported image format for final layout.'});
            return;
          }
          const filename = `final.${ext}`;
          const targetPath = path.resolve(dir, filename);
          if (!isInsideDir(targetPath, dir)) {
            res.status(400).json({error: 'Invalid filename.'});
            return;
          }
          fs.writeFileSync(targetPath, file.buffer);
          session.finalPhoto = {
            filename,
            mimeType: baseMime,
            size: file.buffer.length,
          };
          writeSessionMeta(session);
          res.json({
            ok: true,
            filename,
            url: `/api/sessions/${encodeURIComponent(sessionId)}/files/${encodeURIComponent(filename)}`,
            downloadUrl: `/api/sessions/${encodeURIComponent(sessionId)}/files/${encodeURIComponent(filename)}?download=1`,
          });
          return;
        }

        if (kind === 'final-video') {
          const ext = ALLOWED_VIDEO_MIME[baseMime];
          if (!ext) {
            res.status(400).json({error: 'Unsupported video format for moving photo strip.'});
            return;
          }
          const filename = `final-video.${ext}`;
          const targetPath = path.resolve(dir, filename);
          if (!isInsideDir(targetPath, dir)) {
            res.status(400).json({error: 'Invalid filename.'});
            return;
          }
          fs.writeFileSync(targetPath, file.buffer);
          const rawDuration = Number(req.body?.durationMs);
          const durationMs =
            Number.isFinite(rawDuration) && rawDuration > 0 && rawDuration <= 60_000
              ? Math.round(rawDuration)
              : undefined;
          session.finalVideo = {
            filename,
            mimeType: baseMime,
            size: file.buffer.length,
            durationMs,
          };
          writeSessionMeta(session);
          res.json({
            ok: true,
            filename,
            url: `/api/sessions/${encodeURIComponent(sessionId)}/files/${encodeURIComponent(filename)}`,
            downloadUrl: `/api/sessions/${encodeURIComponent(sessionId)}/files/${encodeURIComponent(filename)}?download=1`,
          });
          return;
        }

        const index = Number(req.body?.index);
        if (!Number.isInteger(index) || index < 0 || index > 8) {
          res.status(400).json({error: 'Shot index must be an integer between 0 and 8.'});
          return;
        }

        if (kind === 'photo') {
          const ext = ALLOWED_IMAGE_MIME[baseMime];
          if (!ext) {
            res.status(400).json({error: 'Unsupported image format.'});
            return;
          }
          const filename = `photo-${index}.${ext}`;
          const targetPath = path.resolve(dir, filename);
          if (!isInsideDir(targetPath, dir)) {
            res.status(400).json({error: 'Invalid filename.'});
            return;
          }
          fs.writeFileSync(targetPath, file.buffer);
          const entry: SessionMediaFile = {
            index,
            filename,
            mimeType: baseMime,
            size: file.buffer.length,
          };
          session.photos = [
            ...session.photos.filter((p) => p.index !== index),
            entry,
          ].sort((a, b) => a.index - b.index);
          writeSessionMeta(session);
          res.json({
            ok: true,
            filename,
            url: `/api/sessions/${encodeURIComponent(sessionId)}/files/${encodeURIComponent(filename)}`,
          });
          return;
        }

        if (kind === 'video') {
          const ext = ALLOWED_VIDEO_MIME[baseMime];
          if (!ext) {
            res.status(400).json({error: 'Unsupported video format.'});
            return;
          }
          const filename = `video-${index}.${ext}`;
          const targetPath = path.resolve(dir, filename);
          if (!isInsideDir(targetPath, dir)) {
            res.status(400).json({error: 'Invalid filename.'});
            return;
          }
          fs.writeFileSync(targetPath, file.buffer);
          const rawDuration = Number(req.body?.durationMs);
          const durationMs =
            Number.isFinite(rawDuration) && rawDuration > 0 && rawDuration <= 60_000
              ? Math.round(rawDuration)
              : undefined;
          const entry: SessionMediaFile = {
            index,
            filename,
            mimeType: baseMime,
            size: file.buffer.length,
            durationMs,
          };
          session.videos = [
            ...session.videos.filter((v) => v.index !== index),
            entry,
          ].sort((a, b) => a.index - b.index);
          writeSessionMeta(session);
          res.json({
            ok: true,
            filename,
            url: `/api/sessions/${encodeURIComponent(sessionId)}/files/${encodeURIComponent(filename)}`,
          });
          return;
        }

        res.status(400).json({error: 'Invalid upload kind.'});
      } catch {
        res.status(500).json({error: 'Failed to save uploaded media.'});
      }
    }
  );

  // Finalize session metadata after editing
  app.post('/api/sessions/:sessionId/finalize', async (req, res) => {
    try {
      const sessionId = String(req.params.sessionId || '');
      const session = ensureSessionMeta(sessionId, req.body?.layoutId);
      if (!session) {
        res.status(400).json({error: 'Invalid session ID.'});
        return;
      }

      const settings = readSettings();
      if (typeof req.body?.layoutId === 'string' && VALID_LAYOUT_IDS.has(req.body.layoutId as LayoutId)) {
        session.layoutId = req.body.layoutId as LayoutId;
      }
      if (typeof req.body?.filterId === 'string' && VALID_FILTER_IDS.has(req.body.filterId as FilterId)) {
        session.filterId = req.body.filterId as FilterId;
      }
      if (
        typeof req.body?.borderColorId === 'string' &&
        VALID_BORDER_IDS.has(req.body.borderColorId as BorderColorId)
      ) {
        session.borderColorId = req.body.borderColorId as BorderColorId;
      }
      if (Array.isArray(req.body?.selectedIndices)) {
        session.selectedIndices = req.body.selectedIndices
          .map((n: unknown) => Number(n))
          .filter((n: number) => Number.isInteger(n) && n >= 0 && n <= 8)
          .slice(0, 6);
      }
      session.eventTitle = settings.eventTitle;
      session.layoutFooterText = settings.layoutFooterText;
      writeSessionMeta(session);

      res.json(await decorateSession(req, session));
    } catch {
      res.status(500).json({error: 'Failed to finalize session.'});
    }
  });

  // Public session view (opened when smartphone scans the QR code)
  app.get('/api/sessions/:sessionId', async (req, res) => {
    try {
      const sessionId = String(req.params.sessionId || '');
      const session = readSessionMeta(sessionId);
      if (!session) {
        res.status(404).json({error: 'Session not found or expired.'});
        return;
      }
      res.json(await decorateSession(req, session));
    } catch {
      res.status(500).json({error: 'Failed to load session.'});
    }
  });

  // Serve or download an individual session file
  app.get('/api/sessions/:sessionId/files/:filename', (req, res) => {
    const sessionId = String(req.params.sessionId || '');
    const filename = String(req.params.filename || '');
    const dir = getSessionDir(sessionId);
    if (!dir || !VALID_FILENAME.test(filename)) {
      res.status(400).json({error: 'Invalid file request.'});
      return;
    }

    const filePath = path.resolve(dir, filename);
    if (!isInsideDir(filePath, dir) || !fs.existsSync(filePath)) {
      res.status(404).json({error: 'File not found.'});
      return;
    }

    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (req.query.download === '1') {
      res.setHeader('Content-Disposition', `attachment; filename="${sessionId}-${filename}"`);
    }
    res.sendFile(filePath);
  });

  // Handle multer/JSON errors cleanly
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err && typeof err === 'object' && 'code' in err && err.code === 'LIMIT_FILE_SIZE') {
      res.status(413).json({error: 'File is too large (maximum 50 MB per file).'});
      return;
    }
    res.status(400).json({error: 'Request could not be processed.'});
  });

  if (!IS_PROD) {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: null,
      },
      plugins: [
        {
          name: 'disable-dev-ws-client',
          enforce: 'post',
          transform(code, id) {
            if (
              id.includes('/vite/dist/client/client.mjs') ||
              id.endsWith('/@vite/client')
            ) {
              let next = code.replace(
                'transport.connect(createHMRHandler(handleMessage));',
                '/* WebSocket disabled in AI Studio middleware mode */'
              );
              next = next.replace(
                'else throw new SendBeforeConnectError("send was called before connect");',
                'else return;'
              );
              next = next.replace(
                'else throw new SendBeforeConnectError("invoke was called before connect");',
                'else return;'
              );
              if (next !== code) {
                return {code: next, map: null};
              }
            }
          },
        },
      ],
      appType: 'spa',
    });
    app.use(vite.middlewares);

    app.use(async (req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/api/')) {
        next();
        return;
      }
      try {
        const indexPath = path.resolve(process.cwd(), 'index.html');
        const template = fs.readFileSync(indexPath, 'utf8');
        const html = await vite.transformIndexHtml(req.originalUrl, template);
        res.status(200).set({'Content-Type': 'text/html'}).end(html);
      } catch (e) {
        vite.ssrFixStacktrace(e as Error);
        next(e);
      }
    });
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Sammy's server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
