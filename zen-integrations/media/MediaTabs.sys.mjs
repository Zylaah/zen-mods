const {
  chromeAnimating,
  isEssentialOrPinnedTab,
  isGlanceTab,
  runAfterGlance
} = ChromeUtils.importESModule(
  'chrome://sine/content/zen-integrations/Util.sys.mjs' + new URL(import.meta.url).search
);
const { sessionActive, tabLoaded } = ChromeUtils.importESModule(
  'chrome://sine/content/zen-integrations/media/MediaSession.sys.mjs' + new URL(import.meta.url).search
);

const MEDIA_HOSTS = new Map([
  ['youtube.com', 'YouTube'],
  ['www.youtube.com', 'YouTube'],
  ['m.youtube.com', 'YouTube'],
  ['music.youtube.com', 'YouTube'],
  ['youtu.be', 'YouTube'],
  ['www.youtu.be', 'YouTube'],
  ['spotify.com', 'Spotify'],
  ['www.spotify.com', 'Spotify'],
  ['open.spotify.com', 'Spotify'],
  ['play.spotify.com', 'Spotify'],
  ['twitch.tv', 'Twitch'],
  ['www.twitch.tv', 'Twitch'],
  ['m.twitch.tv', 'Twitch'],
  ['clips.twitch.tv', 'Twitch']
]);

function mediaHost(value) {
  try {
    return new URL(value).hostname.toLowerCase();
  } catch (e) {
    return '';
  }
}

export function isMediaUrl(value) {
  return MEDIA_HOSTS.has(mediaHost(value));
}

export function mediaServiceName(value) {
  return MEDIA_HOSTS.get(mediaHost(value)) || '';
}

const TWITCH_LIVE_HOSTS = new Set(['twitch.tv', 'www.twitch.tv', 'm.twitch.tv']);
const TWITCH_NON_LIVE = ['/videos/', '/video/', '/clip/', '/directory', '/downloads', '/settings', '/inventory', '/wallet', '/subscriptions', '/drops'];

export function isTwitchLiveUrl(value) {
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    if (!TWITCH_LIVE_HOSTS.has(host)) return false;
    const path = url.pathname.toLowerCase();
    if (!path || path === '/') return false;
    return !TWITCH_NON_LIVE.some((part) => path === part || path.startsWith(part) || path.includes(part));
  } catch (e) {
    return false;
  }
}

export class MediaTabs {
  constructor(app) {
    this.app = app;
  }

  get window() {
    return this.app.window;
  }

  get gBrowser() {
    return this.window.gBrowser;
  }

  get document() {
    return this.window.document;
  }

  getUrlHints(tab) {
    const hints = [];
    if (!tab) return hints;
    for (const attr of ['data-url', 'zen-origin-url', 'data-original-url']) {
      const value = tab.getAttribute(attr);
      if (value) hints.push(value);
    }
    const pending = tab.getAttribute('pending');
    if (pending && pending !== 'true') hints.push(pending);
    try {
      const lazy = this.window.SessionStore?.getLazyTabValue(tab, 'url');
      if (lazy) hints.push(lazy);
    } catch (e) {}
    try {
      const spec = tab.linkedBrowser?.currentURI?.spec;
      if (spec) hints.push(spec);
    } catch (e) {}
    return hints;
  }

  isMediaTab(tab) {
    return this.getUrlHints(tab).some((hint) => isMediaUrl(hint));
  }

  serviceName(tab) {
    for (const hint of this.getUrlHints(tab)) {
      const name = mediaServiceName(hint);
      if (name) return name;
    }
    return 'Media';
  }

  isTwitchLiveTab(tab) {
    try {
      const spec = tab?.linkedBrowser?.currentURI?.spec;
      if (spec) return isTwitchLiveUrl(spec);
    } catch (e) {}
    return this.getUrlHints(tab).some((hint) => isTwitchLiveUrl(hint));
  }

  isMediaAnchor(tab) {
    return isEssentialOrPinnedTab(tab) && this.isMediaTab(tab);
  }

  canShow(tab) {
    return this.isMediaAnchor(tab) && tabLoaded(tab) && sessionActive(tab);
  }

  setup() {
    this.refreshAnchors();
    const onChange = (event) => {
      const tab = event?.target;
      if (this.app.panel.isOpen() && tab && tab === this.app.hoveredTab) {
        this.app.panel.syncSession();
      }
      this.scheduleRefresh();
    };
    const container = this.gBrowser?.tabContainer;
    if (container) {
      container.addEventListener('TabAttrModified', onChange);
      container.addEventListener('TabOpen', onChange);
      container.addEventListener('TabClose', onChange);
      container.addEventListener('TabPinned', onChange);
      container.addEventListener('TabUnpinned', onChange);
      container.addEventListener('TabSelect', onChange);
    }
    this.window.addEventListener('TabBrowserDiscarded', onChange);
    this.delegateHover();
  }

  scheduleRefresh() {
    if (!this._afterGlance) this._afterGlance = {};
    runAfterGlance(this.window, this._afterGlance, () => this.refreshAnchors());
  }

  refreshAnchors() {
    if (chromeAnimating(this.window)) {
      this.scheduleRefresh();
      return;
    }
    if (!this.gBrowser?.tabs) return;
    for (const tab of this.gBrowser.tabs) {
      if (isGlanceTab(tab)) continue;
      if (this.canShow(tab)) tab.setAttribute('data-zi-media', 'true');
      else tab.removeAttribute('data-zi-media');
    }
    this.delegateHover();
    if (this.app.panel.isOpen() && this.app.hoveredTab) {
      this.app.panel.syncSession();
    }
  }

  delegateHover() {
    const roots = [
      this.document.querySelector('.zen-essentials-container'),
      this.document.getElementById('zen-essentials'),
      this.document.querySelector('.zen-workspace-pinned-tabs-section'),
      this.document.getElementById('tabbrowser-tabs')
    ];
    const onHover = (event) => {
      const tab = event.target.closest?.('.tabbrowser-tab');
      if (!tab?.hasAttribute('data-zi-media')) return;
      this.app.panel.scheduleShow(tab);
    };
    for (const root of roots) {
      if (!root || root.hasAttribute('data-zi-media-hover')) continue;
      root.setAttribute('data-zi-media-hover', 'true');
      root.addEventListener('mouseover', onHover, true);
      root.addEventListener('mouseout', (event) => {
        const tab = event.target.closest?.('.tabbrowser-tab');
        if (!tab?.hasAttribute('data-zi-media') && this.app.hoveredTab !== tab) return;
        const next = event.relatedTarget?.closest?.('.tabbrowser-tab');
        if (next === tab) return;
        this.app.panel.scheduleHide();
      }, true);
    }
  }

  focusTab(tab) {
    if (!tab || !this.gBrowser) return;
    try {
      if (this.window.gZenWorkspaces?.switchTabIfNeeded) {
        this.window.gZenWorkspaces.switchTabIfNeeded(tab);
      } else if (this.gBrowser.selectedTab !== tab) {
        this.gBrowser.selectedTab = tab;
      }
    } catch (e) {
      try { this.gBrowser.selectedTab = tab; } catch (err) {}
    }
    this.app.panel.hide();
  }
}
