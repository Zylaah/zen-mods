// Pure Graph mail and calendar mapping. No browser services, so a node check can load it.

const FOREIGN_OUTLOOK_CLIENT_ID = '74d1363b-cbb0-4149-9619-f1594fefa6f4';
const CLIENT_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const OUTLOOK_REDIRECT_URI = 'https://login.microsoftonline.com/common/oauth2/nativeclient';
export const OUTLOOK_AUTHORIZE_URL = 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize';
export const OUTLOOK_TOKEN_URL = 'https://login.microsoftonline.com/common/oauth2/v2.0/token';
export const OUTLOOK_SCOPE = 'https://graph.microsoft.com/Mail.ReadWrite https://graph.microsoft.com/Calendars.Read offline_access';

function fnv1a(str) {
  let h = 0x811c9dc5;
  const s = String(str || '');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return ('0000000' + (h >>> 0).toString(36)).slice(-8);
}

export function outlookClientState(raw) {
  const id = String(raw || '').trim();
  if (!id) return 'missing';
  if (id.toLowerCase() === FOREIGN_OUTLOOK_CLIENT_ID) return 'foreign';
  if (!CLIENT_ID_RE.test(id)) return 'invalid';
  return 'ok';
}

export function formEncode(fields) {
  return Object.entries(fields)
    .filter(([, value]) => value != null && value !== '')
    .map(([key, value]) => encodeURIComponent(key) + '=' + encodeURIComponent(String(value)))
    .join('&');
}

const OUTLOOK_HOSTS = new Set([
  'outlook.office.com',
  'outlook.office365.com',
  'outlook.live.com',
  'outlook.cloud.microsoft'
]);

// Graph's webLink opens a popout unless ispopout=0. The popout does not mark
// the inbox item read. The review pane does, which is what Arc's tab open hits
// when the link is already /mail/inbox/id/.
export function outlookReadingPaneUrl(raw) {
  let parsed;
  try {
    parsed = new URL(String(raw || ''));
  } catch (e) {
    return '';
  }
  if (parsed.protocol !== 'https:' || !OUTLOOK_HOSTS.has(parsed.hostname.toLowerCase())) return '';
  const popout = parsed.searchParams.has('ItemID') || parsed.searchParams.get('viewmodel') === 'ReadMessageItem';
  if (popout) parsed.searchParams.set('ispopout', '0');
  return parsed.href;
}

export function graphMessageUrl(messageId) {
  return 'https://graph.microsoft.com/v1.0/me/messages/' + encodeURIComponent(String(messageId || ''));
}

export function graphMessagesUrl(view, top) {
  const count = Number(top) > 0 ? Math.min(Math.floor(Number(top)), 50) : 20;
  // receivedDateTime has to lead $filter or Graph rejects $orderby.
  // Without that sort, $top is the oldest unread, so 2024 sits above 2026.
  const filter = ['receivedDateTime ge 2000-01-01T00:00:00Z', 'isRead eq false'];
  if (view === 'focused' || view === 'other') {
    filter.push("inferenceClassification eq '" + view + "'");
  }
  const query = [
    ['$filter', filter.join(' and ')],
    ['$orderby', 'receivedDateTime desc'],
    ['$select', 'id,subject,bodyPreview,from,receivedDateTime,webLink,conversationId,isRead,inferenceClassification'],
    ['$top', String(count)]
  ];
  const body = query.map(([key, value]) => encodeURIComponent(key) + '=' + encodeURIComponent(value)).join('&');
  return 'https://graph.microsoft.com/v1.0/me/mailFolders/Inbox/messages?' + body;
}

