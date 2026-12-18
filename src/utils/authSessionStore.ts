import { AuditActionType, AppSectionKey, AppUserProfile } from '../types/accounting';
import { getApiUrl } from './apiConfig';
import { getCurrentShamsiDate } from './dateUtils';

/**
 * Strictly in-memory session store (never persisted to localStorage or sessionStorage).
 * Allows contexts and services to attach the active Bearer token to server requests
 * and dispatch server-verified audit logs without circular context dependencies.
 */
let activeToken: string | null = null;
let activeUser: AppUserProfile | null = null;
let hasConfiguredUsers = false;

export function setInMemoryAuthSession(
  token: string | null,
  user: AppUserProfile | null,
  hasUsersFlag?: boolean
): void {
  const tokenChanged = activeToken !== token;
  activeToken = token;
  activeUser = user;
  if (typeof hasUsersFlag === 'boolean') {
    hasConfiguredUsers = hasUsersFlag;
  }
  if (tokenChanged && typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('meh-auth-changed', {
        detail: { hasToken: Boolean(token) },
      })
    );
  }
}

export function getInMemoryAuthToken(): string | null {
  return activeToken;
}

export function getInMemoryCurrentUser(): AppUserProfile | null {
  return activeUser;
}

export function getInMemoryHasUsers(): boolean {
  return hasConfiguredUsers;
}

export function getAuthHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = { ...(extra || {}) };
  if (activeToken) {
    headers['Authorization'] = `Bearer ${activeToken}`;
  }
  return headers;
}

export function checkInMemoryPermission(
  key: 'canCreate' | 'canEdit' | 'canDelete' | 'canApprovePayments' | 'canManageWarehouses' | 'canExportReports' | 'canManageUsers' | 'canManageBackupAndYearEnd'
): boolean {
  if (!hasConfiguredUsers) return true;
  if (!activeUser) return false;
  if (activeUser.role === 'admin') return true;
  return Boolean(activeUser.permissions?.[key]);
}

export async function recordUserAuditEvent(params: {
  actionType: AuditActionType;
  module: AppSectionKey;
  entityLabel: string;
  details: string;
}): Promise<void> {
  try {
    const shamsiTime = new Date().toLocaleTimeString('fa-IR', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    await fetch(getApiUrl('/api/audit-logs'), {
      method: 'POST',
      headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        actionType: params.actionType,
        module: params.module,
        entityLabel: params.entityLabel,
        details: params.details,
        shamsiDate: getCurrentShamsiDate(),
        shamsiTime,
      }),
    });
  } catch {
    // Offline fallback: do not interrupt main accounting flow
  }
}
