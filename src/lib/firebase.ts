import { FirebaseApp, getApp, getApps, initializeApp } from 'firebase/app';
import { Database, getDatabase } from 'firebase/database';

function sanitizeEnvValue(value: string | undefined): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const cleaned = value
    .trim()
    .replace(/^['"]+|['"]+$/g, '')
    .trim();
  return cleaned.length > 0 ? cleaned : undefined;
}

/**
 * Extracts a clean `https://...` Firebase Realtime Database origin URL even if
 * the environment variable accidentally contains whitespace, quotes, or
 * Markdown link syntax such as `[https://...](https://...)`.
 */
function extractDatabaseUrl(value: string | undefined): string | undefined {
  const cleaned = sanitizeEnvValue(value);
  if (!cleaned) {
    return undefined;
  }

  // 1. Handle Markdown link format: [label](https://...)
  const markdownMatch = cleaned.match(/\[[^\]]*\]\((https?:\/\/[^\s)]+)\)/i);
  let candidate = markdownMatch ? markdownMatch[1] : cleaned;

  // 2. Fallback: extract first http(s):// URL substring from any surrounding noise
  if (!/^https?:\/\//i.test(candidate)) {
    const urlMatch = candidate.match(/https?:\/\/[^\s'"<>[\]()]+/i);
    if (urlMatch) {
      candidate = urlMatch[0];
    }
  }

  candidate = candidate.trim().replace(/^['"]+|['"]+$/g, '').replace(/\/+$/, '');

  // Ensure https protocol
  if (/^http:\/\//i.test(candidate)) {
    candidate = candidate.replace(/^http:\/\//i, 'https://');
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === 'https:' && parsed.hostname.length > 0) {
      // Realtime Database root URL should be the clean origin (no stray path chars)
      return parsed.origin;
    }
  } catch {
    // Fall through and return candidate so diagnostic logs show what arrived
  }

  return candidate;
}

const rawDatabaseUrl = process.env.NEXT_PUBLIC_FIREBASE_DATABASE_URL;
const sanitizedDatabaseUrl = extractDatabaseUrl(rawDatabaseUrl);

const firebaseConfig = {
  apiKey: sanitizeEnvValue(process.env.NEXT_PUBLIC_FIREBASE_API_KEY),
  authDomain: sanitizeEnvValue(process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN),
  databaseURL: sanitizedDatabaseUrl,
  projectId: sanitizeEnvValue(process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID),
  storageBucket: sanitizeEnvValue(
    process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET
  ),
  messagingSenderId: sanitizeEnvValue(
    process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID
  ),
  appId: sanitizeEnvValue(process.env.NEXT_PUBLIC_FIREBASE_APP_ID),
};

const REQUIRED_ENV_ENTRIES: Array<[string, string | undefined]> = [
  ['NEXT_PUBLIC_FIREBASE_API_KEY', firebaseConfig.apiKey],
  ['NEXT_PUBLIC_FIREBASE_DATABASE_URL', firebaseConfig.databaseURL],
  ['NEXT_PUBLIC_FIREBASE_PROJECT_ID', firebaseConfig.projectId],
];

export const missingFirebaseEnvVars: string[] = REQUIRED_ENV_ENTRIES.filter(
  ([, value]) => !value || value.length === 0 || value.includes('your_')
).map(([key]) => key);

export const isFirebaseConfigured = missingFirebaseEnvVars.length === 0;

function isValidHttpsDatabaseUrl(url: string | undefined): url is string {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && parsed.hostname.length > 0;
  } catch {
    return false;
  }
}

let cachedApp: FirebaseApp | null = null;
let cachedDb: Database | null = null;

export function getFirebaseApp(): FirebaseApp | null {
  if (!isFirebaseConfigured) {
    console.error(
      '[TeamSeat] Missing required Firebase env vars:',
      missingFirebaseEnvVars,
      {
        rawDatabaseUrl: JSON.stringify(rawDatabaseUrl),
        extractedDatabaseUrl: JSON.stringify(firebaseConfig.databaseURL),
      }
    );
    return null;
  }
  if (cachedApp) {
    return cachedApp;
  }
  try {
    cachedApp = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
    return cachedApp;
  } catch (error) {
    console.error('[TeamSeat] Firebase initialization failed:', error, {
      rawDatabaseUrl: JSON.stringify(rawDatabaseUrl),
      extractedDatabaseUrl: JSON.stringify(firebaseConfig.databaseURL),
      projectId: JSON.stringify(firebaseConfig.projectId),
    });
    return null;
  }
}

export function getRealtimeDb(): Database | null {
  if (!isFirebaseConfigured) {
    console.error(
      '[TeamSeat] Firebase Realtime Database skipped — missing env vars:',
      missingFirebaseEnvVars,
      {
        rawDatabaseUrl: JSON.stringify(rawDatabaseUrl),
      }
    );
    return null;
  }

  if (!isValidHttpsDatabaseUrl(firebaseConfig.databaseURL)) {
    console.error(
      '[TeamSeat] Invalid NEXT_PUBLIC_FIREBASE_DATABASE_URL. Expected an https:// URL.',
      {
        rawDatabaseUrl: JSON.stringify(rawDatabaseUrl),
        extractedDatabaseUrl: JSON.stringify(firebaseConfig.databaseURL),
      }
    );
    return null;
  }

  if (cachedDb) {
    return cachedDb;
  }
  const app = getFirebaseApp();
  if (!app) {
    return null;
  }
  try {
    cachedDb = getDatabase(app, firebaseConfig.databaseURL);
    return cachedDb;
  } catch (error) {
    console.error(
      '[TeamSeat] Firebase Realtime Database init failed:',
      error,
      {
        rawDatabaseUrl: JSON.stringify(rawDatabaseUrl),
        extractedDatabaseUrl: JSON.stringify(firebaseConfig.databaseURL),
      }
    );
    return null;
  }
}