export function graphMessageRow(message, sourceRank) {
  const id = String(message?.id || '');
  const address = message?.from?.emailAddress || {};
  const sender = String(address.name || address.address || 'Unknown');
  const subject = String(message?.subject || '(No subject)');
  const date = String(message?.receivedDateTime || '');
  const ts = Date.parse(date);
  let url = '';
  try {
    const parsed = new URL(String(message?.webLink || ''));
    if (parsed.protocol === 'https:') url = parsed.href;
  } catch (e) {}
  return {
    id: 'outlook:' + fnv1a(id || subject + '|' + sender),
    threadId: id,
    gmailThreadId: '',
    legacyThreadId: '',
    from: sender,
    subject,
    snippet: String(message?.bodyPreview || '').replace(/\s+/g, ' ').trim().slice(0, 200),
    date,
    ts: Number.isFinite(ts) ? ts : 0,
    isUnread: message?.isRead !== true,
    url,
    rowIndex: sourceRank
  };
}

function messageTime(message) {
  const ts = Date.parse(message?.receivedDateTime || '');
  return Number.isFinite(ts) ? ts : 0;
}

function byNewest(a, b) {
  return messageTime(b) - messageTime(a);
}

function dedupedUnread(payload) {
  const list = Array.isArray(payload?.value) ? payload.value : [];
  const seen = new Set();
  const messages = [];
  for (const message of list) {
    if (!message || message.isRead === true) continue;
    const id = String(message.id || '');
    if (id) {
      if (seen.has(id)) continue;
      seen.add(id);
    }
    messages.push(message);
  }
  return messages;
}

function pickUnread(messages, cap) {
  const focused = messages.filter((message) => String(message.inferenceClassification || '').toLowerCase() !== 'other').sort(byNewest);
  const other = messages.filter((message) => String(message.inferenceClassification || '').toLowerCase() === 'other').sort(byNewest);
  if (!focused.length || !other.length) return messages.toSorted(byNewest).slice(0, cap);
  const share = Math.ceil(cap / 2);
  const picked = focused.slice(0, share).concat(other.slice(0, share));
  if (picked.length < cap) {
    const used = new Set(picked);
    const rest = focused.concat(other).filter((message) => !used.has(message)).sort(byNewest);
    picked.push(...rest.slice(0, cap - picked.length));
  }
  return picked.sort(byNewest).slice(0, cap);
}

export function graphUnreadRows(payload, limit) {
  const cap = Number(limit) > 0 ? Number(limit) : 20;
  return pickUnread(dedupedUnread(payload), cap)
    .map((message, index) => graphMessageRow(message, index))
    .sort((a, b) => (b.ts || 0) - (a.ts || 0) || a.rowIndex - b.rowIndex)
    .slice(0, cap);
}

export function outlookScopeAllowsCalendar(scope) {
  return /Calendars\.Read/i.test(String(scope || ''));
}

export function isOutlookCalendarUrl(value) {
  let parsed;
  try {
    parsed = new URL(String(value || ''));
  } catch (e) {
    return false;
  }
  if (parsed.protocol !== 'https:' || !OUTLOOK_HOSTS.has(parsed.hostname.toLowerCase())) return false;
  return /^\/calendar(?:\/|$)/i.test(parsed.pathname);
}

export function outlookCalendarOrigin(value) {
  if (!isOutlookCalendarUrl(value)) return '';
  return new URL(String(value)).origin;
}

export function outlookFamily(value) {
  let host = '';
  try {
    host = new URL(String(value || '')).hostname.toLowerCase();
  } catch (e) {
    host = String(value || '').toLowerCase();
  }
  if (host === 'outlook.live.com' || host.includes('outlook.live')) return 'live';
  if (host === 'outlook.cloud.microsoft' || host.includes('outlook.cloud.microsoft')) return 'cloud';
  if (host === 'outlook.office365.com' || host.includes('outlook.office365')) return 'office365';
  return 'office';
}

