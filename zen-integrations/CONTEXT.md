# Zen Integrations — LLM Context

> Version `1.6.0` (`theme.json` and `@version` in `zen-integrations.uc.js`).
> One Sine mod. Gmail and Outlook unread panels, a Google or Outlook calendar day view, and a playback widget for YouTube, Spotify, and Twitch. Multiple accounts are supported through Firefox containers, one account per provider per container. Gmail has no OAuth. Outlook Graph uses this mod's own Microsoft app id for mail and calendar. Google Calendar uses this install's own Google desktop client. YouTube, Spotify, and Twitch have no account.

## What it does

Hover an essential or pinned Gmail or Outlook tab. A XUL panel lists unread mail for that tab's Firefox container. Click opens the message in that tab. **+** opens compose. Hover a Google Calendar pin, or an Outlook pin whose path contains `/calendar`, for today's events and the join pill. An Outlook mail pin stays the unread panel. Hover a pinned or essential YouTube, Spotify, or Twitch tab after playback has started for a music widget: artwork, title, channel, previous, play/pause, next, and a scrubber.

Gmail source: `https://mail.google.com/mail/u/N/feed/atom` with that container's cookies. XML is parsed in chrome. Do not navigate a tab to `/feed/atom` (HTTP Basic auth).

Outlook source: Microsoft Graph when `zen-integrations.outlook.clientId` is this install's own app id. The scope is `Mail.ReadWrite`, `Calendars.Read`, and `offline_access`. Refresh keeps the scopes already stored on the token. A mail token from before `Calendars.Read` still reads mail, and the calendar panel asks for a reconnect. Opening a Graph row navigates the Outlook tab to the message web link (`ispopout=0`) and PATCHes `isRead: true`. Outlook web alone does not mark it read on open. A 403 means the token lacks `Mail.ReadWrite`; the account message asks for a reconnect. Sign-in is an auth-code tab with PKCE. The redirect is `https://login.microsoftonline.com/common/oauth2/nativeclient`. Tokens sit in `<profile>/zen-integrations-outlook-tokens.json`, one entry per account id; a token in the same container is reused across Outlook host families. Unread mail is `GET /v1.0/me/mailFolders/Inbox/messages` twice: `receivedDateTime ge 2000-01-01T00:00:00Z and isRead eq false and inferenceClassification eq 'focused'`, and the same filter with `'other'`. Both use `$orderby=receivedDateTime desc`. One `isRead eq false` page omits the Focused tab, and `$top` without that sort returns the oldest unread. A click loads the message `webLink`. Arc's client id `74d1363b-cbb0-4149-9619-f1594fefa6f4` is refused. With no client id, the `ZenOutlook` actor still reads the loaded tab's message list, and a click still selects that conversation. An unloaded tab keeps the saved rows.

## Layout

```
zen-integrations/
├── zen-integrations.uc.js     # bootstrap, registers the Gmail actor
├── App.sys.mjs                # per-window state, provider list
├── Accounts.sys.mjs           # per-account records, migration, lookups
├── Settings.sys.mjs           # provider sections, account rows, sign-in
├── Util.sys.mjs               # prefs, cookies, HTTP
├── Scan.sys.mjs               # poll, cache, apply
├── Cache.sys.mjs              # profile JSON
├── Panel.sys.mjs              # XUL popup
├── Tabs.sys.mjs               # pin match, hover, Gmail open-thread
├── providers/Gmail.sys.mjs
├── providers/Outlook.sys.mjs
├── providers/OutlookGraph.sys.mjs
├── providers/OutlookAuth.sys.mjs
├── calendar/                  # day view, pill, Google sign-in
├── media/                     # YouTube, Spotify, and Twitch hover widget
├── GmailFrame.js              # inbox read-state in the Gmail tab
├── actors/LiveGmailParent.sys.mjs
├── actors/LiveGmailChild.sys.mjs
├── chrome.css
└── theme.json
```

