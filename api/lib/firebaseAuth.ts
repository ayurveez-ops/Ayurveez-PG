import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';

const DEFAULT_PROJECT_ID = 'predictive-buffer-13zd3';

function getFirebaseAdminAuth() {
  if (getApps().length === 0) {
    const projectId = (
      process.env.FIREBASE_PROJECT_ID ||
      process.env.GCLOUD_PROJECT ||
      DEFAULT_PROJECT_ID
    ).trim();
    initializeApp({ projectId });
  }
  return getAuth();
}

export interface VerifiedCaller {
  uid: string;
  email: string;
  emailVerified: boolean;
  claims: DecodedIdToken;
}

/**
 * Verifies a Firebase Auth ID Token sent as `Authorization: Bearer <token>`.
 * Uses only `firebase-admin/auth` `verifyIdToken` (no IAM/service account required).
 */
export async function verifyBearerIdToken(authorizationHeader?: string): Promise<VerifiedCaller> {
  const header = String(authorizationHeader || '').trim();
  const match = /^Bearer\s+(.+)$/i.exec(header);
  if (!match) {
    throw new Error('Missing Authorization Bearer token.');
  }
  const token = match[1].trim();
  if (!token || token.length < 20) {
    throw new Error('Invalid Authorization Bearer token.');
  }
  const decoded = await getFirebaseAdminAuth().verifyIdToken(token);
  if (!decoded.email || decoded.email_verified !== true) {
    throw new Error('A verified Google account email is required.');
  }
  return {
    uid: decoded.uid,
    email: decoded.email.toLowerCase(),
    emailVerified: Boolean(decoded.email_verified),
    claims: decoded
  };
}