export function outlookCalendarComposeUrl(origin) {
  const base = String(origin || '').replace(/\/$/, '');
  if (!/^https:\/\//.test(base)) return '';
  if (outlookFamily(base) === 'live') return base + '/calendar/0/deeplink/compose';
  return base + '/calendar/deeplink/compose';
}

// Same hosts as LiveCalendarUtil.findCallUrl.
const CALL_HOSTS = [
  'meet.google.com',
  'zoom.us',
  'zoom.com',
  'teams.microsoft.com',
  'teams.live.com',
  'webex.com',
  'whereby.com',
  'around.co'
];

function callUrlFrom(...parts) {
  const text = parts.filter(Boolean).join('\n');
  const matches = text.match(/https?:\/\/[^\s<>"']+/gi) || [];
  for (const raw of matches) {
    const url = raw.replace(/[),.;]+$/, '');
    try {
      const host = new URL(url).hostname.replace(/^www\./, '');
      if (CALL_HOSTS.some((known) => host === known || host.endsWith('.' + known))) return url;
    } catch (e) {}
  }
  return '';
}

function datePrefix(value) {
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(String(value || ''));
  return match ? match[1] : '';
}

// Timed Graph values are wall clocks in the Prefer timezone, which this mod sets
// to the machine zone. A trailing Z is already an instant.
function wallToIso(value) {
  const text = String(value || '').trim();
  if (!text) return '';
  if (/[zZ]$/.test(text) || /[+-]\d{2}:\d{2}$/.test(text)) {
    const ms = Date.parse(text.replace(/\.(\d{3})\d+/, '.$1'));
    return Number.isFinite(ms) ? new Date(ms).toISOString() : '';
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?/.exec(text);
  if (!match) return '';
  const date = new Date(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
    Number(match[4]),
    Number(match[5]),
    Number(match[6] || 0)
  );
  return Number.isFinite(date.getTime()) ? date.toISOString() : '';
}

function eventJoinUrl(item) {
  const meeting = item?.onlineMeeting?.joinUrl || item?.onlineMeetingUrl || '';
  if (meeting) {
    try {
      const parsed = new URL(String(meeting));
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.href;
    } catch (e) {}
  }
  return callUrlFrom(item?.location?.displayName, item?.bodyPreview);
}

export function graphCalendarViewUrl(startDateTime, endDateTime, top) {
  const count = Number(top) > 0 ? Math.min(Math.floor(Number(top)), 50) : 50;
  const query = [
    ['startDateTime', String(startDateTime || '')],
    ['endDateTime', String(endDateTime || '')],
    ['$select', 'subject,isAllDay,start,end,webLink,isCancelled,onlineMeeting,location,bodyPreview'],
    ['$top', String(count)]
  ];
  const body = query.map(([key, value]) => encodeURIComponent(key) + '=' + encodeURIComponent(value)).join('&');
  return 'https://graph.microsoft.com/v1.0/me/calendarView?' + body;
}

export function graphCalendarRows(payload) {
  const list = Array.isArray(payload?.value) ? payload.value : [];
  const rows = [];
  for (const item of list) {
    if (!item || item.isCancelled === true) continue;
    const allDay = item.isAllDay === true;
    const start = allDay ? datePrefix(item.start?.dateTime) : wallToIso(item.start?.dateTime);
    const end = allDay ? datePrefix(item.end?.dateTime) : wallToIso(item.end?.dateTime);
    if (!start) continue;
    let htmlLink = '';
    try {
      const parsed = new URL(String(item.webLink || ''));
      if (parsed.protocol === 'https:') htmlLink = parsed.href;
    } catch (e) {}
    rows.push({
      title: String(item.subject || 'Busy'),
      allDay,
      start,
      end,
      htmlLink,
      joinUrl: allDay ? '' : eventJoinUrl(item)
    });
  }
  rows.sort((a, b) => String(a.start).localeCompare(String(b.start)) || String(a.title).localeCompare(String(b.title)));
  return rows;
}

export function authorizeUrl({ clientId, redirectUri, state, challenge }) {
  const query = formEncode({
    client_id: clientId,
    response_type: 'code',
    redirect_uri: redirectUri,
    response_mode: 'query',
    scope: OUTLOOK_SCOPE,
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    prompt: 'select_account'
  });
  return OUTLOOK_AUTHORIZE_URL + '?' + query;
}
