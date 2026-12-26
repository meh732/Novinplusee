import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import {
  AppSectionKey,
  AppUserPermissions,
  AppUserProfile,
  AppUserRole,
  AuditActionType,
  UserAuditLogEntry,
} from '../types/accounting';
import { getApiUrl } from '../utils/apiConfig';
import {
  getAuthHeaders,
  recordUserAuditEvent,
  setInMemoryAuthSession,
} from '../utils/authSessionStore';
import {
  clearRememberedMobileUsername,
  isMobileOrPwaMode,
  setRememberedMobileUsername,
} from '../utils/pwaEnv';

export type PermissionActionKey =
  | 'canCreate'
  | 'canEdit'
  | 'canDelete'
  | 'canApprovePayments'
  | 'canManageWarehouses'
  | 'canExportReports'
  | 'canManageUsers'
  | 'canManageBackupAndYearEnd';

interface AuthContextValue {
  isLoading: boolean;
  authError: string | null;
  hasUsers: boolean;
  userCount: number;
  currentUser: AppUserProfile | null;
  requiresLogin: boolean;
  refreshAuthStatus: () => Promise<void>;
  bootstrapAdmin: (payload: {
    username: string;
    fullName: string;
    password: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  login: (username: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  logout: () => Promise<void>;
  canAccessSection: (section: AppSectionKey) => boolean;
  hasPermission: (key: PermissionActionKey) => boolean;
  fetchUsers: () => Promise<{ ok: boolean; users: AppUserProfile[]; error?: string }>;
  createUser: (payload: {
    username: string;
    fullName: string;
    password: string;
    role: AppUserRole;
    permissions: AppUserPermissions;
    isActive: boolean;
    telegramChatId?: string;
    baleChatId?: string;
  }) => Promise<{ ok: boolean; user?: AppUserProfile; error?: string }>;
  updateUser: (
    id: string,
    payload: {
      fullName?: string;
      password?: string;
      role?: AppUserRole;
      permissions?: AppUserPermissions;
      isActive?: boolean;
      telegramChatId?: string;
      baleChatId?: string;
    }
  ) => Promise<{ ok: boolean; user?: AppUserProfile; error?: string }>;
  deleteUser: (id: string) => Promise<{ ok: boolean; error?: string }>;
  fetchAuditLogs: (filters?: {
    userId?: string;
    actionType?: string;
    module?: string;
    search?: string;
    limit?: number;
  }) => Promise<{ ok: boolean; logs: UserAuditLogEntry[]; error?: string }>;
  logActivity: (
    actionType: AuditActionType,
    module: AppSectionKey,
    entityLabel: string,
    details: string
  ) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [isLoading, setIsLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [hasUsers, setHasUsers] = useState(false);
  const [userCount, setUserCount] = useState(0);
  // Bearer token is intentionally kept strictly in React state memory (never localStorage/sessionStorage)
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const sessionTokenRef = useRef<string | null>(null);
  const [currentUser, setCurrentUser] = useState<AppUserProfile | null>(null);

  const syncMemorySession = useCallback(
    (token: string | null, user: AppUserProfile | null, hasUsersFlag: boolean) => {
      sessionTokenRef.current = token;
      setSessionToken(token);
      setCurrentUser(user);
      setHasUsers(hasUsersFlag);
      setInMemoryAuthSession(token, user, hasUsersFlag);
    },
    []
  );

  const refreshAuthStatus = useCallback(async () => {
    setIsLoading(true);
    setAuthError(null);
    const persistMobile = isMobileOrPwaMode();
    if (!persistMobile) {
      clearRememberedMobileUsername();
    }
    try {
      const statusPath = persistMobile ? '/api/auth/status?persist=1' : '/api/auth/status';
      const res = await fetch(getApiUrl(statusPath), {
        method: 'GET',
        headers: getAuthHeaders(),
        credentials: persistMobile ? 'include' : 'same-origin',
      });
      if (!res.ok) {
        setAuthError('پاسخ معتبری از سرور احراز هویت دریافت نشد. لطفاً دوباره تلاش کنید.');
        syncMemorySession(null, null, true);
        return;
      }
      const data = await res.json();
      const nextHasUsers = Boolean(data.hasUsers);
      setUserCount(Number(data.userCount || 0));
      if (!nextHasUsers) {
        syncMemorySession(null, null, false);
      } else if (data.user && data.token && persistMobile) {
        // Restored seamlessly from server-verified HttpOnly Mobile/PWA session cookie
        syncMemorySession(String(data.token), data.user, true);
      } else if (data.user && sessionTokenRef.current) {
        setHasUsers(true);
        setCurrentUser(data.user);
        setInMemoryAuthSession(sessionTokenRef.current, data.user, true);
      } else {
        syncMemorySession(null, null, true);
      }
    } catch {
      setAuthError('ارتباط با سرور برای بررسی ورود برقرار نشد. اتصال را بررسی و دوباره تلاش کنید.');
      syncMemorySession(null, null, hasUsers);
    } finally {
      setIsLoading(false);
    }
  }, [hasUsers, syncMemorySession]);

  useEffect(() => {
    void refreshAuthStatus();
    // Run once on startup; subsequent auth changes update state directly
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const bootstrapAdmin = async (payload: {
    username: string;
    fullName: string;
    password: string;
  }): Promise<{ ok: boolean; error?: string }> => {
    const persistMobile = isMobileOrPwaMode();
    try {
      const res = await fetch(getApiUrl('/api/auth/bootstrap-admin'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ ...payload, persistSession: persistMobile }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        return { ok: false, error: data.error || 'خطا در ایجاد حساب مدیر کل' };
      }
      if (persistMobile) {
        setRememberedMobileUsername(payload.username);
      } else {
        clearRememberedMobileUsername();
      }
      setUserCount(1);
      setAuthError(null);
      syncMemorySession(data.token, data.user, true);
      return { ok: true };
    } catch {
      return { ok: false, error: 'ارتباط با سرور برای ایجاد مدیر کل برقرار نشد.' };
    }
  };

  const login = async (
    username: string,
    password: string
  ): Promise<{ ok: boolean; error?: string }> => {
    const persistMobile = isMobileOrPwaMode();
    try {
      const res = await fetch(getApiUrl('/api/auth/login'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ username, password, persistSession: persistMobile }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        return { ok: false, error: data.error || 'نام کاربری یا رمز عبور نادرست است.' };
      }
      if (persistMobile) {
        setRememberedMobileUsername(username);
      } else {
        clearRememberedMobileUsername();
      }
      setAuthError(null);
      syncMemorySession(data.token, data.user, true);
      return { ok: true };
    } catch {
      return { ok: false, error: 'خطا در اتصال به سرور احراز هویت.' };
    }
  };

  const logout = async (): Promise<void> => {
    try {
      await fetch(getApiUrl('/api/auth/logout'), {
        method: 'POST',
        credentials: 'include',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
      });
    } catch {
      // ignore network error on logout
    }
    syncMemorySession(null, null, hasUsers);
  };

  const canAccessSection = useCallback(
    (section: AppSectionKey): boolean => {
      if (!currentUser) return false;
      if (currentUser.role === 'admin') return true;
      if (section === 'users_audit') {
        return Boolean(currentUser.permissions?.canManageUsers);
      }
      return Boolean(currentUser.permissions?.sections?.includes(section));
    },
    [currentUser]
  );

  const hasPermission = useCallback(
    (key: PermissionActionKey): boolean => {
      if (!currentUser) return false;
      if (currentUser.role === 'admin') return true;
      return Boolean(currentUser.permissions?.[key]);
    },
    [currentUser]
  );

  const fetchUsers = useCallback(async () => {
    try {
      const res = await fetch(getApiUrl('/api/users'), {
        method: 'GET',
        headers: getAuthHeaders(),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        return { ok: false, users: [], error: data.error || 'خطا در دریافت لیست کاربران' };
      }
      return { ok: true, users: data.users || [] };
    } catch {
      return { ok: false, users: [], error: 'خطا در اتصال به سرور' };
    }
  }, []);

  const createUser = useCallback(
    async (payload: {
      username: string;
      fullName: string;
      password: string;
      role: AppUserRole;
      permissions: AppUserPermissions;
      isActive: boolean;
      telegramChatId?: string;
      baleChatId?: string;
    }) => {
      try {
        const res = await fetch(getApiUrl('/api/users'), {
          method: 'POST',
          headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify(payload),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) {
          return { ok: false, error: data.error || 'خطا در ایجاد کاربر جدید' };
        }
        setUserCount((c) => c + 1);
        return { ok: true, user: data.user };
      } catch {
        return { ok: false, error: 'خطا در اتصال به سرور' };
      }
    },
    []
  );

  const updateUser = useCallback(
    async (
      id: string,
      payload: {
        fullName?: string;
        password?: string;
        role?: AppUserRole;
        permissions?: AppUserPermissions;
        isActive?: boolean;
        telegramChatId?: string;
        baleChatId?: string;
      }
    ) => {
      try {
        const res = await fetch(getApiUrl(`/api/users/${encodeURIComponent(id)}`), {
          method: 'PUT',
          headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify(payload),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) {
          return { ok: false, error: data.error || 'خطا در بروزرسانی کاربر' };
        }
        if (currentUser && data.user && currentUser.id === data.user.id) {
          setCurrentUser(data.user);
          setInMemoryAuthSession(sessionToken, data.user, true);
        }
        return { ok: true, user: data.user };
      } catch {
        return { ok: false, error: 'خطا در اتصال به سرور' };
      }
    },
    [currentUser, sessionToken]
  );

  const deleteUser = useCallback(async (id: string) => {
    try {
      const res = await fetch(getApiUrl(`/api/users/${encodeURIComponent(id)}`), {
        method: 'DELETE',
        headers: getAuthHeaders(),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        return { ok: false, error: data.error || 'خطا در حذف کاربر' };
      }
      setUserCount((c) => Math.max(0, c - 1));
      return { ok: true };
    } catch {
      return { ok: false, error: 'خطا در اتصال به سرور' };
    }
  }, []);

  const fetchAuditLogs = useCallback(
    async (filters?: {
      userId?: string;
      actionType?: string;
      module?: string;
      search?: string;
      limit?: number;
    }) => {
      try {
        const params = new URLSearchParams();
        if (filters?.userId) params.set('userId', filters.userId);
        if (filters?.actionType) params.set('actionType', filters.actionType);
        if (filters?.module) params.set('module', filters.module);
        if (filters?.search) params.set('search', filters.search);
        if (filters?.limit) params.set('limit', String(filters.limit));

        const res = await fetch(getApiUrl(`/api/audit-logs?${params.toString()}`), {
          method: 'GET',
          headers: getAuthHeaders(),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) {
          return { ok: false, logs: [], error: data.error || 'خطا در دریافت گزارش عملکرد' };
        }
        return { ok: true, logs: data.logs || [] };
      } catch {
        return { ok: false, logs: [], error: 'خطا در اتصال به سرور' };
      }
    },
    []
  );

  const logActivity = useCallback(
    async (
      actionType: AuditActionType,
      module: AppSectionKey,
      entityLabel: string,
      details: string
    ) => {
      await recordUserAuditEvent({ actionType, module, entityLabel, details });
    },
    []
  );

  // Login / initial admin setup is strictly MANDATORY — never bypass when !currentUser
  const requiresLogin = !currentUser;

  return (
    <AuthContext.Provider
      value={{
        isLoading,
        authError,
        hasUsers,
        userCount,
        currentUser,
        requiresLogin,
        refreshAuthStatus,
        bootstrapAdmin,
        login,
        logout,
        canAccessSection,
        hasPermission,
        fetchUsers,
        createUser,
        updateUser,
        deleteUser,
        fetchAuditLogs,
        logActivity,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = (): AuthContextValue => {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
};
