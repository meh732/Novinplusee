# Security Specification - Hesabdari Meh Cloud Sync

## 1. Data Invariants
1. **Master Gate Ownership**: A `CloudBackupSnapshot` or `BotBackupLog` under `/workspaces/{workspaceId}/...` cannot be created, read, listed, or deleted unless the parent `/workspaces/{workspaceId}` exists and `ownerUid == request.auth.uid`.
2. **Email Verification Enforcement**: Unauthenticated and unverified (`email_verified == false`) principals are blocked from all read and write operations.
3. **Immutable Audit & Snapshot Trail**: Backup snapshots (`snapshots`) and bot dispatch logs (`botLogs`) are append-only (`allow update: if false`).
4. **Archived Workspace Locking**: Once a `CompanyWorkspace` reaches `status == 'archived'`, no further updates are permitted.
5. **PII Isolation**: User profile fields (`email`, `displayName`) live strictly at `/users/{userId}/private/profile`, readable and writable only by `request.auth.uid == userId`.
6. **Temporal Integrity & Strict Schema Keys**: All `createdAt` / `updatedAt` timestamps must match `request.time`; shadow/ghost keys and oversized strings are rejected via `hasOnly()` and `.size()` limits.

## 2. The "Dirty Dozen" Payloads (Adversarial TDD Cases)
1. **Identity Spoofing on Workspace Create**: `ownerUid` set to another user's UID -> `PERMISSION_DENIED`.
2. **Shadow / Ghost Field Injection**: Adding `isAdmin: true` or `isVerified: true` on `CompanyWorkspace` -> `PERMISSION_DENIED`.
3. **Unverified Email Bypass**: Valid Google Auth token where `email_verified: false` -> `PERMISSION_DENIED`.
4. **ID Poisoning Attack**: Writing a document with ID containing `../` or 500 characters -> `PERMISSION_DENIED`.
5. **Oversized String Exhaustion**: `companyName` with 2,000 characters (`> 200`) -> `PERMISSION_DENIED`.
6. **Client Timestamp Forgery**: `createdAt` forged to client clock instead of `serverTimestamp()` / `request.time` -> `PERMISSION_DENIED`.
7. **Orphaned Subcollection Write**: Creating `/workspaces/nonexistent/snapshots/snap1` without parent workspace -> `PERMISSION_DENIED`.
8. **Cross-Tenant Snapshot Hijack**: User B attempts to read or create snapshot inside User A's workspace -> `PERMISSION_DENIED`.
9. **Terminal State Mutation**: Updating an already `archived` `CompanyWorkspace` -> `PERMISSION_DENIED`.
10. **Snapshot Update Tampering**: Attempting `updateDoc` on immutable `CloudBackupSnapshot` -> `PERMISSION_DENIED`.
11. **Unscoped List Scraping**: Querying `/workspaces` without `where('ownerUid', '==', uid)` -> `PERMISSION_DENIED`.
12. **PII Cross-Read**: User B reading `/users/userA/private/profile` -> `PERMISSION_DENIED`.
