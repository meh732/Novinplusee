/**
 * Authenticated Internal Chat Gateway ("گفتگوی داخلی امن") for Hesabdari Meh
 * ---------------------------------------------------------------------------
 * Strictly accessible ONLY to authenticated internal app users (PostgreSQL-backed).
 * Supports:
 *   - Direct Messages (PV) between any two active app users
 *   - Group Chats with creator/admin member management
 *   - Validated safe file attachments (images, PDF, CSV, TXT, JSON, XLSX)
 *   - Structured Accounting Report Attachments (live snapshots previewed safely in React)
 *   - Targeted real-time SSE broadcasts (delivered ONLY to thread members)
 */

const crypto = require('crypto');

const ALLOWED_FILE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
  'application/pdf',
  'text/plain',
  'text/csv',
  'application/json',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
]);

const MAX_FILE_BYTES = 3 * 1024 * 1024; // 3 MB decoded cap
const MAX_REPORT_JSON_BYTES = 2 * 1024 * 1024; // 2 MB structured report cap
const MAX_MESSAGE_CHARS = 4000;

function sanitizeFileName(rawName) {
  const cleaned = String(rawName || 'file')
    .replace(/[\\/\r\n\t\0<>:"|?*]/g, '_')
    .trim()
    .slice(0, 120);
  return cleaned || 'attachment';
}

function validateAndNormalizeAttachment(kind, rawAttachment) {
  if (!rawAttachment || typeof rawAttachment !== 'object') {
    return { error: 'پیوست نامعتبر است.' };
  }

  if (kind === 'report') {
    const serialized = JSON.stringify(rawAttachment);
    if (Buffer.byteLength(serialized, 'utf8') > MAX_REPORT_JSON_BYTES) {
      return { error: 'حجم گزارش بیش از سقف مجاز (۲ مگابایت) است.' };
    }
    const reportType = String(rawAttachment.reportType || '').trim().slice(0, 48);
    const title = String(rawAttachment.title || 'گزارش مالی').trim().slice(0, 160);
    if (!reportType || !title) {
      return { error: 'مشخصات گزارش ناقص است.' };
    }
    return {
      value: {
        attachmentType: 'report',
        reportType,
        title,
        subtitle: String(rawAttachment.subtitle || '').slice(0, 240),
        companyName: String(rawAttachment.companyName || '').slice(0, 120),
        generatedAt: String(rawAttachment.generatedAt || new Date().toISOString()).slice(0, 40),
        shamsiDate: String(rawAttachment.shamsiDate || '').slice(0, 32),
        currency: String(rawAttachment.currency || 'ریال').slice(0, 16),
        landscape: Boolean(rawAttachment.landscape),
        summaryCards: Array.isArray(rawAttachment.summaryCards)
          ? rawAttachment.summaryCards.slice(0, 8).map((c) => ({
              label: String(c?.label || '').slice(0, 80),
              value: String(c?.value ?? '').slice(0, 80),
              tone:
                c?.tone === 'positive' || c?.tone === 'negative' || c?.tone === 'accent'
                  ? c.tone
                  : 'default',
            }))
          : [],
        metaPairs: Array.isArray(rawAttachment.metaPairs)
          ? rawAttachment.metaPairs.slice(0, 12).map((m) => ({
              label: String(m?.label || '').slice(0, 80),
              value: String(m?.value ?? '').slice(0, 120),
            }))
          : [],
        columns: Array.isArray(rawAttachment.columns)
          ? rawAttachment.columns.slice(0, 20).map((col) => ({
              header: String(col?.header || '').slice(0, 60),
              key: String(col?.key || '').slice(0, 48),
              align:
                col?.align === 'center' || col?.align === 'left' || col?.align === 'right'
                  ? col.align
                  : 'right',
              format:
                col?.format === 'number' || col?.format === 'decimal' || col?.format === 'text'
                  ? col.format
                  : 'text',
            }))
          : [],
        rows: Array.isArray(rawAttachment.rows) ? rawAttachment.rows.slice(0, 500) : [],
        totalsRow:
          rawAttachment.totalsRow && typeof rawAttachment.totalsRow === 'object'
            ? rawAttachment.totalsRow
            : undefined,
        footerNote: rawAttachment.footerNote
          ? String(rawAttachment.footerNote).slice(0, 320)
          : undefined,
      },
    };
  }

  if (kind === 'file') {
    const rawMime = String(rawAttachment.mimeType || '').toLowerCase().trim();
    const mimeType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
    if (!ALLOWED_FILE_MIMES.has(mimeType)) {
      return {
        error: 'فرمت فایل مجاز نیست. فرمت‌های مجاز: تصویر (PNG/JPG/WEBP/GIF)، PDF، اکسل، CSV، TXT و JSON.',
      };
    }

    const dataUrl = String(rawAttachment.dataUrl || '');
    const expectedPrefix = `data:${rawMime};base64,`;
    const altPrefix = `data:${mimeType};base64,`;
    const hasPrefix =
      dataUrl.startsWith(expectedPrefix) ||
      dataUrl.startsWith(altPrefix) ||
      dataUrl.startsWith('data:application/octet-stream;base64,') ||
      dataUrl.startsWith('data:;base64,');
    if (!hasPrefix) {
      return { error: 'ساختار داده فایل پیوست نامعتبر است.' };
    }
    const base64Part = dataUrl.slice(dataUrl.indexOf(',') + 1).replace(/\s+/g, '');
    if (!/^[A-Za-z0-9+/=]+$/.test(base64Part)) {
      return { error: 'ساختار داده فایل پیوست نامعتبر است.' };
    }
    const decodedBytes = Math.floor((base64Part.length * 3) / 4);
    if (decodedBytes <= 0 || decodedBytes > MAX_FILE_BYTES) {
      return { error: 'حجم فایل پیوست باید کمتر از ۳ مگابایت باشد.' };
    }

    return {
      value: {
        attachmentType: 'file',
        fileName: sanitizeFileName(rawAttachment.fileName),
        mimeType,
        sizeBytes: decodedBytes,
        dataUrl: `${altPrefix}${base64Part}`,
      },
    };
  }

  return { value: null };
}

function makeDirectPairKey(idA, idB) {
  return [String(idA), String(idB)].sort().join('::');
}

function mountChatGateway(app, { pgEngine, requireAuthenticatedUser, broadcastChatEvent }) {
  async function getPublicUsersMap() {
    const users = await pgEngine.listUsers();
    const map = new Map();
    for (const u of users) {
      map.set(u.id, {
        id: u.id,
        username: u.username,
        fullName: u.fullName,
        role: u.role,
        isActive: Boolean(u.isActive),
      });
    }
    return map;
  }

  async function isThreadMember(threadId, userId) {
    const res = await pgEngine.query(
      `SELECT role FROM chat_members WHERE thread_id = $1 AND user_id = $2 LIMIT 1`,
      [String(threadId), String(userId)]
    );
    return res.rows[0] || null;
  }

  async function getThreadMemberIds(threadId) {
    const res = await pgEngine.query(
      `SELECT user_id FROM chat_members WHERE thread_id = $1`,
      [String(threadId)]
    );
    return res.rows.map((r) => r.user_id);
  }

  async function buildThreadDTO(threadRow, viewerUserId, usersMap) {
    const membersRes = await pgEngine.query(
      `SELECT user_id, role, last_read_at, joined_at
       FROM chat_members
       WHERE thread_id = $1
       ORDER BY joined_at ASC`,
      [threadRow.id]
    );
    const members = membersRes.rows.map((m) => {
      const info = usersMap.get(m.user_id);
      return {
        userId: m.user_id,
        username: info?.username || m.user_id,
        fullName: info?.fullName || 'کاربر حذف‌شده',
        userRole: info?.role || 'viewer',
        isActive: info ? info.isActive : false,
        memberRole: m.role,
      };
    });

    const viewerMembership = membersRes.rows.find((m) => m.user_id === viewerUserId);
    const lastReadIso = viewerMembership?.last_read_at
      ? new Date(viewerMembership.last_read_at).toISOString()
      : '1970-01-01T00:00:00.000Z';

    const lastMsgRes = await pgEngine.query(
      `SELECT id, sender_id, sender_name, kind, body, attachment_json, created_at, is_deleted
       FROM chat_messages
       WHERE thread_id = $1 AND is_deleted = FALSE
       ORDER BY created_at DESC
       LIMIT 1`,
      [threadRow.id]
    );
    const lm = lastMsgRes.rows[0];
    let lastMessage = null;
    if (lm) {
      const att = lm.attachment_json;
      lastMessage = {
        id: lm.id,
        senderId: lm.sender_id,
        senderName: lm.sender_name,
        kind: lm.kind,
        body: lm.body,
        previewText:
          lm.kind === 'report'
            ? `گزارش: ${att?.title || 'گزارش مالی'}`
            : lm.kind === 'file'
            ? `فایل: ${att?.fileName || 'پیوست'}`
            : lm.body,
        createdAt: new Date(lm.created_at).toISOString(),
      };
    }

    const unreadRes = await pgEngine.query(
      `SELECT COUNT(*)::int AS cnt
       FROM chat_messages
       WHERE thread_id = $1
         AND is_deleted = FALSE
         AND sender_id <> $2
         AND created_at > $3`,
      [threadRow.id, viewerUserId, lastReadIso]
    );
    const unreadCount = Number(unreadRes.rows[0]?.cnt || 0);

    const peer =
      threadRow.kind === 'direct'
        ? members.find((m) => m.userId !== viewerUserId) || members[0]
        : null;

    return {
      id: threadRow.id,
      kind: threadRow.kind,
      title:
        threadRow.kind === 'direct'
          ? peer?.fullName || 'گفتگوی مستقیم'
          : threadRow.title || 'گروه داخلی',
      createdBy: threadRow.created_by,
      createdAt: new Date(threadRow.created_at).toISOString(),
      updatedAt: new Date(threadRow.updated_at).toISOString(),
      members,
      memberCount: members.length,
      peerUser: peer || null,
      lastMessage,
      unreadCount,
      myRole: viewerMembership?.role || 'member',
    };
  }

  function safeBroadcast(memberIds, eventPayload) {
    if (typeof broadcastChatEvent === 'function' && Array.isArray(memberIds) && memberIds.length > 0) {
      broadcastChatEvent(memberIds, eventPayload);
    }
  }

  // 1. Safe directory of active app users for starting PV / creating group
  app.get('/api/chat/users', async (req, res) => {
    const user = await requireAuthenticatedUser(req, res);
    if (!user) return;
    try {
      const users = await pgEngine.listUsers();
      const safeList = users
        .filter((u) => u.isActive)
        .map((u) => ({
          id: u.id,
          username: u.username,
          fullName: u.fullName,
          role: u.role,
          isSelf: u.id === user.id,
        }));
      res.json({ ok: true, users: safeList });
    } catch (err) {
      res.status(500).json({ ok: false, error: err?.message || 'خطا در دریافت لیست کاربران گفتگو' });
    }
  });

  // 2. Total unread chat messages for sidebar/header badges
  app.get('/api/chat/unread-count', async (req, res) => {
    const user = await requireAuthenticatedUser(req, res);
    if (!user) return;
    try {
      const result = await pgEngine.query(
        `SELECT COUNT(*)::int AS cnt
         FROM chat_messages m
         INNER JOIN chat_members cm ON cm.thread_id = m.thread_id AND cm.user_id = $1
         WHERE m.is_deleted = FALSE
           AND m.sender_id <> $1
           AND (cm.last_read_at IS NULL OR m.created_at > cm.last_read_at)`,
        [user.id]
      );
      res.json({ ok: true, unreadCount: Number(result.rows[0]?.cnt || 0) });
    } catch (err) {
      res.status(500).json({ ok: false, error: err?.message || 'خطا در شمارش پیام‌های خوانده‌نشده' });
    }
  });

  // 3. List all threads viewer belongs to
  app.get('/api/chat/threads', async (req, res) => {
    const user = await requireAuthenticatedUser(req, res);
    if (!user) return;
    try {
      const usersMap = await getPublicUsersMap();
      const rowsRes = await pgEngine.query(
        `SELECT t.id, t.kind, t.title, t.created_by, t.created_at, t.updated_at
         FROM chat_threads t
         INNER JOIN chat_members cm ON cm.thread_id = t.id
         WHERE cm.user_id = $1
         ORDER BY t.updated_at DESC`,
        [user.id]
      );
      const threads = [];
      for (const row of rowsRes.rows) {
        threads.push(await buildThreadDTO(row, user.id, usersMap));
      }
      res.json({ ok: true, threads });
    } catch (err) {
      res.status(500).json({ ok: false, error: err?.message || 'خطا در دریافت لیست گفتگوها' });
    }
  });

  // 4. Open or create a direct (PV) thread with another app user
  app.post('/api/chat/threads/direct', async (req, res) => {
    const user = await requireAuthenticatedUser(req, res);
    if (!user) return;
    try {
      const targetUserId = String(req.body?.targetUserId || '').trim();
      if (!targetUserId || targetUserId === user.id) {
        res.status(400).json({ ok: false, error: 'لطفاً یک کاربر دیگر را برای گفتگوی مستقیم انتخاب کنید.' });
        return;
      }

      const usersMap = await getPublicUsersMap();
      const target = usersMap.get(targetUserId);
      if (!target || !target.isActive) {
        res.status(404).json({ ok: false, error: 'کاربر انتخاب‌شده فعال نیست یا یافت نشد.' });
        return;
      }

      const pairKey = makeDirectPairKey(user.id, targetUserId);
      const existing = await pgEngine.query(
        `SELECT id, kind, title, created_by, created_at, updated_at
         FROM chat_threads WHERE direct_pair_key = $1 LIMIT 1`,
        [pairKey]
      );

      if (existing.rows[0]) {
        const dto = await buildThreadDTO(existing.rows[0], user.id, usersMap);
        res.json({ ok: true, thread: dto, created: false });
        return;
      }

      const threadId = `cht-dm-${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();
      await pgEngine.query(
        `INSERT INTO chat_threads (id, kind, title, direct_pair_key, created_by, created_at, updated_at)
         VALUES ($1, 'direct', '', $2, $3, $4, $4)`,
        [threadId, pairKey, user.id, nowIso]
      );
      await pgEngine.query(
        `INSERT INTO chat_members (thread_id, user_id, role, last_read_at, joined_at)
         VALUES ($1, $2, 'member', $3, $3), ($1, $4, 'member', NULL, $3)`,
        [threadId, user.id, nowIso, targetUserId]
      );

      const createdRow = {
        id: threadId,
        kind: 'direct',
        title: '',
        created_by: user.id,
        created_at: nowIso,
        updated_at: nowIso,
      };
      const dto = await buildThreadDTO(createdRow, user.id, usersMap);
      safeBroadcast([user.id, targetUserId], { type: 'thread_updated', threadId });
      res.status(201).json({ ok: true, thread: dto, created: true });
    } catch (err) {
      res.status(500).json({ ok: false, error: err?.message || 'خطا در ایجاد گفتگوی مستقیم' });
    }
  });

  // 5. Create a group thread
  app.post('/api/chat/threads/group', async (req, res) => {
    const user = await requireAuthenticatedUser(req, res);
    if (!user) return;
    try {
      const title = String(req.body?.title || '').trim().slice(0, 80);
      if (title.length < 2) {
        res.status(400).json({ ok: false, error: 'نام گروه باید حداقل ۲ کاراکتر باشد.' });
        return;
      }

      const usersMap = await getPublicUsersMap();
      const rawMembers = Array.isArray(req.body?.memberIds) ? req.body.memberIds : [];
      const memberIds = Array.from(
        new Set(
          [user.id, ...rawMembers.map((id) => String(id || '').trim())].filter((id) => {
            const u = usersMap.get(id);
            return Boolean(u && u.isActive);
          })
        )
      );

      if (memberIds.length < 2) {
        res.status(400).json({ ok: false, error: 'حداقل یک کاربر دیگر را برای عضویت در گروه انتخاب کنید.' });
        return;
      }

      const threadId = `cht-grp-${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();
      await pgEngine.query(
        `INSERT INTO chat_threads (id, kind, title, direct_pair_key, created_by, created_at, updated_at)
         VALUES ($1, 'group', $2, NULL, $3, $4, $4)`,
        [threadId, title, user.id, nowIso]
      );

      for (const mId of memberIds) {
        const mRole = mId === user.id ? 'owner' : 'member';
        await pgEngine.query(
          `INSERT INTO chat_members (thread_id, user_id, role, last_read_at, joined_at)
           VALUES ($1, $2, $3, $4, $5)`,
          [threadId, mId, mRole, mId === user.id ? nowIso : null, nowIso]
        );
      }

      // System welcome message
      const sysMsgId = `msg-${crypto.randomUUID()}`;
      await pgEngine.query(
        `INSERT INTO chat_messages (id, thread_id, sender_id, sender_name, sender_username, kind, body, attachment_json, created_at)
         VALUES ($1, $2, $3, $4, $5, 'system', $6, NULL, $7)`,
        [
          sysMsgId,
          threadId,
          user.id,
          user.fullName,
          user.username,
          `گروه «${title}» توسط ${user.fullName} ایجاد شد.`,
          nowIso,
        ]
      );

      const createdRow = {
        id: threadId,
        kind: 'group',
        title,
        created_by: user.id,
        created_at: nowIso,
        updated_at: nowIso,
      };
      const dto = await buildThreadDTO(createdRow, user.id, usersMap);
      safeBroadcast(memberIds, { type: 'thread_updated', threadId });
      res.status(201).json({ ok: true, thread: dto });
    } catch (err) {
      res.status(500).json({ ok: false, error: err?.message || 'خطا در ایجاد گروه گفتگو' });
    }
  });

  // 6. Rename group or add members (group owner or system admin)
  app.put('/api/chat/threads/:id', async (req, res) => {
    const user = await requireAuthenticatedUser(req, res);
    if (!user) return;
    try {
      const threadId = String(req.params.id);
      const membership = await isThreadMember(threadId, user.id);
      if (!membership && user.role !== 'admin') {
        res.status(403).json({ ok: false, error: 'شما عضو این گفتگو نیستید.' });
        return;
      }
      const thRes = await pgEngine.query(
        `SELECT id, kind, title, created_by, created_at, updated_at FROM chat_threads WHERE id = $1 LIMIT 1`,
        [threadId]
      );
      const thread = thRes.rows[0];
      if (!thread || thread.kind !== 'group') {
        res.status(404).json({ ok: false, error: 'گروه مورد نظر یافت نشد.' });
        return;
      }
      if (membership?.role !== 'owner' && user.role !== 'admin') {
        res.status(403).json({ ok: false, error: 'فقط سازنده گروه یا مدیر کل می‌تواند گروه را ویرایش کند.' });
        return;
      }

      const newTitle = String(req.body?.title || thread.title).trim().slice(0, 80);
      if (newTitle.length < 2) {
        res.status(400).json({ ok: false, error: 'نام گروه معتبر نیست.' });
        return;
      }
      const nowIso = new Date().toISOString();
      await pgEngine.query(
        `UPDATE chat_threads SET title = $1, updated_at = $2 WHERE id = $3`,
        [newTitle, nowIso, threadId]
      );

      const memberIds = await getThreadMemberIds(threadId);
      const usersMap = await getPublicUsersMap();
      const dto = await buildThreadDTO({ ...thread, title: newTitle, updated_at: nowIso }, user.id, usersMap);
      safeBroadcast(memberIds, { type: 'thread_updated', threadId });
      res.json({ ok: true, thread: dto });
    } catch (err) {
      res.status(500).json({ ok: false, error: err?.message || 'خطا در ویرایش گروه' });
    }
  });

  // 7. Add member(s) to group
  app.post('/api/chat/threads/:id/members', async (req, res) => {
    const user = await requireAuthenticatedUser(req, res);
    if (!user) return;
    try {
      const threadId = String(req.params.id);
      const membership = await isThreadMember(threadId, user.id);
      if (!membership && user.role !== 'admin') {
        res.status(403).json({ ok: false, error: 'شما عضو این گروه نیستید.' });
        return;
      }
      if (membership?.role !== 'owner' && user.role !== 'admin') {
        res.status(403).json({ ok: false, error: 'فقط سازنده گروه یا مدیر کل می‌تواند عضو اضافه کند.' });
        return;
      }
      const thRes = await pgEngine.query(
        `SELECT id, kind, title, created_by, created_at, updated_at FROM chat_threads WHERE id = $1 LIMIT 1`,
        [threadId]
      );
      const thread = thRes.rows[0];
      if (!thread || thread.kind !== 'group') {
        res.status(404).json({ ok: false, error: 'گروه یافت نشد.' });
        return;
      }

      const usersMap = await getPublicUsersMap();
      const toAdd = Array.isArray(req.body?.memberIds) ? req.body.memberIds : [];
      const nowIso = new Date().toISOString();
      const addedNames = [];
      for (const rawId of toAdd) {
        const uid = String(rawId || '').trim();
        const u = usersMap.get(uid);
        if (!u || !u.isActive) continue;
        const already = await isThreadMember(threadId, uid);
        if (!already) {
          await pgEngine.query(
            `INSERT INTO chat_members (thread_id, user_id, role, last_read_at, joined_at)
             VALUES ($1, $2, 'member', NULL, $3)`,
            [threadId, uid, nowIso]
          );
          addedNames.push(u.fullName);
        }
      }

      if (addedNames.length > 0) {
        await pgEngine.query(
          `INSERT INTO chat_messages (id, thread_id, sender_id, sender_name, sender_username, kind, body, attachment_json, created_at)
           VALUES ($1, $2, $3, $4, $5, 'system', $6, NULL, $7)`,
          [
            `msg-${crypto.randomUUID()}`,
            threadId,
            user.id,
            user.fullName,
            user.username,
            `${addedNames.join('، ')} توسط ${user.fullName} به گروه اضافه شد.`,
            nowIso,
          ]
        );
        await pgEngine.query(`UPDATE chat_threads SET updated_at = $1 WHERE id = $2`, [nowIso, threadId]);
      }

      const memberIds = await getThreadMemberIds(threadId);
      const dto = await buildThreadDTO({ ...thread, updated_at: nowIso }, user.id, usersMap);
      safeBroadcast(memberIds, { type: 'thread_updated', threadId });
      res.json({ ok: true, thread: dto });
    } catch (err) {
      res.status(500).json({ ok: false, error: err?.message || 'خطا در افزودن عضو به گروه' });
    }
  });

  // 8. Leave group or remove member
  app.delete('/api/chat/threads/:id/members/:userId', async (req, res) => {
    const user = await requireAuthenticatedUser(req, res);
    if (!user) return;
    try {
      const threadId = String(req.params.id);
      const targetUserId = String(req.params.userId);
      const membership = await isThreadMember(threadId, user.id);
      if (!membership && user.role !== 'admin') {
        res.status(403).json({ ok: false, error: 'دسترسی غیرمجاز.' });
        return;
      }
      const isSelf = targetUserId === user.id;
      if (!isSelf && membership?.role !== 'owner' && user.role !== 'admin') {
        res.status(403).json({ ok: false, error: 'فقط سازنده گروه یا مدیر کل می‌تواند عضو را حذف کند.' });
        return;
      }
      const thRes = await pgEngine.query(`SELECT id, kind FROM chat_threads WHERE id = $1 LIMIT 1`, [threadId]);
      if (!thRes.rows[0] || thRes.rows[0].kind !== 'group') {
        res.status(400).json({ ok: false, error: 'این عملیات فقط روی گروه‌ها امکان‌پذیر است.' });
        return;
      }

      const oldMembers = await getThreadMemberIds(threadId);
      await pgEngine.query(
        `DELETE FROM chat_members WHERE thread_id = $1 AND user_id = $2`,
        [threadId, targetUserId]
      );
      safeBroadcast(oldMembers, { type: 'thread_updated', threadId });
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ ok: false, error: err?.message || 'خطا در حذف عضو از گروه' });
    }
  });

  // 9. Delete group thread (owner or system admin)
  app.delete('/api/chat/threads/:id', async (req, res) => {
    const user = await requireAuthenticatedUser(req, res);
    if (!user) return;
    try {
      const threadId = String(req.params.id);
      const membership = await isThreadMember(threadId, user.id);
      const thRes = await pgEngine.query(`SELECT id, kind, created_by FROM chat_threads WHERE id = $1 LIMIT 1`, [threadId]);
      const thread = thRes.rows[0];
      if (!thread) {
        res.status(404).json({ ok: false, error: 'گفتگو یافت نشد.' });
        return;
      }
      if (thread.kind === 'direct') {
        if (!membership && user.role !== 'admin') {
          res.status(403).json({ ok: false, error: 'دسترسی غیرمجاز.' });
          return;
        }
      } else if (membership?.role !== 'owner' && user.role !== 'admin') {
        res.status(403).json({ ok: false, error: 'فقط سازنده گروه یا مدیر کل مجاز به حذف گروه است.' });
        return;
      }

      const memberIds = await getThreadMemberIds(threadId);
      await pgEngine.query(`DELETE FROM chat_messages WHERE thread_id = $1`, [threadId]);
      await pgEngine.query(`DELETE FROM chat_members WHERE thread_id = $1`, [threadId]);
      await pgEngine.query(`DELETE FROM chat_threads WHERE id = $1`, [threadId]);
      safeBroadcast(memberIds, { type: 'thread_deleted', threadId });
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ ok: false, error: err?.message || 'خطا در حذف گفتگو' });
    }
  });

  // 10. Read messages of a thread (strict membership check)
  app.get('/api/chat/threads/:id/messages', async (req, res) => {
    const user = await requireAuthenticatedUser(req, res);
    if (!user) return;
    try {
      const threadId = String(req.params.id);
      const membership = await isThreadMember(threadId, user.id);
      if (!membership) {
        res.status(403).json({ ok: false, error: 'شما عضو این گفتگو نیستید.' });
        return;
      }

      const limit = Math.min(200, Math.max(10, Number(req.query.limit) || 120));
      const rowsRes = await pgEngine.query(
        `SELECT id, thread_id, sender_id, sender_name, sender_username, kind, body, attachment_json, created_at
         FROM chat_messages
         WHERE thread_id = $1 AND is_deleted = FALSE
         ORDER BY created_at DESC
         LIMIT $2`,
        [threadId, limit]
      );

      const messages = rowsRes.rows
        .reverse()
        .map((r) => ({
          id: r.id,
          threadId: r.thread_id,
          senderId: r.sender_id,
          senderName: r.sender_name,
          senderUsername: r.sender_username,
          kind: r.kind,
          body: r.body,
          attachment: r.attachment_json || null,
          createdAt: new Date(r.created_at).toISOString(),
        }));

      res.json({ ok: true, messages });
    } catch (err) {
      res.status(500).json({ ok: false, error: err?.message || 'خطا در دریافت پیام‌ها' });
    }
  });

  // 11. Mark thread as read
  app.post('/api/chat/threads/:id/read', async (req, res) => {
    const user = await requireAuthenticatedUser(req, res);
    if (!user) return;
    try {
      const threadId = String(req.params.id);
      const membership = await isThreadMember(threadId, user.id);
      if (!membership) {
        res.status(403).json({ ok: false, error: 'شما عضو این گفتگو نیستید.' });
        return;
      }
      await pgEngine.query(
        `UPDATE chat_members SET last_read_at = $1 WHERE thread_id = $2 AND user_id = $3`,
        [new Date().toISOString(), threadId, user.id]
      );
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ ok: false, error: err?.message || 'خطا در به‌روزرسانی وضعیت خواندن' });
    }
  });

  // 12. Send message (text / file attachment / structured report)
  app.post('/api/chat/threads/:id/messages', async (req, res) => {
    const user = await requireAuthenticatedUser(req, res);
    if (!user) return;
    try {
      const threadId = String(req.params.id);
      const membership = await isThreadMember(threadId, user.id);
      if (!membership) {
        res.status(403).json({ ok: false, error: 'شما عضو این گفتگو نیستید.' });
        return;
      }

      const kindRaw = String(req.body?.kind || 'text').trim();
      const kind = kindRaw === 'file' || kindRaw === 'report' ? kindRaw : 'text';
      const body = String(req.body?.body || '').trim().slice(0, MAX_MESSAGE_CHARS);

      let attachmentObj = null;
      if (kind === 'file' || kind === 'report') {
        const validated = validateAndNormalizeAttachment(kind, req.body?.attachment);
        if (validated.error) {
          res.status(400).json({ ok: false, error: validated.error });
          return;
        }
        attachmentObj = validated.value;
      } else if (!body) {
        res.status(400).json({ ok: false, error: 'متن پیام نمی‌تواند خالی باشد.' });
        return;
      }

      const msgId = `msg-${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();
      await pgEngine.query(
        `INSERT INTO chat_messages (id, thread_id, sender_id, sender_name, sender_username, kind, body, attachment_json, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          msgId,
          threadId,
          user.id,
          user.fullName,
          user.username,
          kind,
          body,
          attachmentObj ? JSON.stringify(attachmentObj) : null,
          nowIso,
        ]
      );
      await pgEngine.query(`UPDATE chat_threads SET updated_at = $1 WHERE id = $2`, [nowIso, threadId]);
      await pgEngine.query(
        `UPDATE chat_members SET last_read_at = $1 WHERE thread_id = $2 AND user_id = $3`,
        [nowIso, threadId, user.id]
      );

      const messageDto = {
        id: msgId,
        threadId,
        senderId: user.id,
        senderName: user.fullName,
        senderUsername: user.username,
        kind,
        body,
        attachment: attachmentObj,
        createdAt: nowIso,
      };

      const memberIds = await getThreadMemberIds(threadId);
      safeBroadcast(memberIds, {
        type: 'new_message',
        threadId,
        message: {
          ...messageDto,
          // Keep SSE broadcast light for large base64 files; clients refresh full message if omitted
          attachment:
            attachmentObj && attachmentObj.attachmentType === 'file' && (attachmentObj.sizeBytes || 0) > 180000
              ? {
                  attachmentType: 'file',
                  fileName: attachmentObj.fileName,
                  mimeType: attachmentObj.mimeType,
                  sizeBytes: attachmentObj.sizeBytes,
                  requiresFetch: true,
                }
              : attachmentObj,
        },
      });

      res.status(201).json({ ok: true, message: messageDto });
    } catch (err) {
      res.status(500).json({ ok: false, error: err?.message || 'خطا در ارسال پیام' });
    }
  });

  // 13. Soft-delete message (sender or system admin only)
  app.delete('/api/chat/messages/:id', async (req, res) => {
    const user = await requireAuthenticatedUser(req, res);
    if (!user) return;
    try {
      const msgId = String(req.params.id);
      const found = await pgEngine.query(
        `SELECT id, thread_id, sender_id FROM chat_messages WHERE id = $1 LIMIT 1`,
        [msgId]
      );
      const msg = found.rows[0];
      if (!msg) {
        res.status(404).json({ ok: false, error: 'پیام یافت نشد.' });
        return;
      }
      const membership = await isThreadMember(msg.thread_id, user.id);
      if (!membership) {
        res.status(403).json({ ok: false, error: 'دسترسی غیرمجاز.' });
        return;
      }
      if (msg.sender_id !== user.id && user.role !== 'admin') {
        res.status(403).json({ ok: false, error: 'فقط فرستنده پیام یا مدیر کل می‌تواند پیام را حذف کند.' });
        return;
      }

      await pgEngine.query(`UPDATE chat_messages SET is_deleted = TRUE WHERE id = $1`, [msgId]);
      const memberIds = await getThreadMemberIds(msg.thread_id);
      safeBroadcast(memberIds, { type: 'message_deleted', threadId: msg.thread_id, messageId: msgId });
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ ok: false, error: err?.message || 'خطا در حذف پیام' });
    }
  });
}

module.exports = { mountChatGateway };