Modules load from `chrome://sine/content/zen-integrations/…`. Sine maps the mod id. Bootstrap adds `?v=Date.now()` so a reload does not keep a stale module. Actor registration is process-wide. A second window hits `NotSupportedError` and reuses the actor.

The actor name stays `LiveGmail`. The child class must stay `LiveGmailChild`. It only matches `mail.google.com`. The parent calls `window.zenIntegrations`. Do not leave the old Live Gmail mod enabled: it registers the same actor and points it at `window.liveGmail`.

## Adding a mailbox

Add a provider object with `id`, `label`, `signInMessage`, `matches`, `contextKey`, `cacheToken`, `homeUrl`, `composeUrl`, and `fetchUnread`. Put it in the `providers` array in `App.sys.mjs`. Add the id to `PROVIDER_IDS` in `Util.sys.mjs` so cache keys are not rewritten as Gmail. No other registry.

`fetchUnread(app, tab, hints)` returns the same row shape Gmail uses: `id`, `threadId`, `from`, `subject`, `snippet`, `date`, `ts`, `isUnread`, `url`. Throw an error with `signin: true` when the container has no session.

Context keys are `gmail:<container>` and `outlook:<family>:<container>`. Family is `office`, `office365`, `live`, or `cloud`. Cache file: `<profile>/zen-integrations-cache.json`. On first run, `live-gmail-cache.json` is read and its keys become `gmail:<container>`.

Account ids reuse those keys: Google is `gmail:<container>` with provider `google`; Outlook is `outlook:<family>:<container>` with provider `outlook`. There is one account per provider per container. `resolveAccountId` falls back to any account of the same provider in the same container, so an Outlook host change from `live` to `office` keeps the same account and token. Disconnecting a Google account hides both its Gmail panel and its Calendar view because both read `isEnabled('gmail:<container>')`.

## Gmail open path

Clicking Gmail does not only load the permalink. `Tabs.sys.mjs` waits for the inbox actor (`LiveGmail:InboxReady`), then `LiveGmail:OpenThread`. The frame script `GmailFrame.js` reports rows the user opened so they drop off the list. An Outlook Graph row loads its `webLink`. A scraped row still asks the `ZenOutlook` actor to click that conversation.

## Prefs

