import QRCode from 'qrcode';

export function buildSessionShareUrl(sessionId: string, deviceId?: string): string {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'http://localhost:3000';
  const base = `${origin}/session/${encodeURIComponent(sessionId)}`;
  if (deviceId && deviceId !== 'legacy') {
    return `${base}?d=${encodeURIComponent(deviceId)}`;
  }
  return base;
}

export async function generateQrDataUrl(url: string): Promise<string> {
  return QRCode.toDataURL(url, {
    width: 480,
    margin: 2,
    color: {dark: '#111110', light: '#FFFFFF'},
  });
}

export function createClientSessionId(): string {
  const bytes = new Uint8Array(8);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `ab_${hex}`;
}
