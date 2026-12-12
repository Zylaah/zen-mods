const { CONFIG: MAIL_CONFIG, disablePreview, hoverPanelsEnabled } = ChromeUtils.importESModule(
  'chrome://sine/content/zen-integrations/Util.sys.mjs' + new URL(import.meta.url).search
);
const {
  CONFIG,
  XUL_NS,
  canJoin,
  eventBelongsToToday,
  eventEndMs,
  eventStartMs,
  formatClock,
  isPinnedCalendarTab,
  localDay
} = ChromeUtils.importESModule(
  'chrome://sine/content/zen-integrations/calendar/LiveCalendarUtil.sys.mjs' + new URL(import.meta.url).search
);

const { outlookCalendarOrigin, outlookFamily } = ChromeUtils.importESModule(
  'chrome://sine/content/zen-integrations/providers/OutlookGraph.sys.mjs' + new URL(import.meta.url).search
);

const OPTIONS_ICON = `<svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 0 0 2.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 0 0 1.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 0 0-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 0 0-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 0 0-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 0 0-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 0 0 1.066-2.573c-.94-1.543.826-3.31 2.37-2.37c1 .608 2.296.07 2.572-1.065z"/><path d="M9 12a3 3 0 1 0 6 0a3 3 0 0 0-6 0"/></svg>`;

const HTML_NS = 'http://www.w3.org/1999/xhtml';
const SVG_NS = 'http://www.w3.org/2000/svg';
const HOUR_PX = 50;
const MIN_BLOCK_PX = 28;
const VIEW_PX = 300;

export class LiveCalendarPanel {
  constructor(app) {
    this.app = app;
    try {
      const hideIfOff = () => {
        if (!hoverPanelsEnabled('calendar')) this.hide();
      };
      Services.prefs.addObserver(MAIL_CONFIG.HOVER_PANELS_PREF, hideIfOff);
      Services.prefs.addObserver(MAIL_CONFIG.CALENDAR_PANELS_PREF, hideIfOff);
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

  html(tag, className, text) {
    const node = this.document.createElementNS(HTML_NS, tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  iconButton(className, title, paths, onClick) {
    const button = this.html('button', className);
    button.type = 'button';
    button.title = title;
    button.setAttribute('aria-label', title);
    const svg = this.document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('width', '16');
    svg.setAttribute('height', '16');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('aria-hidden', 'true');
    for (const d of paths) {
      const path = this.document.createElementNS(SVG_NS, 'path');
      path.setAttribute('d', d);
      path.setAttribute('fill', 'none');
      path.setAttribute('stroke', 'currentColor');
      path.setAttribute('stroke-width', '1.5');
      path.setAttribute('stroke-linecap', 'round');
      path.setAttribute('stroke-linejoin', 'round');
      svg.appendChild(path);
    }
    button.appendChild(svg);
    button.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      onClick();
    });
    return button;
  }

  create() {
    if (this.app.panelElement) return;
    const document = this.document;
    const panel = document.createElementNS(XUL_NS, 'panel');
    panel.id = CONFIG.PANEL_ID;
    panel.setAttribute('type', 'arrow');
    panel.setAttribute('nonnativepopover', 'true');
    panel.setAttribute('orient', 'vertical');
    panel.setAttribute('side', 'left');
    panel.setAttribute('noautohide', 'true');
    panel.setAttribute('level', 'top');

    const wrapper = this.html('div', 'live-calendar-wrapper');
    const scroll = this.html('div', 'live-calendar-scroll');
    const actions = this.html('div', 'live-calendar-actions');
    const optionsButton = this.html('button', 'live-calendar-options');
    optionsButton.type = 'button';
    optionsButton.title = 'Options';
    optionsButton.setAttribute('aria-label', 'Options');
    optionsButton.setAttribute('aria-haspopup', 'menu');
    optionsButton.innerHTML = OPTIONS_ICON;
    optionsButton.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.openOptions(optionsButton);
    });
    const popup = this.document.createElementNS(XUL_NS, 'menupopup');
    popup.className = 'zi-options-menu';
    for (const [action, label] of [
      ['refresh', 'Refresh'],
      ['home', 'Open'],
      ['disable', 'Turn Off Calendar Previews']
    ]) {
      const item = this.document.createElementNS(XUL_NS, 'menuitem');
      item.setAttribute('data-action', action);
      item.setAttribute('label', label);
      popup.appendChild(item);
    }
    this.optionsPopup = popup;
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
    actions.append(
      optionsButton,
      this.iconButton(
        'live-calendar-add',
        'New event',
        ['M8 2.5v11M2.5 8h11'],
        () => this.app.tabs.createEvent()
      )
    );
    wrapper.append(scroll, actions);
    panel.appendChild(wrapper);

    panel.addEventListener('mouseenter', () => {
      if (this.app.hideTimer) {
        this.app.window.clearTimeout(this.app.hideTimer);
        this.app.hideTimer = null;
      }
    });
    panel.addEventListener('mouseleave', () => this.scheduleHide());
    panel.addEventListener('popuphidden', () => this.unpinCompactChrome());
    document.documentElement.appendChild(panel);
    document.documentElement.appendChild(popup);
    this.app.panelElement = panel;
  }