- `zen-integrations.hover-panels` (default on; the accounts dialog has the switch. Off hides the mail, calendar, and media hover panels. Turning it on brings them back. Fetching and the join pill stay)
- `zen-integrations.mail-panels` and `zen-integrations.calendar-panels` (default on; the panel cog's Turn Off sets one of them)
- `zen-integrations.debug`
- `zen-integrations.gmail.url` (falls back to `live-gmail.url`)
- `zen-integrations.outlook.clientId` (empty keeps the tab scrape)

Poll interval is `CONFIG.POLL_MS` (60 seconds), not a pref.

## Calendar

The day view is not a mailbox provider. `App.sys.mjs` owns a `LiveCalendar` next to the mail panel. Hovering a Calendar pin opens `#live-calendar-panel`. Hovering a mail pin still opens `#zi-panel`. Modules live in `calendar/`. The join pill is `data-zi-calendar` plus `.live-calendar-pill`.

## Media

The media widget is not a mailbox provider. `App.sys.mjs` owns a `MediaHover` next to the calendar. Hovering a pinned or essential YouTube, Spotify, or Twitch tab opens `#zi-media-panel` only when the tab is loaded and `browsingContext.mediaController` is active. Pause still counts. A discarded tab shows nothing. YouTube hosts are `youtube.com`, `m.youtube.com`, `music.youtube.com`, and `youtu.be`. Spotify hosts are `open.spotify.com`, `play.spotify.com`, `spotify.com`, and `www.spotify.com`. Twitch hosts are `twitch.tv`, `www.twitch.tv`, `m.twitch.tv`, and `clips.twitch.tv`. The widget reads the tab media session: title, artist, artwork, play state, position, and supported keys. `getPositionState()` is the last position the page reported, so the scrubber follows `positionstatechange` and advances locally while the session is playing, the same way Zen's media card does. Play, pause, previous, next, and seek go through that controller. After a video ends the open widget stays, with controls disabled, until the pointer leaves. Autoplay on the same tab starts a new session and refreshes the widget. Duration of 900000 seconds or more hides the scrubber. A Twitch live channel page replaces the scrubber with a LIVE badge and a placeholder bar. Twitch VODs and clips keep the scrubber. The scrubber and the LIVE bar end 4 px short of the body's right edge, so the duration lines up with the next icon. There is no cog, no account, and no page actor. `data-zi-media` marks a tab that can open the widget. The title, channel, controls, and scrubber sit in the same 72 px height as the thumbnail. The scrubber aligns with the bottom of the thumbnail. Previous, play, and next sit at the right as icon-only controls, halfway between the thumbnail midline and the title block. A title that does not fit scrolls back and forth while the widget is open, using the same motion as Zen's media card.

Google prefs stay `live-calendar.google.clientId` and `live-calendar.google.clientSecret`. Google tokens stay in `<profile>/live-calendar-google-tokens.json`, keyed by `gmail:<container>`; old container-only keys are migrated on load. The day cache stays `<profile>/live-calendar-cache.json`, keyed by `google:<container>` or `outlook:<container>`. Old numeric keys migrate to `google:`. Account state and tokens stay `gmail:<container>` for Google and `outlook:<family>:<container>` for Outlook. Arc's Google client id is refused. Disable the separate Live Calendar mod so the tab strip does not get a second hover listener.

Outlook calendar uses the Outlook account token. `GET /v1.0/me/calendarView` reads the default calendar for the local day, with `Prefer: outlook.timezone` set to the machine zone. All-day rows are `YYYY-MM-DD`. Timed rows are UTC instants. Join uses `onlineMeeting.joinUrl`, then the same call-host scan. `+` opens that host's calendar compose page. A 403 or a stored scope without `Calendars.Read` shows Reconnect and does not expire the mail token.

## Accounts

Account records live in `<profile>/zen-integrations-accounts.json` as `{ version: 2, accounts: { [id]: record } }`. A record holds `provider`, `enabled`, `expired`, `hasToken`, `email`, `label`, `contextKey`, and `message`. `Accounts.sys.mjs` owns load, save, migration, `resolveAccountId`, and the per-account setters. On first load it merges the old flat `google` / `outlook` records with any Google and Outlook token entries. A token entry counts as connected evidence, so it sets `enabled` and `hasToken`.

Settings (`Settings.sys.mjs`) groups rows by provider. The section header shows `<Provider> (N connected)` with **Add account** and a **…** menu for the provider's app credentials. Each account row has Connect/Reconnect/Connect calendar, Disconnect, and a **…** menu for rename and remove. **Add account** lists Firefox containers plus any container visible in an open tab, and warns that a container already holds one account. A pinned Gmail, Outlook, or Calendar tab without a record is listed as a dashed **Detected** row; nothing is enabled until Connect is pressed.

Provider credentials are global: `live-calendar.google.clientId` / `live-calendar.google.clientSecret` and `zen-integrations.outlook.clientId`. Per-account sign-in opens or reuses a tab in that account's container. Google sign-in enables the Google account, which turns on Gmail for the same container; Outlook sign-in marks the Outlook account for that container. Removing an account disconnects it and deletes its record and token. Disconnecting keeps the record and profile text. `preferences.json` is what puts the settings button on the mod card. That button, and the command palette entry **Zen Integrations accounts**, open the same dialog. A disabled account does not open a panel, does not fetch, and does not read cookies. An expired Outlook or calendar token keeps the account enabled and the panel shows Reconnect. Gmail stays on Atom, so an expired Calendar token does not stop Gmail. A signed-out Gmail container shows Open Gmail, which focuses that tab.
