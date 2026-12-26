interface ServerlessReq {
  method?: string;
}

interface ServerlessRes {
  setHeader: (name: string, value: string) => void;
  status: (code: number) => {
    json: (body: unknown) => void;
    end: () => void;
  };
}

const VALID_ACCOUNT_ID = /^[a-zA-Z0-9]{16,64}$/;
const VALID_BUCKET_NAME = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/;

function hasValidPublicUrl(raw: string): boolean {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export default function handler(req: ServerlessReq, res: ServerlessRes) {
  if (req.method === 'OPTIONS') {
    res.setHeader('Allow', 'GET, OPTIONS');
    res.status(204).end();
    return;
  }
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET, OPTIONS');
    res.status(405).json({error: 'Method not allowed.'});
    return;
  }

  const accountId = (process.env.R2_ACCOUNT_ID || '').trim();
  const accessKeyId = (process.env.R2_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = (process.env.R2_SECRET_ACCESS_KEY || '').trim();
  const bucketName = (process.env.R2_BUCKET_NAME || '').trim();
  const publicUrl = process.env.R2_PUBLIC_URL || '';

  const configured = Boolean(
    accountId &&
      VALID_ACCOUNT_ID.test(accountId) &&
      accessKeyId &&
      secretAccessKey &&
      bucketName &&
      VALID_BUCKET_NAME.test(bucketName) &&
      hasValidPublicUrl(publicUrl)
  );

  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({configured});
}