  pinCompactChrome(tab) {
    const target = tab?.querySelector('.tab-content, .tab-icon-stack')
      || tab?.closest('#zen-essentials, .zen-essentials-container, .zen-workspace-pinned-tabs-section');
    if (this.app.compactPinTarget && this.app.compactPinTarget !== target) this.unpinCompactChrome();
    if (!target) return;
    this.app.compactPinTarget = target;
    target.setAttribute('open', 'true');
    target.setAttribute('data-live-calendar-compact-pin', 'true');
  }

  unpinCompactChrome() {
    const target = this.app.compactPinTarget;
    if (!target) return;
    if (target.hasAttribute('data-live-calendar-compact-pin')) {
      target.removeAttribute('open');
      target.removeAttribute('data-live-calendar-compact-pin');
    }
    this.app.compactPinTarget = null;
  }

  optionsOpen() {
    const state = this.optionsPopup?.state;
    return state === 'open' || state === 'showing';
  }

  providerName() {
    const tab = this.app.hoveredTab || this.app.tabs.targetTab();
    return this.app.tabs.isOutlookCalendarTab(tab) ? 'Outlook Calendar' : 'Google Calendar';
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
    const tab = this.app.hoveredTab || this.app.tabs.targetTab();
    if (tab) this.app.refreshDay(tab, { force: true });
  }

  openHome() {
    const tab = this.app.hoveredTab || this.app.tabs.targetTab();
    if (!tab) return;
    if (this.app.tabs.isOutlookCalendarTab(tab)) {
      let origin = 'https://outlook.office.com';
      for (const hint of this.app.tabs.getUrlHints(tab)) {
        const found = outlookCalendarOrigin(hint);
        if (found) {
          origin = found;
          break;
        }
      }
      const path = outlookFamily(origin) === 'live' ? '/calendar/0/view/day' : '/calendar/view/day';
      this.app.tabs.loadInTab(tab, origin + path);
      return;
    }
    const slot = this.app.tabs.calendarSlot(tab);
    this.app.tabs.loadInTab(tab, `https://${CONFIG.CALENDAR_URL}/calendar/u/${slot}/r/day`);
  }

  turnOff() {
    disablePreview('calendar');
    this.hide();
  }

  scheduleShow(tab) {
    if (!hoverPanelsEnabled('calendar')) {
      this.cancelShowTimer();
      if (this.isOpen()) this.hide();
      return;
    }
    if (!tab || !this.app.tabs.isCalendarAnchor(tab)) return;
    if (this.app.hideTimer) {
      this.app.window.clearTimeout(this.app.hideTimer);
      this.app.hideTimer = null;
    }
    if (this.isOpen() && this.app.hoveredTab === tab) {
      this.cancelShowTimer();
      return;
    }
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
    const key = this.app.getContextKey(tab);
    const wasOpen = this.isOpen();
    this.app.cache.activate(key);
    this.app.hoveredTab = tab;
    if (!this.app.panelElement) this.create();
    if (this.app.hideTimer) {
      this.app.window.clearTimeout(this.app.hideTimer);
      this.app.hideTimer = null;
    }
    this.pinCompactChrome(tab);
    this.updateDisplay(!wasOpen);
    this.openAt(tab);
    this.app.refreshDay(tab);
  }

