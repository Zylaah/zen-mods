# Zen Integrations

A Zen Browser mod for Sine. Hover an essential or pinned Gmail or Outlook tab to see unread mail. Hover a Google Calendar pin, or an Outlook calendar pin, to see today. Hover a YouTube, Spotify, or Twitch pin after playback starts to control playback.

## Features

- Unread list for Gmail and Outlook in one panel
- Sender, subject, snippet, and date
- Click an item to open it in that tab
- Floating **+** button to start a new message
- Each Firefox container keeps its own mailbox, so one container per account
- Provider sections in settings show the connected account count and per-account actions
- Today's Google or Outlook calendar, with a join pill when a meeting is close
- YouTube, YouTube Music, Spotify, and Twitch playback controls on a pinned or essential tab

Gmail reads the Atom feed with that tab's cookies. Outlook reads Microsoft Graph when `zen-integrations.outlook.clientId` is set to your own app id. Until then, Outlook reads the message list in the loaded tab, and an unloaded pin shows the last saved list.

## Installation (Sine)

1. Remove the old **Live Gmail** mod if it is installed. Both mods register the same Gmail actor. Leave the old one enabled and this panel will not see read-state updates. Also disable the separate **Live Calendar** mod. Calendar now lives in this mod, and leaving both enabled puts two hover listeners on the tab strip.
2. Install [Sine](https://github.com/CosmoCreeper/Sine) on Zen Browser.
3. In Sine, enable unsafe JS and paste `Zylaah/zen-mods/tree/main/zen-integrations`.
4. Restart Zen when prompted.

## Usage

1. Pin Gmail (`mail.google.com`) or Outlook (`outlook.office.com`, `outlook.office365.com`, `outlook.live.com`, or `outlook.cloud.microsoft`) as an essential or pinned tab.
2. Sign in once in that tab so Gmail or Outlook has its own session. Outlook mail and the Outlook day view need your own Microsoft app. Google Calendar needs your own Google app. Both are in [App setup](#app-setup). Without the Microsoft app id, Outlook mail has to be loaded for a new unread list, and the Outlook day view stays empty.
3. Hover the tab. The round cog on the mail and calendar panels offers Refresh, Open, and Turn Off. Turn Off Inbox Previews stops mail panels. Turn Off Calendar Previews stops the day view. **Show hover panels** in the accounts dialog turns mail, calendar, and the media widget back on.
4. Pin YouTube, YouTube Music, a `youtu.be` tab, Spotify, or Twitch. Start playback, then hover the pin. The widget stays up if the video ends, so autoplay can pick up the next item. A discarded tab shows nothing.
5. Click a row to open it. **+** opens compose.
6. Open the settings button on the Zen Integrations card in Sine, or run **Zen Integrations accounts** from the command palette. **Show hover panels** sits at the top of that dialog. Each provider section shows how many accounts are connected, an **Add account** button, and a **…** menu for that provider's app credentials.
7. **Add account** picks a Firefox container. **Connect** on Google starts the Calendar sign-in and enables Gmail for that same container. **Connect** on Outlook starts mail and calendar sign-in. The **…** on an account row renames or removes that account. **Disconnect** hides that account's panels, stops fetching, and deletes its token.
8. A pinned Gmail, Outlook, or Calendar tab that has no account yet appears as a dashed **Detected** row. Connect it to adopt that container; a pinned tab alone never enables an account.

One account per provider per Firefox container. Gmail and Google Calendar share that container's Google account. Outlook's `live`, `office`, `office365`, and `cloud` hosts also share one account per container, so a host change does not create a second account or lose its token.

## App setup

Gmail does not use either app. It reads the Atom feed with the pinned tab's cookies. The Google app is only for Calendar. The Microsoft app is for Outlook's unread list, marking a message read, and the Outlook day view.

### Microsoft Entra app

1. Open [App registrations](https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade) in the Microsoft Entra admin center.
2. Choose **New registration**.
3. Name it whatever you want, for example `Zen Integrations`.
4. Under **Supported account types**, choose **Accounts in any organizational directory and personal Microsoft accounts**.
5. Under **Redirect URI**, choose **Public client/native (mobile & desktop)** and enter `https://login.microsoftonline.com/common/oauth2/nativeclient`.
6. Choose **Register**.
7. On **Overview**, copy **Application (client) ID**.
8. Open **Authentication**. Set **Allow public client flows** to **Yes** and save. Do not create a client secret. This app is a public client and signs in with PKCE.
9. Open **API permissions**, then **Add a permission**, then **Microsoft Graph**, then **Delegated permissions**. Add **Mail.ReadWrite** and **Calendars.Read**. If this is a work tenant and a permission stays ungranted, choose **Grant admin consent**. Personal Microsoft accounts can consent on the sign-in page.
10. In Zen, open **Zen Integrations accounts**. On the Outlook section, open **…**, paste the application id into **App id**, and save. Then choose **Connect** on that account.

Sign-in asks for `Mail.ReadWrite`, `Calendars.Read`, and offline access. Opening a row opens the message in the Outlook tab and sets it read through Graph, because Outlook web itself only marks a message read once you move to another one. A token from before `Mail.ReadWrite` is refused; **Connect** again after adding the permission. A token from before `Calendars.Read` still reads mail. Hovering the calendar pin asks you to reconnect, because a token refresh cannot add a scope.

Pin the Outlook calendar page itself (`/calendar` on `outlook.office.com`, `outlook.office365.com`, `outlook.live.com`, or `outlook.cloud.microsoft`). The mail pin stays the unread list. The day view reads the default calendar only.

### Google Cloud Console app

1. Open [Google Cloud Console](https://console.cloud.google.com/) and create or pick a project.
2. Open **APIs & Services**, then **Library**. Enable **Google Calendar API**.
3. Open **OAuth consent screen**. Choose **External**, then create the app. Add the scope `https://www.googleapis.com/auth/calendar.readonly`. While the app is in **Testing**, add your Google account under **Test users**.
4. Open **Credentials**, then **Create credentials**, then **OAuth client ID**.
5. Set the application type to **Desktop app**. Do not create a Web application client. Sign-in listens on `http://127.0.0.1` with a new port each time, which only a Desktop client allows.
6. Copy the client id and client secret.
7. In Zen, open **Zen Integrations accounts**. On the Google section, open **…**, paste them into **Client id** and **Client secret**, and save. Then choose **Connect** on that account.

**Connect** turns on Calendar for that Firefox container and enables Gmail for the same container. Gmail's unread list still uses the tab's cookies, not this client.

While the consent screen stays in **Testing**, Google expires the refresh token after 7 days and Calendar asks you to reconnect. Publish the app if you want the token to last. `calendar.readonly` is a sensitive scope, so an unverified app shows a warning on sign-in. You can continue past that warning for your own account.

## Preferences

| Preference | Default | Description |
| ---------- | ------- | ----------- |
| `zen-integrations.hover-panels` | `true` | Hover panels for unread mail, the calendar day view, and the media widget. Off leaves fetching and the join pill alone. |
| `zen-integrations.gmail.url` | `mail.google.com` | Gmail domain to detect. `live-gmail.url` is still read if the new pref is unset. |
| `zen-integrations.debug` | `false` | Log to the Browser Console. `live-gmail.debug` is still read if the new pref is unset. |
| `zen-integrations.outlook.clientId` | empty | Your Microsoft app id. Empty keeps the Outlook tab scrape. |
| `live-calendar.google.clientId` | empty | Your Google Desktop client id for the day view. |
| `live-calendar.google.clientSecret` | empty | The secret for that Desktop client. |

## Notes

- The list is the unread inbox. Outlook's Focused and Other views are both included.
- Opening a Gmail row selects the Gmail tab, waits until the inbox is ready, then opens that thread.
- Opening an Outlook Graph row opens the message in the reading pane (`ispopout=0`) and sends `PATCH /me/messages/{id}` with `isRead: true`. A scraped row still clicks the matching conversation.
- Cached rows are stored in `zen-integrations-cache.json` in the profile. An old `live-gmail-cache.json` is read once and treated as Gmail.
- Account records live in `zen-integrations-accounts.json`. Google tokens stay in `live-calendar-google-tokens.json`, and Outlook tokens stay in `zen-integrations-outlook-tokens.json`. Old container-only keys are migrated to account ids on first load.
- Removing an account deletes its record and token. Disconnecting keeps the record, label, and email so the account can reconnect later.
