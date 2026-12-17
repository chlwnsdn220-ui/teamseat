import { FirebaseApp, getApp, getApps, initializeApp } from 'firebase/app';
import { Database, getDatabase } from 'firebase/database';

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  databaseURL: process.env.NEXT_PUBLIC_FIREBASE_DATABASE_URL,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};

const REQUIRED_ENV_ENTRIES: Array<[string, string | undefined]> = [
  ['NEXT_PUBLIC_FIREBASE_API_KEY', firebaseConfig.apiKey],
  ['NEXT_PUBLIC_FIREBASE_DATABASE_URL', firebaseConfig.databaseURL],
  ['NEXT_PUBLIC_FIREBASE_PROJECT_ID', firebaseConfig.projectId],
];

export const missingFirebaseEnvVars: string[] = REQUIRED_ENV_ENTRIES.filter(
  ([, value]) => !value || value.trim().length === 0 || value.includes('your_')
).map(([key]) => key);

export const isFirebaseConfigured = missingFirebaseEnvVars.length === 0;

let cachedApp: FirebaseApp | null = null;
let cachedDb: Database | null = null;

export function getFirebaseApp(): FirebaseApp | null {
  if (!isFirebaseConfigured) {
    return null;
  }
  if (cachedApp) {
    return cachedApp;
  }
  try {
    cachedApp = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
    return cachedApp;
  } catch (error) {
    console.error('[TeamSeat] Firebase initialization failed:', error);
    return null;
  }
}

export function getRealtimeDb(): Database | null {
  if (!isFirebaseConfigured) {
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
    cachedDb = getDatabase(app);
    return cachedDb;
  } catch (error) {
    console.error('[TeamSeat] Firebase Realtime Database init failed:', error);
    return null;
  }
}