  scheduleHide() {
    if (this.optionsOpen()) return;
    if (this.app.hideTimer) this.app.window.clearTimeout(this.app.hideTimer);
    this.app.hideTimer = this.app.window.setTimeout(() => {
      this.app.hideTimer = null;
      if (this.optionsOpen()) return;
      if (this.app.hoveredTab?.matches(':hover')) return;
      if (this.app.pendingShowTab?.matches(':hover')) return;
      if (this.app.panelElement?.matches(':hover')) return;
      this.hide();
    }, 200);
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
    this.app.cache.persistActive(this.app.activeContextKey);
    this.unpinCompactChrome();
    if (this.app.panelElement) this.app.panelElement.hidePopup();
    this.app.hoveredTab = null;
    this.closing = false;
  }

  cancelShowTimer() {
    if (this.app.showTimer) {
      this.app.window.clearTimeout(this.app.showTimer);
      this.app.showTimer = null;
    }
    this.app.pendingShowTab = null;
  }

  openAt(tab) {
    const panel = this.app.panelElement;
    if (!panel) return;
    const anchor = tab?.querySelector('.tab-content, .tab-icon-stack') || tab || this.document.documentElement;
    if (isPinnedCalendarTab(tab)) {
      const right = !!this.app.window.gZenVerticalTabsManager?._prefsRightSide;
      panel.setAttribute('side', right ? 'right' : 'left');
      panel.openPopup(anchor, {
        position: right ? 'topleft topright' : 'topright topleft',
        x: right ? -10 : 10,
        y: -(VIEW_PX / 2)
      });
      return;
    }
    panel.setAttribute('side', 'left');
    const tabHeight = tab ? tab.getBoundingClientRect().height : 0;
    panel.openPopup(tab || this.document.documentElement, 'end_before', 4, tabHeight);
  }

  visibleEvents() {
    if (this.app.day !== localDay()) return [];
    return (this.app.events || []).filter((event) => eventBelongsToToday(event));
  }

  dayStartMs() {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    return start.getTime();
  }

  minutesOf(ms, dayStart) {
    return Math.max(0, Math.min(1440, (ms - dayStart) / 60000));
  }

  hourLabel(hour) {
    return new Date(2000, 0, 1, hour % 24).toLocaleTimeString([], { hour: 'numeric' });
  }

  layoutColumns(blocks) {
    blocks.sort((a, b) => a.top - b.top || b.bottom - a.bottom);
    let cluster = [];
    let clusterEnd = -1;
    const finish = () => {
      const cols = Math.max(1, ...cluster.map((block) => block.col + 1));
      cluster.forEach((block) => { block.cols = cols; });
      cluster = [];
    };
    const ends = [];
    for (const block of blocks) {
      if (cluster.length && block.top >= clusterEnd) {
        finish();
        ends.length = 0;
      }
      let col = ends.findIndex((end) => end <= block.top);
      if (col === -1) col = ends.length;
      ends[col] = block.bottom;
      block.col = col;
      cluster.push(block);
      clusterEnd = Math.max(clusterEnd, block.bottom);
    }
    if (cluster.length) finish();
  }

