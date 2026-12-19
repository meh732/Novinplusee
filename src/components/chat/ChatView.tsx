import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  MessageSquare,
  Users,
  UserPlus,
  Send,
  Paperclip,
  BarChart3,
  Eye,
  Trash2,
  ArrowRight,
  Search,
  X,
  FileText,
  FileSpreadsheet,
  Image as ImageIcon,
  Plus,
  Settings2,
  LogOut,
  Check,
  Loader2,
  Download,
} from 'lucide-react';
import { useAccounting } from '../../context/AccountingContext';
import { useAuth } from '../../context/AuthContext';
import { getApiUrl } from '../../utils/apiConfig';
import { getAuthHeaders } from '../../utils/authSessionStore';
import {
  buildChatReportAttachment,
  CHAT_REPORT_CATALOG,
  ChatAttachment,
  ChatFileAttachment,
  ChatMessage,
  ChatReportAttachment,
  ChatReportType,
  ChatThread,
  ChatUser,
  formatFileSize,
} from '../../utils/chatReportBuilder';
import { ChatAttachmentPreviewModal } from './ChatAttachmentPreviewModal';
import { toPersianDigits } from '../../utils/dateUtils';

interface ChatViewProps {
  onUnreadCountChange?: (count: number) => void;
}

const ALLOWED_ACCEPT =
  '.png,.jpg,.jpeg,.webp,.gif,.pdf,.csv,.txt,.json,.xlsx,.xls,image/png,image/jpeg,image/webp,image/gif,application/pdf,text/plain,text/csv,application/json,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel';

const EXTENSION_MIME_MAP: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  pdf: 'application/pdf',
  txt: 'text/plain',
  csv: 'text/csv',
  json: 'application/json',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  xls: 'application/vnd.ms-excel',
};

function inferSafeFileMime(fileName: string, rawType: string): string {
  const normalized = String(rawType || '').toLowerCase().trim();
  if (normalized === 'image/jpg') return 'image/jpeg';
  if (normalized && normalized !== 'application/octet-stream') {
    return normalized;
  }
  const ext = String(fileName || '').split('.').pop()?.toLowerCase().trim() || '';
  return EXTENSION_MIME_MAP[ext] || normalized || 'application/octet-stream';
}

const ROLE_LABELS: Record<string, string> = {
  admin: 'مدیر کل',
  manager: 'مدیر',
  accountant: 'حسابدار',
  warehouse: 'انباردار',
  cashier: 'صندوقدار',
  viewer: 'بازبین',
};

function formatMessageTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString('fa-IR', {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export const ChatView: React.FC<ChatViewProps> = ({ onUnreadCountChange }) => {
  const accounting = useAccounting();
  const { currentUser } = useAuth();

  const [threads, setThreads] = useState<ChatThread[]>([]);
  const [directory, setDirectory] = useState<ChatUser[]>([]);
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadingThreads, setLoadingThreads] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [mobileShowThread, setMobileShowThread] = useState(false);
  const [threadSearch, setThreadSearch] = useState('');
  const [composerText, setComposerText] = useState('');
  const [sending, setSending] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  // Modals
  const [showNewDirectModal, setShowNewDirectModal] = useState(false);
  const [showNewGroupModal, setShowNewGroupModal] = useState(false);
  const [showGroupManageModal, setShowGroupManageModal] = useState(false);
  const [showReportPickerModal, setShowReportPickerModal] = useState(false);
  const [previewAttachment, setPreviewAttachment] = useState<ChatAttachment>(null);

  // Group form
  const [groupTitle, setGroupTitle] = useState('');
  const [groupMemberIds, setGroupMemberIds] = useState<string[]>([]);
  const [manageGroupTitle, setManageGroupTitle] = useState('');
  const [manageAddUserIds, setManageAddUserIds] = useState<string[]>([]);

  // Report picker state
  const [selectedReportType, setSelectedReportType] = useState<ChatReportType>('debtors_creditors');
  const [reportEntityId, setReportEntityId] = useState<string>('');
  const [reportHidePrices, setReportHidePrices] = useState(false);
  const [reportNote, setReportNote] = useState('');
  const [reportTargetThreadId, setReportTargetThreadId] = useState<string>('');

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const selectedThreadIdRef = useRef<string | null>(null);
  selectedThreadIdRef.current = selectedThreadId;

  const selectedThread = useMemo(
    () => threads.find((t) => t.id === selectedThreadId) || null,
    [threads, selectedThreadId]
  );

  const showError = (msg: string) => {
    setErrorBanner(msg);
    setTimeout(() => setErrorBanner(null), 5000);
  };

  const fetchThreads = useCallback(async () => {
    try {
      const res = await fetch(getApiUrl('/api/chat/threads'), {
        headers: getAuthHeaders(),
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data.ok && Array.isArray(data.threads)) {
        setThreads(data.threads);
        const totalUnread = data.threads.reduce(
          (s: number, t: ChatThread) => s + (t.unreadCount || 0),
          0
        );
        onUnreadCountChange?.(totalUnread);
      }
    } catch {
      // silent
    } finally {
      setLoadingThreads(false);
    }
  }, [onUnreadCountChange]);

  const fetchDirectory = useCallback(async () => {
    try {
      const res = await fetch(getApiUrl('/api/chat/users'), {
        headers: getAuthHeaders(),
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data.ok && Array.isArray(data.users)) {
        setDirectory(data.users);
      }
    } catch {
      // silent
    }
  }, []);

  const markThreadRead = useCallback(async (threadId: string) => {
    try {
      await fetch(getApiUrl(`/api/chat/threads/${encodeURIComponent(threadId)}/read`), {
        method: 'POST',
        headers: getAuthHeaders(),
      });
      setThreads((prev) => {
        const next = prev.map((t) => (t.id === threadId ? { ...t, unreadCount: 0 } : t));
        onUnreadCountChange?.(next.reduce((s, t) => s + (t.unreadCount || 0), 0));
        return next;
      });
    } catch {
      // silent
    }
  }, [onUnreadCountChange]);

  const fetchMessages = useCallback(
    async (threadId: string, scrollBottom = true) => {
      setLoadingMessages(true);
      try {
        const res = await fetch(
          getApiUrl(`/api/chat/threads/${encodeURIComponent(threadId)}/messages`),
          { headers: getAuthHeaders() }
        );
        const data = await res.json();
        if (!res.ok || !data.ok) {
          showError(data?.error || 'خطا در دریافت پیام‌ها');
          return;
        }
        setMessages(data.messages || []);
        void markThreadRead(threadId);
        if (scrollBottom) {
          setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
        }
      } catch {
        showError('عدم دسترسی به سرور گفتگو.');
      } finally {
        setLoadingMessages(false);
      }
    },
    [markThreadRead]
  );

  useEffect(() => {
    void fetchThreads();
    void fetchDirectory();

    // Check if another screen (e.g. DispatchOrdersView) handed off a report to share
    try {
      const pending = sessionStorage.getItem('meh_pending_chat_report');
      if (pending) {
        sessionStorage.removeItem('meh_pending_chat_report');
        const parsed = JSON.parse(pending);
        if (parsed?.type) {
          setSelectedReportType(parsed.type as ChatReportType);
          setReportEntityId(parsed.entityId || '');
          setReportHidePrices(Boolean(parsed.hidePrices));
          setShowReportPickerModal(true);
        }
      }
    } catch {
      // ignore
    }
  }, [fetchThreads, fetchDirectory]);

  // Listen to targeted real-time SSE chat events from AccountingContext
  useEffect(() => {
    const onChatEvent = (evt: Event) => {
      const detail = (evt as CustomEvent).detail;
      if (!detail) return;
      if (detail.type === 'new_message' && detail.threadId) {
        if (detail.threadId === selectedThreadIdRef.current) {
          if (detail.message?.attachment?.requiresFetch) {
            void fetchMessages(detail.threadId, true);
          } else if (detail.message) {
            setMessages((prev) =>
              prev.some((m) => m.id === detail.message.id) ? prev : [...prev, detail.message]
            );
            void markThreadRead(detail.threadId);
            setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 40);
          }
        }
        void fetchThreads();
      } else if (detail.type === 'message_deleted') {
        if (detail.threadId === selectedThreadIdRef.current) {
          setMessages((prev) => prev.filter((m) => m.id !== detail.messageId));
        }
        void fetchThreads();
      } else if (detail.type === 'thread_updated' || detail.type === 'thread_deleted') {
        void fetchThreads();
        if (detail.type === 'thread_deleted' && detail.threadId === selectedThreadIdRef.current) {
          setSelectedThreadId(null);
          setMessages([]);
          setMobileShowThread(false);
        }
      }
    };

    window.addEventListener('meh:chat-event', onChatEvent);
    const poll = setInterval(() => {
      void fetchThreads();
    }, 20000);
    return () => {
      window.removeEventListener('meh:chat-event', onChatEvent);
      clearInterval(poll);
    };
  }, [fetchThreads, fetchMessages, markThreadRead]);

  // Select default thread on desktop when loaded
  useEffect(() => {
    if (!selectedThreadId && threads.length > 0 && window.innerWidth >= 1024) {
      setSelectedThreadId(threads[0].id);
      void fetchMessages(threads[0].id, false);
    }
  }, [threads, selectedThreadId, fetchMessages]);

  const handleOpenThread = (threadId: string) => {
    setSelectedThreadId(threadId);
    setMobileShowThread(true);
    void fetchMessages(threadId, true);
  };

  const handleStartDirect = async (targetUserId: string) => {
    try {
      const res = await fetch(getApiUrl('/api/chat/threads/direct'), {
        method: 'POST',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ targetUserId }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showError(data?.error || 'خطا در شروع گفتگوی مستقیم');
        return;
      }
      setShowNewDirectModal(false);
      await fetchThreads();
      handleOpenThread(data.thread.id);
    } catch {
      showError('خطا در ارتباط با سرور.');
    }
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!groupTitle.trim() || groupMemberIds.length === 0) {
      showError('نام گروه و حداقل یک عضو را انتخاب کنید.');
      return;
    }
    try {
      const res = await fetch(getApiUrl('/api/chat/threads/group'), {
        method: 'POST',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ title: groupTitle.trim(), memberIds: groupMemberIds }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showError(data?.error || 'خطا در ایجاد گروه');
        return;
      }
      setGroupTitle('');
      setGroupMemberIds([]);
      setShowNewGroupModal(false);
      await fetchThreads();
      handleOpenThread(data.thread.id);
    } catch {
      showError('خطا در ایجاد گروه.');
    }
  };

  const handleSendText = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedThreadId || !composerText.trim() || sending) return;
    setSending(true);
    try {
      const res = await fetch(
        getApiUrl(`/api/chat/threads/${encodeURIComponent(selectedThreadId)}/messages`),
        {
          method: 'POST',
          headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ kind: 'text', body: composerText.trim() }),
        }
      );
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showError(data?.error || 'خطا در ارسال پیام');
        return;
      }
      setComposerText('');
      setMessages((prev) => (prev.some((m) => m.id === data.message.id) ? prev : [...prev, data.message]));
      setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 40);
      void fetchThreads();
    } catch {
      showError('خطا در ارسال پیام.');
    } finally {
      setSending(false);
    }
  };

  const handleFilePicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0];
    e.target.value = '';
    if (!picked || !selectedThreadId) return;
    if (picked.size > 3 * 1024 * 1024) {
      showError('حجم فایل نباید بیشتر از ۳ مگابایت باشد.');
      return;
    }
    const resolvedMime = inferSafeFileMime(picked.name, picked.type);
    const reader = new FileReader();
    reader.onload = async () => {
      const rawDataUrl = String(reader.result || '');
      const commaIdx = rawDataUrl.indexOf(',');
      if (!rawDataUrl || commaIdx === -1) return;
      const base64Part = rawDataUrl.slice(commaIdx + 1);
      const dataUrl = `data:${resolvedMime};base64,${base64Part}`;
      setSending(true);
      try {
        const res = await fetch(
          getApiUrl(`/api/chat/threads/${encodeURIComponent(selectedThreadId)}/messages`),
          {
            method: 'POST',
            headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({
              kind: 'file',
              body: composerText.trim(),
              attachment: {
                attachmentType: 'file',
                fileName: picked.name,
                mimeType: resolvedMime,
                sizeBytes: picked.size,
                dataUrl,
              },
            }),
          }
        );
        const data = await res.json();
        if (!res.ok || !data.ok) {
          showError(data?.error || 'ارسال فایل ناموفق بود.');
          return;
        }
        setComposerText('');
        setMessages((prev) =>
          prev.some((m) => m.id === data.message.id) ? prev : [...prev, data.message]
        );
        setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 40);
        void fetchThreads();
      } catch {
        showError('خطا در آپلود فایل.');
      } finally {
        setSending(false);
      }
    };
    reader.readAsDataURL(picked);
  };

  const liveReportPreview = useMemo(() => {
    return buildChatReportAttachment(selectedReportType, accounting, {
      entityId: reportEntityId || undefined,
      hidePrices: reportHidePrices,
    });
  }, [selectedReportType, reportEntityId, reportHidePrices, accounting]);

  const effectiveReportThreadId =
    (reportTargetThreadId && threads.some((t) => t.id === reportTargetThreadId)
      ? reportTargetThreadId
      : null) ||
    selectedThreadId ||
    threads[0]?.id ||
    null;

  const handleSendReport = async () => {
    const targetThreadId = effectiveReportThreadId;
    if (!targetThreadId) {
      showError('ابتدا یک گفتگوی مستقیم یا گروه ایجاد و انتخاب کنید.');
      return;
    }
    if (!liveReportPreview) {
      showError('داده‌ای برای ساخت این گزارش موجود نیست.');
      return;
    }
    setSending(true);
    try {
      const res = await fetch(
        getApiUrl(`/api/chat/threads/${encodeURIComponent(targetThreadId)}/messages`),
        {
          method: 'POST',
          headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({
            kind: 'report',
            body: reportNote.trim() || `ارسال ${liveReportPreview.title}`,
            attachment: liveReportPreview,
          }),
        }
      );
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showError(data?.error || 'خطا در ارسال گزارش');
        return;
      }
      setReportNote('');
      setReportTargetThreadId('');
      setShowReportPickerModal(false);
      if (targetThreadId !== selectedThreadId) {
        setSelectedThreadId(targetThreadId);
        setMobileShowThread(true);
        void fetchMessages(targetThreadId, false);
      } else {
        setMobileShowThread(true);
        setMessages((prev) =>
          prev.some((m) => m.id === data.message.id) ? prev : [...prev, data.message]
        );
      }
      setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 40);
      void fetchThreads();
    } catch {
      showError('خطا در ارسال گزارش.');
    } finally {
      setSending(false);
    }
  };

  const handleDeleteMessage = async (msgId: string) => {
    try {
      const res = await fetch(getApiUrl(`/api/chat/messages/${encodeURIComponent(msgId)}`), {
        method: 'DELETE',
        headers: getAuthHeaders(),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.ok === false) {
        showError(data?.error || 'امکان حذف این پیام وجود ندارد.');
        return;
      }
      setMessages((prev) => prev.filter((m) => m.id !== msgId));
      void fetchThreads();
    } catch {
      showError('خطا در حذف پیام.');
    }
  };

  const handleUpdateGroup = async () => {
    if (!selectedThread) return;
    try {
      if (manageGroupTitle.trim().length >= 2 && manageGroupTitle.trim() !== selectedThread.title) {
        const res = await fetch(
          getApiUrl(`/api/chat/threads/${encodeURIComponent(selectedThread.id)}`),
          {
            method: 'PUT',
            headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({ title: manageGroupTitle.trim() }),
          }
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.ok) {
          showError(data?.error || 'به‌روزرسانی عنوان گروه ناموفق بود.');
          return;
        }
      }
      if (manageAddUserIds.length > 0) {
        const res = await fetch(
          getApiUrl(`/api/chat/threads/${encodeURIComponent(selectedThread.id)}/members`),
          {
            method: 'POST',
            headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({ memberIds: manageAddUserIds }),
          }
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.ok) {
          showError(data?.error || 'افزودن عضو جدید به گروه ناموفق بود.');
          return;
        }
      }
      setManageAddUserIds([]);
      setShowGroupManageModal(false);
      void fetchThreads();
      void fetchMessages(selectedThread.id, false);
    } catch {
      showError('خطا در ذخیره تغییرات گروه.');
    }
  };

  const handleLeaveOrRemoveMember = async (targetUserId: string) => {
    if (!selectedThread) return;
    try {
      const res = await fetch(
        getApiUrl(
          `/api/chat/threads/${encodeURIComponent(selectedThread.id)}/members/${encodeURIComponent(
            targetUserId
          )}`
        ),
        { method: 'DELETE', headers: getAuthHeaders() }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        showError(data?.error || 'خطا در حذف یا خروج عضو از گروه.');
        return;
      }
      if (targetUserId === currentUser?.id) {
        setShowGroupManageModal(false);
        setSelectedThreadId(null);
        setMessages([]);
        setMobileShowThread(false);
      }
      void fetchThreads();
    } catch {
      showError('خطا در ارتباط با سرور هنگام تغییر اعضای گروه.');
    }
  };

  const handleDeleteGroup = async () => {
    if (!selectedThread) return;
    try {
      const res = await fetch(
        getApiUrl(`/api/chat/threads/${encodeURIComponent(selectedThread.id)}`),
        {
          method: 'DELETE',
          headers: getAuthHeaders(),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        showError(data?.error || 'حذف گروه ناموفق بود.');
        return;
      }
      setShowGroupManageModal(false);
      setSelectedThreadId(null);
      setMessages([]);
      setMobileShowThread(false);
      void fetchThreads();
    } catch {
      showError('خطا در حذف گروه.');
    }
  };

  const filteredThreads = useMemo(() => {
    const q = threadSearch.trim().toLowerCase();
    if (!q) return threads;
    return threads.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        (t.lastMessage?.previewText || '').toLowerCase().includes(q)
    );
  }, [threads, threadSearch]);

  const otherUsers = useMemo(
    () => directory.filter((u) => !u.isSelf && u.id !== currentUser?.id),
    [directory, currentUser]
  );

  const activeCatalogMeta = CHAT_REPORT_CATALOG.find((c) => c.id === selectedReportType);

  const renderInlineAttachment = (msg: ChatMessage) => {
    const att = msg.attachment;
    if (!att) return null;

    if (att.attachmentType === 'report') {
      const rpt = att as ChatReportAttachment;
      return (
        <div className="mt-2 rounded-xl bg-white border border-[#E5E5DF] text-[#171717] p-3 space-y-2 min-w-[230px] max-w-[340px]">
          <div className="flex items-start gap-2">
            <div className="w-8 h-8 rounded-lg bg-[#ECF5F3] border border-[#C6E2DC] text-[#0F5C52] flex items-center justify-center shrink-0">
              <FileSpreadsheet className="w-4 h-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="font-bold text-xs text-[#171717] truncate">{rpt.title}</div>
              <div className="text-[10px] text-[#5C5C57] truncate">
                {rpt.shamsiDate || ''} • {toPersianDigits(rpt.rows.length)} ردیف
              </div>
            </div>
          </div>

          {rpt.summaryCards && rpt.summaryCards.length > 0 && (
            <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-[#EFEFEA]">
              {rpt.summaryCards.slice(0, 2).map((sc, i) => (
                <div key={i} className="bg-[#FBFBF9] rounded-md px-2 py-1">
                  <div className="text-[9.5px] text-[#5C5C57] truncate">{sc.label}</div>
                  <div className="text-[10.5px] font-bold font-mono tabular-nums text-[#0F5C52] truncate">
                    {sc.value}
                  </div>
                </div>
              ))}
            </div>
          )}

          <button
            type="button"
            onClick={() => setPreviewAttachment(rpt)}
            className="w-full py-1.5 bg-[#ECF5F3] hover:bg-[#DCECE8] text-[#0F5C52] border border-[#C6E2DC] rounded-lg text-[11px] font-semibold flex items-center justify-center gap-1.5 transition"
          >
            <Eye className="w-3.5 h-3.5" />
            <span>پیش‌نمایش گزارش / چاپ / اکسل</span>
          </button>
        </div>
      );
    }

    const file = att as ChatFileAttachment;
    const isImg = file.mimeType.startsWith('image/');
    return (
      <div className="mt-2 rounded-xl bg-white border border-[#E5E5DF] text-[#171717] p-2.5 space-y-2 min-w-[210px] max-w-[300px]">
        {isImg && file.dataUrl && (
          <button
            type="button"
            onClick={() => setPreviewAttachment(file)}
            className="block w-full overflow-hidden rounded-lg border border-[#EFEFEA]"
          >
            <img
              src={file.dataUrl}
              alt={file.fileName}
              className="w-full max-h-48 object-cover"
            />
          </button>
        )}
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-[#F7F7F5] border border-[#E5E5DF] text-[#5C5C57] flex items-center justify-center shrink-0">
            {isImg ? <ImageIcon className="w-4 h-4" /> : <FileText className="w-4 h-4" />}
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-semibold truncate">{file.fileName}</div>
            <div className="text-[10px] text-[#8A8A82]">{formatFileSize(file.sizeBytes)}</div>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={async () => {
              if (file.requiresFetch && selectedThreadId) {
                await fetchMessages(selectedThreadId, false);
                return;
              }
              setPreviewAttachment(file);
            }}
            className="flex-1 py-1.5 bg-[#ECF5F3] hover:bg-[#DCECE8] text-[#0F5C52] rounded-lg text-[11px] font-semibold flex items-center justify-center gap-1 transition"
          >
            <Eye className="w-3.5 h-3.5" />
            <span>{file.requiresFetch ? 'بارگذاری فایل' : 'پیش‌نمایش فایل'}</span>
          </button>
          {file.dataUrl && (
            <a
              href={file.dataUrl}
              download={file.fileName}
              className="p-1.5 bg-[#F7F7F5] hover:bg-[#EFEFEA] text-[#171717] rounded-lg border border-[#E5E5DF]"
              title="دانلود"
            >
              <Download className="w-3.5 h-3.5" />
            </a>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-3 h-[calc(100dvh-132px)] sm:h-[calc(100dvh-108px)] flex flex-col">
      {errorBanner && (
        <div className="px-3.5 py-2.5 bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] rounded-xl text-xs font-semibold flex items-center justify-between shrink-0">
          <span>{errorBanner}</span>
          <button type="button" onClick={() => setErrorBanner(null)}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <div className="flex-1 min-h-0 bg-white rounded-xl border border-[#E5E5DF] grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
        {/* LEFT PANE: Threads List */}
        <div
          className={`lg:col-span-4 border-l border-[#EFEFEA] flex flex-col min-h-0 ${
            mobileShowThread ? 'hidden lg:flex' : 'flex'
          }`}
        >
          <div className="p-3 border-b border-[#EFEFEA] bg-[#FBFBF9] space-y-2.5 shrink-0">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-[#0F5C52]" />
                <h2 className="text-sm font-bold text-[#171717]">گفتگوی داخلی</h2>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setShowNewDirectModal(true)}
                  className="px-2.5 py-1 bg-white hover:bg-[#F2F2EE] text-[#171717] border border-[#E5E5DF] rounded-lg text-[11px] font-semibold flex items-center gap-1 transition"
                  title="گفتگوی مستقیم جدید (پی وی)"
                >
                  <UserPlus className="w-3.5 h-3.5 text-[#0F5C52]" />
                  <span>پی وی</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setGroupTitle('');
                    setGroupMemberIds([]);
                    setShowNewGroupModal(true);
                  }}
                  className="px-2.5 py-1 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-lg text-[11px] font-semibold flex items-center gap-1 transition"
                  title="ایجاد گروه جدید"
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>گروه</span>
                </button>
              </div>
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#8A8A82] absolute right-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={threadSearch}
                onChange={(e) => setThreadSearch(e.target.value)}
                placeholder="جستجوی گفتگو یا گروه..."
                className="w-full pr-8 pl-3 py-1.5 text-xs bg-white border border-[#E5E5DF] rounded-lg outline-hidden focus:border-[#0F5C52]"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-[#EFEFEA]">
            {loadingThreads ? (
              <div className="p-8 text-center text-xs text-[#8A8A82] flex items-center justify-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>در حال بارگذاری گفتگوها...</span>
              </div>
            ) : filteredThreads.length === 0 ? (
              <div className="p-8 text-center space-y-2 text-xs text-[#8A8A82]">
                <MessageSquare className="w-8 h-8 mx-auto text-[#C4C4BC]" />
                <p>هنوز گفتگویی شروع نکرده‌اید.</p>
                <p className="text-[11px]">
                  فقط کاربران تعریف‌شده در سامانه به این بخش دسترسی دارند.
                </p>
              </div>
            ) : (
              filteredThreads.map((th) => {
                const isSelected = th.id === selectedThreadId;
                return (
                  <button
                    key={th.id}
                    type="button"
                    onClick={() => handleOpenThread(th.id)}
                    className={`w-full text-right p-3 flex items-start gap-2.5 transition ${
                      isSelected ? 'bg-[#ECF5F3]' : 'hover:bg-[#FBFBF9]'
                    }`}
                  >
                    <div
                      className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 font-bold text-xs ${
                        th.kind === 'group'
                          ? 'bg-[#0F5C52] text-white'
                          : 'bg-[#EFEFEA] text-[#171717]'
                      }`}
                    >
                      {th.kind === 'group' ? (
                        <Users className="w-4 h-4" />
                      ) : (
                        th.title.slice(0, 1)
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-bold text-xs text-[#171717] truncate">
                          {th.title}
                        </span>
                        {th.lastMessage && (
                          <span className="text-[10px] text-[#8A8A82] font-mono shrink-0">
                            {formatMessageTime(th.lastMessage.createdAt)}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center justify-between gap-2 mt-0.5">
                        <span className="text-[11px] text-[#5C5C57] truncate">
                          {th.lastMessage
                            ? th.lastMessage.previewText
                            : th.kind === 'group'
                            ? `${toPersianDigits(th.memberCount)} عضو`
                            : 'شروع گفتگو'}
                        </span>
                        {th.unreadCount > 0 && (
                          <span className="px-1.5 py-0.5 rounded-full bg-[#0F5C52] text-white text-[10px] font-bold font-mono min-w-[18px] text-center shrink-0">
                            {toPersianDigits(th.unreadCount)}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* RIGHT PANE: Active Conversation */}
        <div
          className={`lg:col-span-8 flex flex-col min-h-0 bg-[#F7F7F5] ${
            !mobileShowThread ? 'hidden lg:flex' : 'flex'
          }`}
        >
          {!selectedThread ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-[#ECF5F3] text-[#0F5C52] flex items-center justify-center">
                <MessageSquare className="w-6 h-6" />
              </div>
              <div className="font-bold text-sm text-[#171717]">
                گفتگوی امن داخلی کاربران سامانه
              </div>
              <p className="text-xs text-[#5C5C57] max-w-sm leading-relaxed">
                یک گفتگوی مستقیم (پی وی) یا گروه ایجاد کنید و تمام گزارش‌های مالی، صورتحساب‌ها، حواله‌های فروش و فایل‌ها را همراه با پیش‌نمایش امن ارسال نمایید.
              </p>
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowNewDirectModal(true)}
                  className="px-3.5 py-2 bg-white border border-[#E5E5DF] rounded-xl text-xs font-semibold text-[#171717] hover:bg-[#F2F2EE]"
                >
                  شروع پی وی جدید
                </button>
                <button
                  type="button"
                  onClick={() => setShowNewGroupModal(true)}
                  className="px-3.5 py-2 bg-[#0F5C52] text-white rounded-xl text-xs font-semibold hover:bg-[#0B463E]"
                >
                  ایجاد گروه
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Thread Header */}
              <div className="px-3.5 py-2.5 bg-white border-b border-[#EFEFEA] flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => setMobileShowThread(false)}
                    className="lg:hidden p-1.5 text-[#5C5C57] hover:bg-[#F2F2EE] rounded-lg"
                  >
                    <ArrowRight className="w-4 h-4" />
                  </button>
                  <div
                    className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 text-xs font-bold ${
                      selectedThread.kind === 'group'
                        ? 'bg-[#0F5C52] text-white'
                        : 'bg-[#EFEFEA] text-[#171717]'
                    }`}
                  >
                    {selectedThread.kind === 'group' ? (
                      <Users className="w-4 h-4" />
                    ) : (
                      selectedThread.title.slice(0, 1)
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="font-bold text-xs sm:text-sm text-[#171717] truncate">
                      {selectedThread.title}
                    </div>
                    <div className="text-[10.5px] text-[#5C5C57] truncate">
                      {selectedThread.kind === 'group'
                        ? `${toPersianDigits(selectedThread.memberCount)} عضو: ${selectedThread.members
                            .map((m) => m.fullName)
                            .join('، ')}`
                        : selectedThread.peerUser
                        ? `${ROLE_LABELS[selectedThread.peerUser.userRole] || 'کاربر'} • @${selectedThread.peerUser.username}`
                        : 'گفتگوی مستقیم'}
                    </div>
                  </div>
                </div>

                {selectedThread.kind === 'group' && (
                  <button
                    type="button"
                    onClick={() => {
                      setManageGroupTitle(selectedThread.title);
                      setManageAddUserIds([]);
                      setShowGroupManageModal(true);
                    }}
                    className="px-2.5 py-1.5 bg-[#FBFBF9] hover:bg-[#EFEFEA] text-[#171717] border border-[#E5E5DF] rounded-lg text-[11px] font-semibold flex items-center gap-1 shrink-0"
                  >
                    <Settings2 className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">مدیریت گروه</span>
                  </button>
                )}
              </div>

              {/* Messages Feed */}
              <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-2.5">
                {loadingMessages ? (
                  <div className="py-12 text-center text-xs text-[#8A8A82]">
                    در حال بارگذاری پیام‌ها...
                  </div>
                ) : messages.length === 0 ? (
                  <div className="py-12 text-center text-xs text-[#8A8A82]">
                    پیامی ثبت نشده است. اولین پیام یا گزارش مالی را ارسال کنید.
                  </div>
                ) : (
                  messages.map((msg) => {
                    if (msg.kind === 'system') {
                      return (
                        <div key={msg.id} className="text-center py-1">
                          <span className="inline-block px-3 py-1 rounded-full bg-[#EFEFEA] text-[#5C5C57] text-[10.5px]">
                            {msg.body}
                          </span>
                        </div>
                      );
                    }
                    const isMine = msg.senderId === currentUser?.id;
                    const canDelete = isMine || currentUser?.role === 'admin';
                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${isMine ? 'items-start' : 'items-end'}`}
                      >
                        <div
                          className={`group relative rounded-2xl px-3.5 py-2.5 max-w-[92%] sm:max-w-[78%] shadow-2xs border ${
                            isMine
                              ? 'bg-[#0F5C52] text-white border-[#0B463E]'
                              : 'bg-white text-[#171717] border-[#E5E5DF]'
                          }`}
                        >
                          {!isMine && selectedThread.kind === 'group' && (
                            <div className="text-[10px] font-bold text-[#0F5C52] mb-0.5">
                              {msg.senderName}
                            </div>
                          )}
                          {msg.body && (
                            <div className="text-xs whitespace-pre-wrap break-words leading-relaxed">
                              {msg.body}
                            </div>
                          )}
                          {renderInlineAttachment(msg)}
                          <div
                            className={`flex items-center justify-between gap-3 mt-1.5 text-[9.5px] ${
                              isMine ? 'text-white/75' : 'text-[#8A8A82]'
                            }`}
                          >
                            <span className="font-mono">{formatMessageTime(msg.createdAt)}</span>
                            {canDelete && (
                              <button
                                type="button"
                                onClick={() => handleDeleteMessage(msg.id)}
                                className={`opacity-70 hover:opacity-100 transition ${
                                  isMine ? 'text-white/80 hover:text-white' : 'text-[#8A8A82] hover:text-[#B91C1C]'
                                }`}
                                title="حذف پیام"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Composer */}
              <form
                onSubmit={handleSendText}
                className="p-2.5 sm:p-3 bg-white border-t border-[#EFEFEA] flex items-center gap-1.5 sm:gap-2 shrink-0"
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept={ALLOWED_ACCEPT}
                  onChange={handleFilePicked}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => setShowReportPickerModal(true)}
                  className="p-2 sm:px-3 sm:py-2 bg-[#ECF5F3] hover:bg-[#DCECE8] text-[#0F5C52] border border-[#C6E2DC] rounded-xl text-xs font-semibold flex items-center gap-1.5 shrink-0 transition"
                  title="ارسال گزارش مالی یا انبار"
                >
                  <BarChart3 className="w-4 h-4" />
                  <span className="hidden sm:inline">ارسال گزارش</span>
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="p-2 bg-[#FBFBF9] hover:bg-[#EFEFEA] text-[#5C5C57] border border-[#E5E5DF] rounded-xl shrink-0 transition"
                  title="پیوست فایل (تصویر، PDF، اکسل، CSV، TXT)"
                >
                  <Paperclip className="w-4 h-4" />
                </button>
                <input
                  type="text"
                  value={composerText}
                  onChange={(e) => setComposerText(e.target.value)}
                  placeholder="پیام خود را بنویسید..."
                  className="flex-1 min-w-0 px-3 py-2 bg-[#F7F7F5] focus:bg-white border border-[#E5E5DF] focus:border-[#0F5C52] rounded-xl text-xs outline-hidden"
                />
                <button
                  type="submit"
                  disabled={sending || !composerText.trim()}
                  className="p-2.5 bg-[#0F5C52] hover:bg-[#0B463E] disabled:opacity-40 text-white rounded-xl shrink-0 transition"
                  title="ارسال پیام"
                >
                  {sending ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Send className="w-4 h-4" />
                  )}
                </button>
              </form>
            </>
          )}
        </div>
      </div>

      {/* NEW DIRECT (PV) MODAL */}
      {showNewDirectModal && (
        <div className="fixed inset-0 bg-[#171717]/45 backdrop-blur-[2px] flex items-center justify-center p-3 z-50">
          <div className="bg-white rounded-2xl border border-[#E5E5DF] shadow-2xl w-full max-w-md overflow-hidden">
            <div className="px-4 py-3 border-b border-[#EFEFEA] bg-[#FBFBF9] flex items-center justify-between">
              <h3 className="font-bold text-sm text-[#171717]">شروع گفتگوی مستقیم (پی وی)</h3>
              <button type="button" onClick={() => setShowNewDirectModal(false)}>
                <X className="w-4 h-4 text-[#5C5C57]" />
              </button>
            </div>
            <div className="p-3 max-h-[60dvh] overflow-y-auto divide-y divide-[#EFEFEA]">
              {otherUsers.length === 0 ? (
                <div className="p-6 text-center text-xs text-[#8A8A82]">
                  هنوز کاربر دیگری در بخش «کاربران و عملکرد» تعریف نشده است.
                </div>
              ) : (
                otherUsers.map((u) => (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => handleStartDirect(u.id)}
                    className="w-full py-2.5 px-2 flex items-center justify-between hover:bg-[#FBFBF9] rounded-lg text-right"
                  >
                    <div>
                      <div className="text-xs font-bold text-[#171717]">{u.fullName}</div>
                      <div className="text-[11px] text-[#5C5C57]">
                        {ROLE_LABELS[u.role] || u.role} • @{u.username}
                      </div>
                    </div>
                    <MessageSquare className="w-4 h-4 text-[#0F5C52]" />
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* NEW GROUP MODAL */}
      {showNewGroupModal && (
        <div className="fixed inset-0 bg-[#171717]/45 backdrop-blur-[2px] flex items-center justify-center p-3 z-50">
          <form
            onSubmit={handleCreateGroup}
            className="bg-white rounded-2xl border border-[#E5E5DF] shadow-2xl w-full max-w-md overflow-hidden"
          >
            <div className="px-4 py-3 border-b border-[#EFEFEA] bg-[#FBFBF9] flex items-center justify-between">
              <h3 className="font-bold text-sm text-[#171717]">ایجاد گروه جدید</h3>
              <button type="button" onClick={() => setShowNewGroupModal(false)}>
                <X className="w-4 h-4 text-[#5C5C57]" />
              </button>
            </div>
            <div className="p-4 space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-[#171717] mb-1">نام گروه *</label>
                <input
                  type="text"
                  required
                  value={groupTitle}
                  onChange={(e) => setGroupTitle(e.target.value)}
                  placeholder="مثلاً: تیم فروش و انبار"
                  className="w-full px-3 py-2 bg-[#F7F7F5] border border-[#E5E5DF] rounded-lg outline-hidden focus:border-[#0F5C52]"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#171717] mb-1.5">انتخاب اعضای گروه</label>
                <div className="max-h-52 overflow-y-auto border border-[#EFEFEA] rounded-xl divide-y divide-[#EFEFEA]">
                  {otherUsers.length === 0 ? (
                    <div className="p-4 text-center text-[#8A8A82]">
                      کاربر فعالی برای افزودن به گروه یافت نشد.
                    </div>
                  ) : (
                    otherUsers.map((u) => {
                      const checked = groupMemberIds.includes(u.id);
                      return (
                        <button
                          key={u.id}
                          type="button"
                          onClick={() =>
                            setGroupMemberIds((prev) =>
                              checked ? prev.filter((id) => id !== u.id) : [...prev, u.id]
                            )
                          }
                          className={`w-full px-3 py-2 flex items-center justify-between text-right transition ${
                            checked ? 'bg-[#ECF5F3]' : 'hover:bg-[#FBFBF9]'
                          }`}
                        >
                          <div>
                            <div className="font-semibold text-[#171717]">{u.fullName}</div>
                            <div className="text-[10.5px] text-[#5C5C57]">
                              {ROLE_LABELS[u.role] || u.role} • @{u.username}
                            </div>
                          </div>
                          <div
                            className={`w-5 h-5 rounded-md border flex items-center justify-center ${
                              checked
                                ? 'bg-[#0F5C52] border-[#0F5C52] text-white'
                                : 'border-[#D4D4CC]'
                            }`}
                          >
                            {checked && <Check className="w-3.5 h-3.5" />}
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowNewGroupModal(false)}
                  className="px-3.5 py-2 text-[#5C5C57] rounded-xl hover:bg-[#F2F2EE]"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-xl font-semibold flex items-center gap-1.5"
                >
                  <Plus className="w-4 h-4" />
                  <span>ایجاد گروه</span>
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* GROUP MANAGE MODAL */}
      {showGroupManageModal && selectedThread && selectedThread.kind === 'group' && (
        <div className="fixed inset-0 bg-[#171717]/45 backdrop-blur-[2px] flex items-center justify-center p-3 z-50">
          <div className="bg-white rounded-2xl border border-[#E5E5DF] shadow-2xl w-full max-w-md overflow-hidden">
            <div className="px-4 py-3 border-b border-[#EFEFEA] bg-[#FBFBF9] flex items-center justify-between">
              <h3 className="font-bold text-sm text-[#171717]">مدیریت گروه</h3>
              <button type="button" onClick={() => setShowGroupManageModal(false)}>
                <X className="w-4 h-4 text-[#5C5C57]" />
              </button>
            </div>
            <div className="p-4 space-y-3 text-xs max-h-[75dvh] overflow-y-auto">
              {(selectedThread.myRole === 'owner' || currentUser?.role === 'admin') && (
                <div>
                  <label className="block font-semibold text-[#171717] mb-1">نام گروه</label>
                  <input
                    type="text"
                    value={manageGroupTitle}
                    onChange={(e) => setManageGroupTitle(e.target.value)}
                    className="w-full px-3 py-2 bg-[#F7F7F5] border border-[#E5E5DF] rounded-lg outline-hidden focus:border-[#0F5C52]"
                  />
                </div>
              )}

              <div>
                <div className="font-semibold text-[#171717] mb-1.5">
                  اعضای فعلی ({toPersianDigits(selectedThread.members.length)})
                </div>
                <div className="border border-[#EFEFEA] rounded-xl divide-y divide-[#EFEFEA]">
                  {selectedThread.members.map((m) => (
                    <div key={m.userId} className="px-3 py-2 flex items-center justify-between">
                      <div>
                        <span className="font-semibold text-[#171717]">{m.fullName}</span>
                        {m.memberRole === 'owner' && (
                          <span className="mr-1.5 text-[10px] text-[#0F5C52] font-bold">
                            (سازنده)
                          </span>
                        )}
                      </div>
                      {(m.userId === currentUser?.id ||
                        selectedThread.myRole === 'owner' ||
                        currentUser?.role === 'admin') &&
                        m.memberRole !== 'owner' && (
                          <button
                            type="button"
                            onClick={() => handleLeaveOrRemoveMember(m.userId)}
                            className="text-[11px] text-[#B91C1C] hover:underline font-semibold"
                          >
                            {m.userId === currentUser?.id ? 'خروج' : 'حذف'}
                          </button>
                        )}
                    </div>
                  ))}
                </div>
              </div>

              {(selectedThread.myRole === 'owner' || currentUser?.role === 'admin') &&
                otherUsers.some(
                  (u) => !selectedThread.members.some((m) => m.userId === u.id)
                ) && (
                  <div>
                    <div className="font-semibold text-[#171717] mb-1.5">افزودن عضو جدید</div>
                    <div className="border border-[#EFEFEA] rounded-xl divide-y divide-[#EFEFEA]">
                      {otherUsers
                        .filter((u) => !selectedThread.members.some((m) => m.userId === u.id))
                        .map((u) => {
                          const checked = manageAddUserIds.includes(u.id);
                          return (
                            <button
                              key={u.id}
                              type="button"
                              onClick={() =>
                                setManageAddUserIds((prev) =>
                                  checked ? prev.filter((id) => id !== u.id) : [...prev, u.id]
                                )
                              }
                              className={`w-full px-3 py-2 flex items-center justify-between text-right ${
                                checked ? 'bg-[#ECF5F3]' : 'hover:bg-[#FBFBF9]'
                              }`}
                            >
                              <span>{u.fullName}</span>
                              {checked && <Check className="w-4 h-4 text-[#0F5C52]" />}
                            </button>
                          );
                        })}
                    </div>
                  </div>
                )}

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#EFEFEA]">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => currentUser && handleLeaveOrRemoveMember(currentUser.id)}
                    className="px-3 py-1.5 text-[#5C5C57] hover:bg-[#F2F2EE] rounded-lg flex items-center gap-1"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>ترک گروه</span>
                  </button>
                  {(selectedThread.myRole === 'owner' || currentUser?.role === 'admin') && (
                    <button
                      type="button"
                      onClick={handleDeleteGroup}
                      className="px-3 py-1.5 text-[#B91C1C] hover:bg-[#FEF2F2] rounded-lg font-semibold"
                    >
                      حذف گروه
                    </button>
                  )}
                </div>
                {(selectedThread.myRole === 'owner' || currentUser?.role === 'admin') && (
                  <button
                    type="button"
                    onClick={handleUpdateGroup}
                    className="px-4 py-1.5 bg-[#0F5C52] text-white rounded-lg font-semibold"
                  >
                    ذخیره
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* REPORT PICKER MODAL */}
      {showReportPickerModal && (
        <div className="fixed inset-0 bg-[#171717]/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4 z-50">
          <div className="bg-white rounded-t-2xl sm:rounded-2xl border border-[#E5E5DF] shadow-2xl w-full max-w-2xl max-h-[92dvh] flex flex-col overflow-hidden">
            <div className="px-4 py-3 border-b border-[#EFEFEA] bg-[#FBFBF9] flex items-center justify-between shrink-0">
              <div>
                <h3 className="font-bold text-sm text-[#171717]">ارسال گزارش مالی / انبار در گفتگو</h3>
                <p className="text-[11px] text-[#5C5C57]">
                  گزارش زنده از اطلاعات حسابداری ساخته و با پیش‌نمایش امن ارسال می‌شود.
                </p>
              </div>
              <button type="button" onClick={() => setShowReportPickerModal(false)}>
                <X className="w-5 h-5 text-[#5C5C57]" />
              </button>
            </div>

            <div className="p-4 overflow-y-auto flex-1 space-y-3 text-xs">
              <div className="p-2.5 bg-[#FBFBF9] border border-[#E5E5DF] rounded-xl">
                <label className="block font-semibold text-[#171717] mb-1">
                  مقصد ارسال (پی‌وی یا گروه)
                </label>
                {threads.length > 0 ? (
                  <select
                    value={effectiveReportThreadId || ''}
                    onChange={(e) => setReportTargetThreadId(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-[#E5E5DF] rounded-lg text-xs font-medium text-[#171717]"
                  >
                    {threads.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.type === 'group' ? 'گروه: ' : 'پی‌وی: '}
                        {t.title}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#8A5A17] bg-[#FDF6E7] border border-[#F0D9A6] rounded-lg px-3 py-2">
                    <span>هنوز هیچ گفتگو یا گروهی ندارید؛ ابتدا یک پی‌وی یا گروه بسازید.</span>
                    <button
                      type="button"
                      onClick={() => {
                        setShowReportPickerModal(false);
                        setShowNewDirectModal(true);
                      }}
                      className="px-2.5 py-1 bg-[#0F5C52] text-white rounded-md font-semibold shrink-0"
                    >
                      شروع پی‌وی جدید
                    </button>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {CHAT_REPORT_CATALOG.map((item) => {
                  const active = selectedReportType === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setSelectedReportType(item.id);
                        setReportEntityId('');
                      }}
                      className={`p-2.5 rounded-xl border text-right transition ${
                        active
                          ? 'bg-[#ECF5F3] border-[#0F5C52] text-[#0F5C52]'
                          : 'bg-white border-[#E5E5DF] text-[#171717] hover:bg-[#FBFBF9]'
                      }`}
                    >
                      <div className="font-bold text-xs">{item.title}</div>
                      <div className="text-[10.5px] text-[#5C5C57] mt-0.5">{item.description}</div>
                    </button>
                  );
                })}
              </div>

              {activeCatalogMeta?.needsEntity === 'contact' && (
                <div>
                  <label className="block font-semibold text-[#171717] mb-1">انتخاب شخص / طرف‌حساب</label>
                  <select
                    value={reportEntityId || accounting.contacts[0]?.id || ''}
                    onChange={(e) => setReportEntityId(e.target.value)}
                    className="w-full px-3 py-2 bg-[#F7F7F5] border border-[#E5E5DF] rounded-lg"
                  >
                    {accounting.contacts.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.code})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {activeCatalogMeta?.needsEntity === 'dispatch' && (
                <div className="space-y-2">
                  <label className="block font-semibold text-[#171717]">انتخاب حواله فروش / بیجک</label>
                  <select
                    value={reportEntityId || accounting.dispatchOrders[0]?.id || ''}
                    onChange={(e) => setReportEntityId(e.target.value)}
                    className="w-full px-3 py-2 bg-[#F7F7F5] border border-[#E5E5DF] rounded-lg"
                  >
                    {accounting.dispatchOrders.map((d) => (
                      <option key={d.id} value={d.id}>
                        حواله #{d.dispatchNumber} — {d.contactName} ({d.scannedRolls.length} طاقه)
                      </option>
                    ))}
                  </select>
                  <label className="flex items-center gap-2 cursor-pointer text-[11px] font-medium text-[#171717]">
                    <input
                      type="checkbox"
                      checked={reportHidePrices}
                      onChange={(e) => setReportHidePrices(e.target.checked)}
                      className="accent-[#0F5C52]"
                    />
                    <span>ارسال به صورت بیجک انبار (بدون فی و مبلغ)</span>
                  </label>
                </div>
              )}

              {activeCatalogMeta?.needsEntity === 'invoice' && (
                <div>
                  <label className="block font-semibold text-[#171717] mb-1">انتخاب فاکتور</label>
                  <select
                    value={reportEntityId || accounting.invoices[0]?.id || ''}
                    onChange={(e) => setReportEntityId(e.target.value)}
                    className="w-full px-3 py-2 bg-[#F7F7F5] border border-[#E5E5DF] rounded-lg"
                  >
                    {accounting.invoices.map((inv) => (
                      <option key={inv.id} value={inv.id}>
                        فاکتور #{inv.invoiceNumber} — {inv.contactName} ({inv.date})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block font-semibold text-[#171717] mb-1">یادداشت همراه گزارش (اختیاری)</label>
                <input
                  type="text"
                  value={reportNote}
                  onChange={(e) => setReportNote(e.target.value)}
                  placeholder="مثلاً: جهت بررسی مانده تا پایان هفته..."
                  className="w-full px-3 py-2 bg-[#F7F7F5] border border-[#E5E5DF] rounded-lg outline-hidden focus:border-[#0F5C52]"
                />
              </div>

              {liveReportPreview && (
                <div className="p-3 bg-[#FBFBF9] border border-[#E5E5DF] rounded-xl flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-bold text-xs text-[#171717] truncate">
                      {liveReportPreview.title}
                    </div>
                    <div className="text-[10.5px] text-[#5C5C57]">
                      {toPersianDigits(liveReportPreview.rows.length)} ردیف آماده ارسال
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPreviewAttachment(liveReportPreview)}
                    className="px-3 py-1.5 bg-white hover:bg-[#ECF5F3] text-[#0F5C52] border border-[#C6E2DC] rounded-lg text-[11px] font-semibold flex items-center gap-1 shrink-0"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>پیش‌نمایش</span>
                  </button>
                </div>
              )}
            </div>

            <div className="px-4 py-3 border-t border-[#EFEFEA] bg-[#FBFBF9] flex items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setShowReportPickerModal(false)}
                className="px-3.5 py-2 text-xs text-[#5C5C57] hover:bg-[#EFEFEA] rounded-xl"
              >
                انصراف
              </button>
              <button
                type="button"
                disabled={sending || !liveReportPreview || !effectiveReportThreadId}
                onClick={handleSendReport}
                className="px-4 py-2 bg-[#0F5C52] hover:bg-[#0B463E] disabled:opacity-40 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5"
              >
                <Send className="w-3.5 h-3.5" />
                <span>
                  {effectiveReportThreadId ? 'ارسال گزارش در گفتگو' : 'ابتدا یک گفتگو ایجاد کنید'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* FULL FILE / REPORT PREVIEW MODAL */}
      {previewAttachment && (
        <ChatAttachmentPreviewModal
          attachment={previewAttachment}
          onClose={() => setPreviewAttachment(null)}
        />
      )}
    </div>
  );
};
