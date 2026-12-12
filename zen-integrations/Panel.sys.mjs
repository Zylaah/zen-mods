const {
  CONFIG,
  XUL_NS,
  disablePreview,
  hoverPanelsEnabled,
  isPinnedStripTab
} = ChromeUtils.importESModule(
  'chrome://sine/content/zen-integrations/Util.sys.mjs' + new URL(import.meta.url).search
);
const { normalizeOutlookFields } = ChromeUtils.importESModule(
  'chrome://sine/content/zen-integrations/providers/OutlookDate.sys.mjs' + new URL(import.meta.url).search
);
const { isExpired } = ChromeUtils.importESModule(
  'chrome://sine/content/zen-integrations/Accounts.sys.mjs' + new URL(import.meta.url).search
);

function formatDate(dateString) {
  if (!dateString) return '';
  try {
    let cleanDate = dateString.trim();
    const timeMatch = cleanDate.match(/^(.+?)\s+\d{1,2}[\/:]\d{1,2}/);
    if (timeMatch) cleanDate = timeMatch[1].trim();
    const parsed = Date.parse(cleanDate);
    if (!Number.isNaN(parsed)) {
      return new Date(parsed).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    }
    const monthDayMatch = cleanDate.match(/(\w+)\s+(\d{1,2})/i);
    if (monthDayMatch) return monthDayMatch[1] + ' ' + monthDayMatch[2];
    return cleanDate;
  } catch (e) {
    return dateString;
  }
}

const OPTIONS_ICON = `<svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 0 0 2.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 0 0 1.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 0 0-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 0 0-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 0 0-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 0 0-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 0 0 1.066-2.573c-.94-1.543.826-3.31 2.37-2.37c1 .608 2.296.07 2.572-1.065z"/><path d="M9 12a3 3 0 1 0 6 0a3 3 0 0 0-6 0"/></svg>`;

function mailItem(document, { from, date, subject, snippet, unread }) {
  const el = document.createElement('div');
  el.className = unread ? 'zi-item zi-unread' : 'zi-item';
  const header = document.createElement('div');
  header.className = 'zi-item-header';
  const fromEl = document.createElement('span');
  fromEl.className = 'zi-from';
  fromEl.textContent = from;
  const dateEl = document.createElement('span');
  dateEl.className = 'zi-date';
  dateEl.textContent = date;
  header.append(fromEl, dateEl);
  const subjectEl = document.createElement('div');
  subjectEl.className = 'zi-subject';
  subjectEl.textContent = subject;
  const wrap = document.createElement('div');
  wrap.className = 'zi-snippet-wrap';
  const snippetEl = document.createElement('div');
  snippetEl.className = 'zi-snippet';
  snippetEl.textContent = snippet;
  wrap.append(snippetEl);
  el.append(header, subjectEl, wrap);
  return el;
}

export class ZenPanel {
  constructor(app) {
    this.app = app;
    try {
      const hideIfOff = () => {
        if (!hoverPanelsEnabled('mail')) this.hide();
      };
      Services.prefs.addObserver(CONFIG.HOVER_PANELS_PREF, hideIfOff);
      Services.prefs.addObserver(CONFIG.MAIL_PANELS_PREF, hideIfOff);
    } catch (e) {}
  }

  get document() {
    return this.app.window.document;
  }

  isOpen() {
    try {
      return this.app.panelElement?.state === 'open';
    } catch (e) {
      return false;
    }
  }

  shouldShowLoadProgress(contextKey) {
    const app = this.app;
    if (app.activePanelContextKey !== contextKey || !this.isOpen()) return false;
    return app.currentEmails.length === 0 && app.cachedEmails.length === 0;
  }

