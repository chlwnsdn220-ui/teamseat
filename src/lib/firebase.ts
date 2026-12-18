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

const rawDatabaseUrl = process.env.NEXT_PUBLIC_FIREBASE_DATABASE_URL;
const sanitizedDatabaseUrl = sanitizeEnvValue(rawDatabaseUrl)?.replace(
  /\/+$/,
  ''
);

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
        sanitizedDatabaseUrl: JSON.stringify(firebaseConfig.databaseURL),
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
      databaseURL: JSON.stringify(firebaseConfig.databaseURL),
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
        rawValue: JSON.stringify(rawDatabaseUrl),
        sanitizedValue: JSON.stringify(firebaseConfig.databaseURL),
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
        rawValue: JSON.stringify(rawDatabaseUrl),
        sanitizedValue: JSON.stringify(firebaseConfig.databaseURL),
      }
    );
    return null;
  }
}
