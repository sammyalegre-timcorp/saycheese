import {
  DEFAULT_THEME,
  type BoothTheme,
  type FontSizeScale,
  type ThemeFontDisplay,
} from '../shared/types.ts';

const DEVICE_ID_KEY = 'sammys-device-id-v1';
const DEVICE_PRESET_KEY_PREFIX = 'sammys-device-preset-v1:';
const GUEST_MODE_KEY = 'sammys-guest-entry-v1';
const EMAIL_ENTRY_KEY = 'sammys-email-entry-v1';

export interface DevicePreset {
  eventTitle?: string;
  footerText?: string;
  theme: BoothTheme;
  fontDisplay: ThemeFontDisplay;
  fontSizeScale: FontSizeScale;
  updatedAt: string;
}

export interface GuestEntryState {
  acceptedAt: number;
  expiresAt: number;
}

const VALID_ID_RE = /^[a-zA-Z0-9_-]{8,48}$/;

function randomHex(len = 16): string {
  const bytes = new Uint8Array(Math.ceil(len / 2));
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, len);
}

/**
 * Persistent unique identifier for the current browser/device so its sessions
 * stay strictly scoped to its own folder.
 */
export function getOrCreateDeviceId(): string {
  try {
    const existing = localStorage.getItem(DEVICE_ID_KEY);
    if (existing && VALID_ID_RE.test(existing)) {
      return existing;
    }
    const fresh = `dev_${randomHex(16)}`;
    localStorage.setItem(DEVICE_ID_KEY, fresh);
    return fresh;
  } catch {
    return `dev_${randomHex(16)}`;
  }
}

export function loadDevicePreset(deviceId?: string): DevicePreset | null {
  const id = deviceId || getOrCreateDeviceId();
  try {
    const raw = localStorage.getItem(`${DEVICE_PRESET_KEY_PREFIX}${id}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<DevicePreset>;
    if (!parsed || typeof parsed !== 'object') return null;
    const theme: BoothTheme = parsed.theme
      ? {...DEFAULT_THEME, ...parsed.theme}
      : {...DEFAULT_THEME};
    return {
      eventTitle:
        typeof parsed.eventTitle === 'string' && parsed.eventTitle.trim()
          ? parsed.eventTitle.trim().slice(0, 80)
          : undefined,
      footerText:
        typeof parsed.footerText === 'string'
          ? parsed.footerText.slice(0, 240)
          : undefined,
      theme,
      fontDisplay: parsed.fontDisplay || theme.fontDisplay || 'Playfair Display',
      fontSizeScale: parsed.fontSizeScale || 'md',
      updatedAt: parsed.updatedAt || new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function saveDevicePreset(preset: Partial<DevicePreset>, deviceId?: string): DevicePreset {
  const id = deviceId || getOrCreateDeviceId();
  const current = loadDevicePreset(id);
  const nextTheme: BoothTheme = preset.theme
    ? {...(current?.theme || DEFAULT_THEME), ...preset.theme}
    : {...(current?.theme || DEFAULT_THEME)};
  const nextFont = preset.fontDisplay || nextTheme.fontDisplay || current?.fontDisplay || 'Playfair Display';
  nextTheme.fontDisplay = nextFont;

  const nextEventTitle =
    preset.eventTitle !== undefined
      ? preset.eventTitle.trim().slice(0, 80) || undefined
      : current?.eventTitle;
  const nextFooterText =
    preset.footerText !== undefined
      ? preset.footerText.slice(0, 240)
      : current?.footerText;

  const merged: DevicePreset = {
    ...(nextEventTitle !== undefined ? {eventTitle: nextEventTitle} : {}),
    ...(nextFooterText !== undefined ? {footerText: nextFooterText} : {}),
    theme: nextTheme,
    fontDisplay: nextFont,
    fontSizeScale: preset.fontSizeScale || current?.fontSizeScale || 'md',
    updatedAt: new Date().toISOString(),
  };

  try {
    localStorage.setItem(`${DEVICE_PRESET_KEY_PREFIX}${id}`, JSON.stringify(merged));
  } catch {
    // Ignore storage quota errors
  }
  return merged;
}

export function clearDevicePreset(deviceId?: string): void {
  const id = deviceId || getOrCreateDeviceId();
  try {
    localStorage.removeItem(`${DEVICE_PRESET_KEY_PREFIX}${id}`);
  } catch {
    // Ignore storage errors
  }
}

export function saveGuestEntry(): GuestEntryState {
  const now = Date.now();
  const state: GuestEntryState = {
    acceptedAt: now,
    expiresAt: now + 7 * 24 * 60 * 60 * 1000,
  };
  try {
    sessionStorage.setItem(GUEST_MODE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage errors
  }
  return state;
}

export function loadGuestEntry(): GuestEntryState | null {
  try {
    const raw = sessionStorage.getItem(GUEST_MODE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as GuestEntryState;
    if (!parsed || typeof parsed.acceptedAt !== 'number') return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearGuestEntry(): void {
  try {
    sessionStorage.removeItem(GUEST_MODE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function saveEmailEntry(email: string): string {
  const clean = email.trim().toLowerCase().slice(0, 160);
  try {
    if (clean) {
      localStorage.setItem(EMAIL_ENTRY_KEY, clean);
    } else {
      localStorage.removeItem(EMAIL_ENTRY_KEY);
    }
  } catch {
    // Ignore storage errors
  }
  return clean;
}

export function loadEmailEntry(): string {
  try {
    const raw = localStorage.getItem(EMAIL_ENTRY_KEY);
    return raw ? raw.trim().toLowerCase().slice(0, 160) : '';
  } catch {
    return '';
  }
}

export function clearEmailEntry(): void {
  try {
    localStorage.removeItem(EMAIL_ENTRY_KEY);
  } catch {
    // Ignore storage errors
  }
}