  create() {
    const app = this.app;
    if (app.panelElement) return;
    const document = this.document;

    const panel = document.createElementNS(XUL_NS, 'panel');
    panel.id = CONFIG.PANEL_ID;
    panel.setAttribute('type', 'arrow');
    panel.setAttribute('nonnativepopover', 'true');
    panel.setAttribute('orient', 'vertical');
    panel.setAttribute('side', 'left');
    panel.setAttribute('noautohide', 'true');
    panel.setAttribute('level', 'top');

    const content = document.createElement('div');
    content.className = 'zi-content';
    const loading = document.createElement('div');
    loading.className = 'zi-loading';
    loading.textContent = 'Loading unread mail...';
    const emails = document.createElement('div');
    emails.className = 'zi-emails';
    const error = document.createElement('div');
    error.className = 'zi-error';
    error.style.display = 'none';
    error.addEventListener('click', (event) => {
      if (error.dataset.signin !== '1') return;
      event.preventDefault();
      event.stopPropagation();
      this.startSignIn();
    });
    content.appendChild(loading);
    content.appendChild(emails);

    const wrapper = document.createElement('div');
    wrapper.className = 'zi-wrapper';
    const actions = document.createElement('div');
    actions.className = 'zi-actions';
    const optionsButton = document.createElement('button');
    optionsButton.type = 'button';
    optionsButton.className = 'zi-options';
    optionsButton.title = 'Options';
    optionsButton.setAttribute('aria-label', 'Options');
    optionsButton.setAttribute('aria-haspopup', 'menu');
    optionsButton.innerHTML = OPTIONS_ICON;
    const composeButton = document.createElement('button');
    composeButton.type = 'button';
    composeButton.className = 'zi-compose';
    composeButton.setAttribute('aria-label', 'New message');
    composeButton.title = 'New message';
    composeButton.innerHTML = `<svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="8" y1="2" x2="8" y2="14"/><line x1="2" y1="8" x2="14" y2="8"/></svg>`;
    composeButton.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      app.tabs.openCompose();
    });
    const popup = document.createElementNS(XUL_NS, 'menupopup');
    popup.className = 'zi-options-menu';
    for (const [action, label] of [
      ['refresh', 'Refresh'],
      ['home', 'Open'],
      ['disable', 'Turn Off Inbox Previews']
    ]) {
      const item = document.createElementNS(XUL_NS, 'menuitem');
      item.setAttribute('data-action', action);
      item.setAttribute('label', label);
      popup.appendChild(item);
    }
    this.optionsPopup = popup;
    optionsButton.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.openOptions(optionsButton);
    });
    popup.addEventListener('command', (event) => {
      const action = event.target?.getAttribute?.('data-action');
      if (action === 'refresh') this.refreshOpen();
      else if (action === 'home') this.openHome();
      else if (action === 'disable') this.turnOff();
    });
    popup.addEventListener('popuphidden', () => {
      if (this.closing || !this.isOpen()) return;
      this.scheduleHide();
    });
    actions.append(optionsButton, composeButton);

    wrapper.appendChild(error);
    wrapper.appendChild(content);
    wrapper.appendChild(actions);
    panel.appendChild(wrapper);
    document.documentElement.appendChild(panel);
    document.documentElement.appendChild(popup);

    panel.addEventListener('mouseenter', () => {
      if (app.hideTimer) {
        app.window.clearTimeout(app.hideTimer);
        app.hideTimer = null;
      }
    });
    panel.addEventListener('mouseleave', () => this.scheduleHide());
    panel.addEventListener('popuphidden', () => this.unpinCompactChrome());

    app.panelElement = panel;
    this.updateTheme();
    this.watchThemeChanges();
  }

  updateTheme() {
    const panel = this.app.panelElement;
    if (!panel) return;
    const document = this.document;
    const win = this.app.window;
    let isDark = false;
    try {
      const zenDark = document.documentElement.getAttribute('zen-should-be-dark-mode');
      if (zenDark === 'true') isDark = true;
      else if (zenDark === 'false') isDark = false;
      else {
        const zenScheme = Services.prefs.getIntPref('zen.view.window.scheme', 2);
        if (zenScheme === 0) isDark = true;
        else if (zenScheme === 1) isDark = false;
        else isDark = win.matchMedia?.('(prefers-color-scheme: dark)').matches;
      }
    } catch (e) {
      isDark = win.matchMedia?.('(prefers-color-scheme: dark)').matches;
    }
    if (isDark) panel.setAttribute('data-theme', 'dark');
    else panel.removeAttribute('data-theme');
  }

  watchThemeChanges() {
    const win = this.app.window;
    if (win.matchMedia) {
      win.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => this.updateTheme());
    }
    try {
      Services.prefs.addObserver('zen.view.window.scheme', () => this.updateTheme(), false);
    } catch (e) {}
    const observer = new win.MutationObserver(() => this.updateTheme());
    observer.observe(this.document.documentElement, {
      attributes: true,
      attributeFilter: ['zen-should-be-dark-mode', 'data-theme']
    });
  }

  getCompactPinTarget(tab) {
    const document = this.document;
    if (tab) {
      const inner = tab.querySelector('.tab-content, .tab-icon-stack');
      if (inner) return inner;
      const strip = tab.closest(
        '#zen-essentials, .zen-essentials-container, .zen-workspace-pinned-tabs-section'
      );
      if (strip) return strip;
    }
    return (
      document.getElementById('zen-essentials') ||
      document.querySelector('.zen-essentials-container') ||
      document.querySelector('.zen-workspace-pinned-tabs-section')
    );
  }

  pinCompactChrome(tab) {
    const target = this.getCompactPinTarget(tab);
    if (this.app.compactPinTarget && this.app.compactPinTarget !== target) this.unpinCompactChrome();
    if (!target) return;
    this.app.compactPinTarget = target;
    target.setAttribute('open', 'true');
    target.setAttribute('data-zi-compact-pin', 'true');
  }

  unpinCompactChrome() {
    const target = this.app.compactPinTarget;
    if (!target) return;
    if (target.hasAttribute('data-zi-compact-pin')) {
      target.removeAttribute('open');
      target.removeAttribute('data-zi-compact-pin');
    }
    this.app.compactPinTarget = null;
  }

  getFolderStylePopupOptions() {
    const isRightSide = !!this.app.window.gZenVerticalTabsManager?._prefsRightSide;
    const rows = Math.min(
      Math.max((this.app.currentEmails.length || this.app.cachedEmails.length || 0) + 1, 1),
      6
    );
    return {
      position: isRightSide ? 'topleft topright' : 'topright topleft',
      x: isRightSide ? -10 : 10,
      y: (rows * 48) / -2
    };
  }

  openAt(tab) {
    const panel = this.app.panelElement;
    if (!panel) return;
    const document = this.document;
    if (isPinnedStripTab(tab)) {
      const isRightSide = !!this.app.window.gZenVerticalTabsManager?._prefsRightSide;
      panel.setAttribute('side', isRightSide ? 'right' : 'left');
      const anchor = tab?.querySelector('.tab-content, .tab-icon-stack') || tab;
      panel.openPopup(anchor || document.documentElement, this.getFolderStylePopupOptions());
      return;
    }
    panel.setAttribute('side', 'left');
    const tabHeight = tab ? tab.getBoundingClientRect().height : 0;
    panel.openPopup(tab || document.documentElement, 'end_before', 4, tabHeight);
  }

  cancelShowTimer() {
    if (this.app.showTimer) {
      this.app.window.clearTimeout(this.app.showTimer);
      this.app.showTimer = null;
    }
    this.app.pendingShowTab = null;
  }

  optionsOpen() {
    const state = this.optionsPopup?.state;
    return state === 'open' || state === 'showing';
  }

  providerName() {
    const id = this.app.tabs.providerFor(this.app.hoveredTab)?.id
      || this.app.providerForKey(this.app.activePanelContextKey)?.id;
    return id === 'outlook' ? 'Outlook' : 'Gmail';
  }

  openOptions(anchor) {
    const popup = this.optionsPopup;
    if (!popup) return;
    if (this.app.hideTimer) {
      this.app.window.clearTimeout(this.app.hideTimer);
      this.app.hideTimer = null;
    }
    popup.querySelector('[data-action="home"]')?.setAttribute('label', `Open ${this.providerName()}`);
    popup.openPopup(anchor, 'before_end', 0, -4);
  }

  refreshOpen() {
    const tab = this.app.hoveredTab;
    if (tab) this.app.scan.requestScan(tab, { force: true });
  }

  openHome() {
    const app = this.app;
    const tab = app.hoveredTab;
    const provider = app.tabs.providerFor(tab) || app.providerForKey(app.activePanelContextKey);
    const url = provider?.homeUrl?.(app.tabs.getUrlHints(tab)) || '';
    if (!tab || !url) return;
    if (app.tabs.gBrowser && app.tabs.gBrowser.selectedTab !== tab) app.tabs.gBrowser.selectedTab = tab;
    app.tabs.loadMailUrl(tab.linkedBrowser, url);
    this.hide();
  }

  turnOff() {
    disablePreview('mail');
    this.hide();
  }

  scheduleShow(tab) {
    if (!hoverPanelsEnabled('mail')) {
      this.cancelShowTimer();
      if (this.isOpen()) this.hide();
      return;
    }
    if (!tab || !this.app.tabs.isAnchor(tab)) return;
    if (this.app.hideTimer) {
      this.app.window.clearTimeout(this.app.hideTimer);
      this.app.hideTimer = null;
    }
    if (this.isOpen() && this.app.hoveredTab === tab) return;
    if (this.isOpen()) this.hide();
    if (this.app.pendingShowTab === tab && this.app.showTimer) return;
    this.cancelShowTimer();
    this.app.pendingShowTab = tab;
    this.app.showTimer = this.app.window.setTimeout(() => {
      this.app.showTimer = null;
      this.app.pendingShowTab = null;
      if (!tab.matches(':hover')) return;
      this.show(tab);
    }, CONFIG.HOVER_DELAY_MS);
  }

  show(tab) {
    const app = this.app;
    const provider = app.tabs.providerFor(tab);
    if (!provider || !app.tabs.isAnchor(tab)) {
      this.hide();
      return;
    }
    const contextKey = provider.contextKey(tab, app.tabs.getUrlHints(tab));
    app.cache.activate(contextKey);
    app.hoveredTab = tab;
    if (!app.panelElement) this.create();
    this.updateTheme();
    if (app.hideTimer) {
      app.window.clearTimeout(app.hideTimer);
      app.hideTimer = null;
    }
    this.pinCompactChrome(tab);
    this.openAt(tab);
    this.updateDisplay();
    app.scan.requestScan(tab, { force: false });
  }

  scheduleHide() {
    if (this.optionsOpen()) return;
    if (this.app.hideTimer) this.app.window.clearTimeout(this.app.hideTimer);
    const delayMs = this.app.scanInProgress ? 350 : 200;
    this.app.hideTimer = this.app.window.setTimeout(() => {
      this.app.hideTimer = null;
      if (this.optionsOpen()) return;
      if (this.app.hoveredTab?.matches(':hover')) return;
      if (this.app.pendingShowTab?.matches(':hover')) return;
      if (this.app.panelElement?.matches(':hover')) return;
      this.hide();
    }, delayMs);
  }

  hide() {
    if (this.closing) return;
    this.closing = true;
    if (this.app.hideTimer) {
      this.app.window.clearTimeout(this.app.hideTimer);
      this.app.hideTimer = null;
    }
    this.cancelShowTimer();
    try { this.optionsPopup?.hidePopup(); } catch (e) {}
    this.app.cache.persistActive(this.app.activePanelContextKey);
    this.unpinCompactChrome();
    if (this.app.panelElement) this.app.panelElement.hidePopup();
    this.app.hoveredTab = null;
    this.closing = false;
  }

  startSignIn() {
    const app = this.app;
    const key = app.activePanelContextKey;
    const provider = app.providerForKey(key);
    const hovered = app.hoveredTab;
    const tab =
      (hovered && app.tabs.isAnchor(hovered, key) ? hovered : null) ||
      app.tabs.findAnchor(key) ||
      app.tabs.resolveTarget(key);
    if (!tab) return;
    if (provider?.beginSignIn) {
      provider.beginSignIn(app, tab);
      return;
    }
    if (app.tabs.gBrowser && app.tabs.gBrowser.selectedTab !== tab) {
      app.tabs.gBrowser.selectedTab = tab;
    }
    const url = provider?.homeUrl?.(app.tabs.getUrlHints(tab)) || '';
    if (url && !app.tabs.isLoadedMailBrowser(tab)) {
      app.tabs.loadMailUrl(tab.linkedBrowser, url);
    }
    this.hide();
  }

  showError(message, options) {
    const panel = this.app.panelElement;
    if (!panel) return;
    const el = panel.querySelector('.zi-error');
    const loading = panel.querySelector('.zi-loading');
    if (el) {
      el.textContent = message;
      el.dataset.signin = options?.signin ? '1' : '';
      el.style.display = 'block';
    }
    if (loading) loading.style.display = 'none';
  }

  hideError() {
    const el = this.app.panelElement?.querySelector('.zi-error');
    if (!el) return;
    el.style.display = 'none';
    el.dataset.signin = '';
    el.textContent = '';
  }

  accountButton(container, label, onClick) {
    const button = this.document.createElement('button');
    button.type = 'button';
    button.className = 'zi-reconnect';
    button.textContent = label;
    button.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      onClick();
    });
    container.appendChild(button);
  }

  updateDisplay() {
    const app = this.app;
    const document = this.document;
    const panel = app.panelElement;
    if (!panel) return;
    this.hideError();
    const emailsContainer = panel.querySelector('.zi-emails');
    const loadingContainer = panel.querySelector('.zi-loading');
    const composeBtn = panel.querySelector('.zi-compose');
    if (!emailsContainer) return;

    const emailsToShow = app.currentEmails.length > 0 ? app.currentEmails : app.cachedEmails;
    const setComposeVisible = (visible) => {
      if (composeBtn) composeBtn.style.display = visible ? '' : 'none';
    };
    const awaitingFirstScan = app.loadScansInFlight.has(app.activePanelContextKey);
    if ((app.scanInProgress || awaitingFirstScan) && emailsToShow.length === 0) {
      if (loadingContainer) loadingContainer.style.display = 'block';
      emailsContainer.replaceChildren();
      setComposeVisible(false);
      return;
    }

    if (loadingContainer) loadingContainer.style.display = 'none';
    emailsContainer.replaceChildren();

    const provider = app.providerForKey(app.activePanelContextKey);
    const anchor = app.hoveredTab || app.tabs.findAnchor(app.activePanelContextKey);
    if (provider?.id === 'outlook' && isExpired(app.activePanelContextKey)) {
      this.accountButton(emailsContainer, 'Reconnect Outlook', () => provider.beginSignIn(app, anchor));
      setComposeVisible(false);
      return;
    }
    if (provider?.id === 'gmail' && app.mailSession.has(app.activePanelContextKey)) {
      this.accountButton(emailsContainer, 'Open Gmail', () => this.startSignIn());
      setComposeVisible(false);
      return;
    }

    if (emailsToShow.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'zi-empty';
      empty.textContent = 'No unread mail';
      emailsContainer.replaceChildren(empty);
      setComposeVisible(false);
      return;
    }

    setComposeVisible(true);
    for (const email of emailsToShow) {
      const outlook = String(app.activePanelContextKey || '').startsWith('outlook:');
      const fields = outlook ? normalizeOutlookFields(email) : email;
      const from = String(email.from || '').replace(/<[^>]*>/g, '').trim();
      const el = mailItem(document, {
        from,
        date: formatDate(fields.date),
        subject: email.subject || '(No subject)',
        snippet: fields.snippet || '',
        unread: !!email.isUnread
      });
      el.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        app.tabs.openEmail(email);
      });
      emailsContainer.appendChild(el);
    }
  }
}
