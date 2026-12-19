import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut } from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDoc,
  getDocFromServer,
  setDoc,
  updateDoc,
  getDocs,
  collection,
  query,
  where,
  orderBy,
  limit,
  serverTimestamp,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
const googleProvider = new GoogleAuthProvider();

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

/**
 * Non-blocking Firestore connection check on boot.
 * Safely catches offline/LAN-only mode without obstructing offline accounting operations.
 */
export async function testConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      return false;
    }
    return true;
  }
}

export async function signInWithGoogleForBackup() {
  return await signInWithPopup(auth, googleProvider);
}

export async function signOutCloudBackup() {
  return await signOut(auth);
}

export async function saveCloudBackupSnapshot(params: {
  companyName: string;
  financialYear: string;
  dbEngine: string;
  dbVersion: number;
  shamsiDate: string;
  counts: Record<string, number>;
  data: Record<string, unknown>;
}) {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('ابتدا باید به حساب گوگل متصل شوید.');
  }

  const cleanUid = user.uid.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  const workspaceId = `ws_${cleanUid}`.slice(0, 128);
  const snapshotId = `snap_${Date.now()}`;

  const profileRef = doc(db, 'users', cleanUid, 'private', 'profile');
  const profilePath = `users/${cleanUid}/private/profile`;
  try {
    const existingProfile = await getDoc(profileRef);
    if (existingProfile.exists()) {
      await updateDoc(profileRef, {
        displayName: (user.displayName || 'کاربر حسابداری مِه').slice(0, 120),
        email: (user.email || '').slice(0, 200),
        defaultWorkspaceId: workspaceId,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(profileRef, {
        uid: cleanUid,
        displayName: (user.displayName || 'کاربر حسابداری مِه').slice(0, 120),
        email: (user.email || '').slice(0, 200),
        defaultWorkspaceId: workspaceId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, profilePath);
  }

  const wsRef = doc(db, 'workspaces', workspaceId);
  const wsPath = `workspaces/${workspaceId}`;
  try {
    const existingWs = await getDoc(wsRef);
    const wsFields = {
      companyName: String(params.companyName || 'حسابداری مِه').slice(0, 200),
      financialYear: String(params.financialYear || '1404').slice(0, 32),
      dbEngine: String(params.dbEngine || 'postgresql-embedded').slice(0, 64),
      dbVersion: Math.max(1, Math.floor(Number(params.dbVersion) || 1)),
    };
    if (existingWs.exists()) {
      await updateDoc(wsRef, {
        ...wsFields,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(wsRef, {
        ownerUid: cleanUid,
        ...wsFields,
        status: 'active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, wsPath);
  }

  const snapPath = `workspaces/${workspaceId}/snapshots/${snapshotId}`;
  try {
    await setDoc(doc(db, 'workspaces', workspaceId, 'snapshots', snapshotId), {
      workspaceId,
      ownerUid: cleanUid,
      companyName: String(params.companyName || 'حسابداری مِه').slice(0, 200),
      shamsiDate: String(params.shamsiDate || '1404/01/01').slice(0, 64),
      dbVersion: Math.max(1, Math.floor(Number(params.dbVersion) || 1)),
      counts: params.counts,
      data: params.data,
      createdAt: serverTimestamp(),
    });
    return { workspaceId, snapshotId };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, snapPath);
  }
}

export async function listCloudBackupSnapshots(maxItems = 10) {
  const user = auth.currentUser;
  if (!user) return [];
  const cleanUid = user.uid.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  const workspaceId = `ws_${cleanUid}`.slice(0, 128);
  const path = `workspaces/${workspaceId}/snapshots`;
  try {
    const q = query(
      collection(db, 'workspaces', workspaceId, 'snapshots'),
      where('ownerUid', '==', cleanUid),
      orderBy('createdAt', 'desc'),
      limit(maxItems)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}
