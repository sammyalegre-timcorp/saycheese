import {GoogleGenAI} from '@google/genai';
import crypto from 'crypto';

type BorderColorId =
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

type ThemeFontDisplay =
  | 'Archivo Black'
  | 'Pacifico'
  | 'Great Vibes'
  | 'Playfair Display'
  | 'Fredoka'
  | 'Silkscreen'
  | 'Space Mono'
  | 'Bebas Neue'
  | 'Fraunces'
  | 'Cormorant Garamond'
  | 'Outfit'
  | 'Bricolage Grotesque'
  | 'DM Sans';

interface ServerlessReq {
  method?: string;
  body?: unknown;
}

interface ServerlessRes {
  setHeader: (name: string, value: string) => void;
  status: (code: number) => {
    json: (body: unknown) => void;
    end: () => void;
  };
}

const VALID_HEX = /^#[0-9a-fA-F]{6}$/;
const VALID_FONT_SET = new Set<string>([
  'Playfair Display',
  'Archivo Black',
  'Pacifico',
  'Great Vibes',
  'Fredoka',
  'Bebas Neue',
  'Space Mono',
  'Silkscreen',
  'Fraunces',
  'Cormorant Garamond',
  'Outfit',
  'Bricolage Grotesque',
  'DM Sans',
]);
const VALID_BORDER_SET = new Set<string>([
  'black',
  'white',
  'pink',
  'red',
  'blue',
  'purple',
  'yellow',
  'green',
  'brown',
  'gray',
]);
const ALLOWED_THEME_STYLES = [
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
const VALID_STYLE_SET = new Set<string>(ALLOWED_THEME_STYLES);

const FALLBACK_THEME = {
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
  fontDisplay: 'Playfair Display' as ThemeFontDisplay,
  defaultBorderColor: 'white' as BorderColorId,
};

function sanitizeHex(value: unknown, fallback: string): string {
  if (typeof value === 'string' && VALID_HEX.test(value.trim())) {
    return value.trim().toUpperCase();
  }
  return fallback;
}

function sanitizeTheme(obj: Record<string, unknown>, prompt: string) {
  const fontDisplay =
    typeof obj.fontDisplay === 'string' && VALID_FONT_SET.has(obj.fontDisplay)
      ? (obj.fontDisplay as ThemeFontDisplay)
      : FALLBACK_THEME.fontDisplay;
  const defaultBorderColor =
    typeof obj.defaultBorderColor === 'string' && VALID_BORDER_SET.has(obj.defaultBorderColor)
      ? (obj.defaultBorderColor as BorderColorId)
      : FALLBACK_THEME.defaultBorderColor;

  const style =
    typeof obj.style === 'string' && VALID_STYLE_SET.has(obj.style)
      ? obj.style
      : undefined;

  return {
    id: `theme_${crypto.randomBytes(6).toString('hex')}`,
    name:
      typeof obj.name === 'string' && obj.name.trim().length > 0
        ? obj.name.trim().slice(0, 48)
        : FALLBACK_THEME.name,
    prompt,
    description:
      typeof obj.description === 'string' && obj.description.trim().length > 0
        ? obj.description.trim().slice(0, 180)
        : FALLBACK_THEME.description,
    ...(style ? {style} : {}),
    canvas: sanitizeHex(obj.canvas, FALLBACK_THEME.canvas),
    surface: sanitizeHex(obj.surface, FALLBACK_THEME.surface),
    surfaceAlt: sanitizeHex(obj.surfaceAlt, FALLBACK_THEME.surfaceAlt),
    ink: sanitizeHex(obj.ink, FALLBACK_THEME.ink),
    inkMuted: sanitizeHex(obj.inkMuted, FALLBACK_THEME.inkMuted),
    hairline: sanitizeHex(obj.hairline, FALLBACK_THEME.hairline),
    accent: sanitizeHex(obj.accent, FALLBACK_THEME.accent),
    accentHover: sanitizeHex(obj.accentHover, FALLBACK_THEME.accentHover),
    accentText: sanitizeHex(obj.accentText, FALLBACK_THEME.accentText),
    darkroomBg: sanitizeHex(obj.darkroomBg, FALLBACK_THEME.darkroomBg),
    fontDisplay,
    defaultBorderColor,
  };
}

export default async function handler(req: ServerlessReq, res: ServerlessRes) {
  if (req.method === 'OPTIONS') {
    res.setHeader('Allow', 'POST, OPTIONS');
    res.status(204).end();
    return;
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST, OPTIONS');
    res.status(405).json({error: 'Method not allowed.'});
    return;
  }

  let parsedBody: Record<string, unknown> = {};
  if (typeof req.body === 'string') {
    try {
      parsedBody = JSON.parse(req.body) as Record<string, unknown>;
    } catch {
      res.status(400).json({error: 'Invalid JSON request body.'});
      return;
    }
  } else if (req.body && typeof req.body === 'object') {
    parsedBody = req.body as Record<string, unknown>;
  }

  const prompt = typeof parsedBody.prompt === 'string' ? parsedBody.prompt.trim() : '';
  if (prompt.length < 3 || prompt.length > 280) {
    res.status(400).json({error: 'Please enter a short theme description (3–280 characters).'});
    return;
  }

  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    res.status(503).json({
      error:
        'GEMINI_API_KEY is not set in Vercel yet. Add it under Vercel → Settings → Environment Variables and redeploy, or pick one of the ready-made themes above.',
    });
    return;
  }

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {headers: {'User-Agent': 'aistudio-build'}},
    });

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
    const theme = sanitizeTheme(parsed, prompt);
    res.status(200).json({theme});
  } catch (err) {
    console.error('Vercel theme generation error:', err);
    res.status(502).json({
      error: 'Could not generate a theme right now. Please check GEMINI_API_KEY in Vercel or try again.',
    });
  }
}
