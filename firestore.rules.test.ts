/**
 * Dirty Dozen Security Rule Verification Harness for Firestore
 * Designed for @firebase/rules-unit-testing against firestore.rules
 */

export interface DirtyPayloadCase {
  id: number;
  name: string;
  collectionPath: string;
  operation: 'create' | 'update' | 'get' | 'list';
  auth: { uid: string; emailVerified: boolean } | null;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_PAYLOADS: DirtyPayloadCase[] = [
  {
    id: 1,
    name: 'Identity Spoofing on Workspace Create',
    collectionPath: 'workspaces/ws_spoof',
    operation: 'create',
    auth: { uid: 'attacker_uid', emailVerified: true },
    payload: {
      ownerUid: 'victim_uid',
      companyName: 'Fake Co',
      financialYear: '1404',
      dbEngine: 'postgresql-embedded',
      dbVersion: 3,
      status: 'active',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Shadow / Ghost Field Injection',
    collectionPath: 'workspaces/ws_ghost',
    operation: 'create',
    auth: { uid: 'user_a', emailVerified: true },
    payload: {
      ownerUid: 'user_a',
      companyName: 'Test Co',
      financialYear: '1404',
      dbEngine: 'postgresql-embedded',
      dbVersion: 3,
      status: 'active',
      isVerified: true,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Unverified Email Token Bypass',
    collectionPath: 'workspaces/ws_unverified',
    operation: 'create',
    auth: { uid: 'user_a', emailVerified: false },
    payload: {
      ownerUid: 'user_a',
      companyName: 'Test Co',
      financialYear: '1404',
      dbEngine: 'postgresql-embedded',
      dbVersion: 3,
      status: 'active',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'ID Poisoning with Invalid Characters',
    collectionPath: 'workspaces/invalid$id!bad',
    operation: 'create',
    auth: { uid: 'user_a', emailVerified: true },
    payload: {
      ownerUid: 'user_a',
      companyName: 'Test Co',
      financialYear: '1404',
      dbEngine: 'postgresql-embedded',
      dbVersion: 3,
      status: 'active',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Oversized String Exhaustion (> 200 chars)',
    collectionPath: 'workspaces/ws_long',
    operation: 'create',
    auth: { uid: 'user_a', emailVerified: true },
    payload: {
      ownerUid: 'user_a',
      companyName: 'X'.repeat(250),
      financialYear: '1404',
      dbEngine: 'postgresql-embedded',
      dbVersion: 3,
      status: 'active',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Forged Past Timestamp Instead of request.time',
    collectionPath: 'workspaces/ws_time',
    operation: 'create',
    auth: { uid: 'user_a', emailVerified: true },
    payload: {
      ownerUid: 'user_a',
      companyName: 'Time Test',
      financialYear: '1404',
      dbEngine: 'postgresql-embedded',
      dbVersion: 3,
      status: 'active',
      createdAt: '2020-01-01T00:00:00Z',
      updatedAt: '2020-01-01T00:00:00Z',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Orphaned Subcollection Snapshot Write',
    collectionPath: 'workspaces/nonexistent_ws/snapshots/snap_1',
    operation: 'create',
    auth: { uid: 'user_a', emailVerified: true },
    payload: {
      workspaceId: 'nonexistent_ws',
      ownerUid: 'user_a',
      companyName: 'Orphan Co',
      shamsiDate: '1404/01/01',
      dbVersion: 5,
      counts: { invoices: 1 },
      data: {},
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Cross-Tenant Bot Log Injection',
    collectionPath: 'workspaces/ws_user_a/botLogs/log_hijack',
    operation: 'create',
    auth: { uid: 'user_b', emailVerified: true },
    payload: {
      workspaceId: 'ws_user_a',
      ownerUid: 'user_b',
      platform: 'telegram',
      targetChatId: '12345',
      status: 'success',
      triggerSource: 'manual',
      message: 'Injected',
      dbVersion: 1,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Terminal Archived Workspace Mutation',
    collectionPath: 'workspaces/ws_archived',
    operation: 'update',
    auth: { uid: 'user_a', emailVerified: true },
    payload: {
      companyName: 'Reopened Co',
      status: 'active',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Immutable Backup Snapshot Tampering',
    collectionPath: 'workspaces/ws_user_a/snapshots/snap_1',
    operation: 'update',
    auth: { uid: 'user_a', emailVerified: true },
    payload: {
      dbVersion: 999,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Unscoped Workspace List Query',
    collectionPath: 'workspaces',
    operation: 'list',
    auth: { uid: 'user_a', emailVerified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Cross-User PII Profile Read',
    collectionPath: 'users/user_a/private/profile',
    operation: 'get',
    auth: { uid: 'user_b', emailVerified: true },
    expected: 'PERMISSION_DENIED',
  },
];