  appendNotice(parent, notice, block) {
    const host = this.html('div', block ? 'live-calendar-gate' : 'live-calendar-note');
    if (!notice.reconnect) {
      host.appendChild(this.html('p', 'live-calendar-note-text', notice.text));
      parent.appendChild(host);
      return;
    }
    const button = this.html('button', 'live-calendar-signin', notice.text);
    button.type = 'button';
    button.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.app.beginSignIn(this.app.hoveredTab || this.app.tabs.targetTab());
    });
    host.appendChild(button);
    parent.appendChild(host);
  }

  updateDisplay(scrollToNow = false) {
    const panel = this.app.panelElement;
    if (!panel) return;
    const scroll = panel.querySelector('.live-calendar-scroll');
    if (!scroll) return;
    const previousTop = scroll.scrollTop;
    scroll.replaceChildren();

    const events = this.visibleEvents();
    const notice = this.app.noticeFor();
    if (notice?.reconnect) {
      this.appendNotice(scroll, notice, true);
      return;
    }
    const now = Date.now();
    const dayStart = this.dayStartMs();
    const nowMin = (now - dayStart) / 60000;

    const timed = [];
    const loose = [];
    for (const event of events) {
      const start = eventStartMs(event);
      if (event.allDay || !Number.isFinite(start)) {
        loose.push(event);
        continue;
      }
      let end = eventEndMs(event);
      if (!Number.isFinite(end) || end <= start) end = start + 30 * 60000;
      timed.push({ event, startMin: this.minutesOf(start, dayStart), endMin: this.minutesOf(end, dayStart) });
    }

    if (!events.length && notice?.text) {
      this.appendNotice(scroll, notice, true);
      return;
    }
    if (!events.length && this.app.day !== localDay()) {
      scroll.appendChild(this.html('div', 'live-calendar-empty', 'Loading today'));
      return;
    }

    if (notice?.text) this.appendNotice(scroll, notice, false);

    if (loose.length) {
      const strip = this.html('div', 'live-calendar-loose');
      for (const event of loose) {
        const chip = this.html('button', 'live-calendar-chip', event.title || 'Event');
        chip.type = 'button';
        chip.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          this.app.tabs.openEvent(event);
        });
        strip.appendChild(chip);
      }
      scroll.appendChild(strip);
    }

    const startHour = 0;
    const endHour = 24;
    const totalPx = (endHour - startHour) * HOUR_PX;

    const grid = this.html('div', 'live-calendar-grid');
    grid.style.height = `${totalPx}px`;

    for (let hour = startHour; hour < endHour; hour++) {
      const row = this.html('div', 'live-calendar-hour');
      row.style.top = `${(hour - startHour) * HOUR_PX}px`;
      row.style.height = `${HOUR_PX}px`;
      row.appendChild(this.html('span', 'live-calendar-hour-line'));
      row.appendChild(this.html('span', 'live-calendar-hour-label', this.hourLabel(hour)));
      grid.appendChild(row);
    }

    const blocks = timed.map((item) => {
      const top = (item.startMin / 60 - startHour) * HOUR_PX;
      const height = Math.max(MIN_BLOCK_PX, ((item.endMin - item.startMin) / 60) * HOUR_PX - 2);
      return { ...item, top, bottom: top + height, height };
    });
    this.layoutColumns(blocks);

    for (const block of blocks) {
      const { event } = block;
      const node = this.html('div', 'live-calendar-block');
      const colWidth = 100 / block.cols;
      node.style.top = `${block.top + 1}px`;
      node.style.height = `${block.height}px`;
      node.style.left = `calc(var(--lc-gutter) + (100% - var(--lc-gutter) - 8px) * ${block.col / block.cols})`;
      node.style.width = `calc((100% - var(--lc-gutter) - 8px) * ${colWidth / 100} - 3px)`;
      if (now >= eventStartMs(event) && now <= (eventEndMs(event) || 0)) node.setAttribute('data-live', 'true');

      const title = this.html('span', 'live-calendar-block-title', event.title || 'Event');
      node.appendChild(title);
      if (block.height >= 40) {
        const when = `${formatClock(event.start)} – ${formatClock(event.end)}`;
        node.appendChild(this.html('span', 'live-calendar-block-time', when));
      }
      if (canJoin(event, now)) {
        const join = this.html('button', 'live-calendar-join', 'Join');
        join.type = 'button';
        join.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          this.app.tabs.join(event);
        });
        node.appendChild(join);
      }
      node.addEventListener('click', () => this.app.tabs.openEvent(event));
      grid.appendChild(node);
    }

    if (nowMin >= startHour * 60 && nowMin <= endHour * 60) {
      const line = this.html('div', 'live-calendar-now');
      line.style.top = `${(nowMin / 60 - startHour) * HOUR_PX}px`;
      line.appendChild(this.html('span', 'live-calendar-now-dot'));
      grid.appendChild(line);
    }

    scroll.appendChild(grid);

    const nowTop = (nowMin / 60 - startHour) * HOUR_PX;
    this.app.window.requestAnimationFrame(() => {
      const target = scrollToNow
        ? Math.max(0, nowTop - HOUR_PX * 1.2 + (loose.length ? 0 : 0))
        : previousTop;
      scroll.scrollTop = target;
    });
  }
}
