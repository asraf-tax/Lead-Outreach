import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, setPersistence, inMemoryPersistence } from 'firebase/auth';
import { initializeFirestore, doc, getDocFromServer } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = initializeFirestore(
  app,
  { experimentalAutoDetectLongPolling: true },
  firebaseConfig.firestoreDatabaseId
);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.addScope('https://www.googleapis.com/auth/gmail.send');

googleProvider.setCustomParameters({
  prompt: 'select_account',
});

// Secondary isolated Firebase Auth instance for connecting/switching the Gmail
// sending & delivery-report account without ever changing primary `auth.currentUser`
// or disconnecting Firestore cloud sync.
const gmailSenderApp = initializeApp(firebaseConfig, 'gmail-sender');
export const gmailSenderAuth = getAuth(gmailSenderApp);
setPersistence(gmailSenderAuth, inMemoryPersistence).catch(() => {});

export const gmailSendProvider = new GoogleAuthProvider();
gmailSendProvider.addScope('https://www.googleapis.com/auth/gmail.send');
gmailSendProvider.setCustomParameters({
  prompt: 'select_account',
});

export const gmailReadProvider = new GoogleAuthProvider();
gmailReadProvider.addScope('https://www.googleapis.com/auth/gmail.send');
gmailReadProvider.addScope('https://www.googleapis.com/auth/gmail.readonly');
gmailReadProvider.setCustomParameters({
  prompt: 'select_account',
});

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

testConnection();
