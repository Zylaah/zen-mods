const {
  CONFIG,
  XUL_NS,
  hoverPanelsEnabled,
  isPinnedStripTab
} = ChromeUtils.importESModule(
  'chrome://sine/content/zen-integrations/Util.sys.mjs' + new URL(import.meta.url).search
);
const {
  bindController,
  controllerId,
  formatSeconds,
  hasKey,
  positionFromEvent,
  readSession,
  tabController
} = ChromeUtils.importESModule(
  'chrome://sine/content/zen-integrations/media/MediaSession.sys.mjs' + new URL(import.meta.url).search
);

const HTML_NS = 'http://www.w3.org/1999/xhtml';
const SVG_NS = 'http://www.w3.org/2000/svg';
const PANEL_ID = 'zi-media-panel';
const PANEL_HEIGHT = 88;
const SEEK_STEP = 10;

const ICONS = {
  back: ['M3.5 8a4.5 4.5 0 1 0 1.4-3.3', 'M3.5 3.2v3.2h3.2'],
  prev: ['M4 3.5v9', { d: 'M12.5 3.8 6.2 8l6.3 4.2z' }],
  play: [{ d: 'M5 3.4v9.2L13 8z' }],
  pause: [{ d: 'M5.2 3.5h2.1v9H5.2z' }, { d: 'M8.7 3.5h2.1v9H8.7z' }],
  next: ['M12 3.5v9', { d: 'M3.5 3.8 9.8 8 3.5 12.2z' }],
  forward: ['M12.5 8a4.5 4.5 0 1 1-1.4-3.3', 'M12.5 3.2v3.2H9.3']
};

export class MediaPanel {
  constructor(app) {
    this.app = app;
    this.bound = null;
    this.unbind = null;
    this.tick = null;
    this.dragging = false;
    this.last = null;
    this.clock = null;
    this.boundId = null;
    this.polledPosition = null;
    this.polledDuration = null;
    try {
      Services.prefs.addObserver(CONFIG.HOVER_PANELS_PREF, () => {
        if (!hoverPanelsEnabled('media')) this.hide();
      });
    } catch (e) {}
  }

  get document() {
    return this.app.window.document;
  }

  isOpen() {
    return this.panelVisible();
  }

  html(tag, className, text) {
    const node = this.document.createElementNS(HTML_NS, tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  icon(paths) {
    const svg = this.document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('width', '16');
    svg.setAttribute('height', '16');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('aria-hidden', 'true');
    for (const item of paths) {
      const path = this.document.createElementNS(SVG_NS, 'path');
      const filled = typeof item === 'object';
      path.setAttribute('d', filled ? item.d : item);
      path.setAttribute('fill', filled ? 'currentColor' : 'none');
      path.setAttribute('stroke', filled ? 'none' : 'currentColor');
      path.setAttribute('stroke-width', '1.5');
      path.setAttribute('stroke-linecap', 'round');
      path.setAttribute('stroke-linejoin', 'round');
      svg.appendChild(path);
    }
    return svg;
  }

  control(className, label, paths, onClick) {
    const button = this.html('button', className);
    button.type = 'button';
    button.title = label;
    button.setAttribute('aria-label', label);
    button.appendChild(this.icon(paths));
    button.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (button.getAttribute('aria-disabled') === 'true') return;
      onClick();
    });
    return button;
  }

  setDisabled(button, disabled) {
    if (!button) return;
    if (disabled) button.setAttribute('aria-disabled', 'true');
    else button.removeAttribute('aria-disabled');
  }

  create() {
    if (this.app.panelElement) return;
    const document = this.document;
    const panel = document.createElementNS(XUL_NS, 'panel');
    panel.id = PANEL_ID;
    panel.setAttribute('type', 'arrow');
    panel.setAttribute('nonnativepopover', 'true');
    panel.setAttribute('orient', 'vertical');
    panel.setAttribute('side', 'left');
    panel.setAttribute('noautohide', 'true');
    panel.setAttribute('level', 'top');

    const wrapper = this.html('div', 'zi-media-wrapper');
    const art = this.html('img', 'zi-media-art');
    art.alt = '';
    const body = this.html('div', 'zi-media-body');
    const title = this.html('button', 'zi-media-title');
    title.type = 'button';
    title.appendChild(this.html('span', 'zi-media-title-text'));
    title.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (this.app.hoveredTab) this.app.tabs.focusTab(this.app.hoveredTab);
    });
    const artist = this.html('div', 'zi-media-artist');
    const toolbar = this.html('div', 'zi-media-toolbar');
    toolbar.setAttribute('role', 'toolbar');
    toolbar.setAttribute('aria-label', 'Playback');
    const seekGroup = this.html('div', 'zi-media-group');
    seekGroup.setAttribute('role', 'group');
    seekGroup.setAttribute('aria-label', 'Skip');
    const transport = this.html('div', 'zi-media-group');
    transport.setAttribute('role', 'group');
    transport.setAttribute('aria-label', 'Transport');
    seekGroup.append(
      this.control('zi-media-back', 'Back 10 seconds', ICONS.back, () => this.nudge(-SEEK_STEP)),
      this.control('zi-media-forward', 'Forward 10 seconds', ICONS.forward, () => this.nudge(SEEK_STEP))
    );
    transport.append(
      this.control('zi-media-prev', 'Previous', ICONS.prev, () => this.skip('prev')),
      this.control('zi-media-play', 'Play', ICONS.play, () => this.toggle()),
      this.control('zi-media-next', 'Next', ICONS.next, () => this.skip('next'))
    );
    const split = this.html('span', 'zi-media-split');
    split.setAttribute('role', 'separator');
    split.setAttribute('aria-orientation', 'horizontal');
    toolbar.append(transport, split, seekGroup);

    const progress = this.html('div', 'zi-media-progress');
    const elapsed = this.html('span', 'zi-media-elapsed', '0:00');
    const label = this.html('label', 'zi-media-seek-label', 'Playback position');
    label.setAttribute('for', 'zi-media-seek');
    const seek = this.html('input', 'zi-media-seek');
    seek.type = 'range';
    seek.id = 'zi-media-seek';
    seek.min = '0';
    seek.max = '100';
    seek.step = '0.1';
    seek.value = '0';
    seek.addEventListener('input', () => this.onSeekDrag());
    seek.addEventListener('change', () => this.onSeekComplete());
    const duration = this.html('span', 'zi-media-duration', '0:00');
    progress.append(elapsed, label, seek, duration);

    body.append(title, artist, toolbar, progress);
    wrapper.append(art, body);
    panel.appendChild(wrapper);

    panel.addEventListener('mouseenter', () => {
      if (this.app.hideTimer) {
        this.app.window.clearTimeout(this.app.hideTimer);
        this.app.hideTimer = null;
      }
    });
    panel.addEventListener('mouseleave', () => this.scheduleHide());
    panel.addEventListener('popupshown', () => {
      panel.setAttribute('data-open', 'true');
      this.measureTitle();
    });
    panel.addEventListener('popuphidden', () => {
      panel.removeAttribute('data-open');
      this.unpinCompactChrome();
      this.stopWatch();
    });
    document.documentElement.appendChild(panel);
    this.app.panelElement = panel;
    this.watchTitleSize(title);
    this.updateTheme();
    this.watchThemeChanges();
  }

  nodes() {
    const panel = this.app.panelElement;
    if (!panel) return null;
    return {
      panel,
      art: panel.querySelector('.zi-media-art'),
      title: panel.querySelector('.zi-media-title'),
      titleText: panel.querySelector('.zi-media-title-text'),
      artist: panel.querySelector('.zi-media-artist'),
      play: panel.querySelector('.zi-media-play'),
      prev: panel.querySelector('.zi-media-prev'),
      next: panel.querySelector('.zi-media-next'),
      back: panel.querySelector('.zi-media-back'),
      forward: panel.querySelector('.zi-media-forward'),
      progress: panel.querySelector('.zi-media-progress'),
      seek: panel.querySelector('.zi-media-seek'),
      elapsed: panel.querySelector('.zi-media-elapsed'),
      duration: panel.querySelector('.zi-media-duration')
    };
  }

  updateTheme() {
    const panel = this.app.panelElement;
    if (!panel) return;
    const win = this.app.window;
    let isDark = false;
    try {
      const zenDark = this.document.documentElement.getAttribute('zen-should-be-dark-mode');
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

  pinCompactChrome(tab) {
    const target = tab?.querySelector('.tab-content, .tab-icon-stack')
      || tab?.closest('#zen-essentials, .zen-essentials-container, .zen-workspace-pinned-tabs-section');
    if (this.app.compactPinTarget && this.app.compactPinTarget !== target) this.unpinCompactChrome();
    if (!target) return;
    this.app.compactPinTarget = target;
    target.setAttribute('open', 'true');
    target.setAttribute('data-zi-media-compact-pin', 'true');
  }

  unpinCompactChrome() {
    const target = this.app.compactPinTarget;
    if (!target) return;
    if (target.hasAttribute('data-zi-media-compact-pin')) {
      target.removeAttribute('open');
      target.removeAttribute('data-zi-media-compact-pin');
    }
    this.app.compactPinTarget = null;
  }

  scheduleShow(tab) {
    if (!hoverPanelsEnabled('media')) {
      this.cancelShowTimer();
      if (this.isOpen()) this.hide();
      return;
    }
    if (!tab || !this.app.tabs.canShow(tab)) return;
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
    if (!this.app.tabs.canShow(tab)) return;
    this.app.hoveredTab = tab;
    if (!this.app.panelElement) this.create();
    if (this.app.hideTimer) {
      this.app.window.clearTimeout(this.app.hideTimer);
      this.app.hideTimer = null;
    }
    this.pinCompactChrome(tab);
    this.updateTheme();
    this.openAt(tab);
    this.syncSession();
  }

  scheduleHide() {
    if (this.app.hideTimer) this.app.window.clearTimeout(this.app.hideTimer);
    this.app.hideTimer = this.app.window.setTimeout(() => {
      this.app.hideTimer = null;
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
    this.stopWatch();
    this.unpinCompactChrome();
    if (this.app.panelElement) this.app.panelElement.hidePopup();
    this.app.hoveredTab = null;
    this.last = null;
    this.clock = null;
    this.boundId = null;
    this.polledPosition = null;
    this.polledDuration = null;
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
    if (isPinnedStripTab(tab)) {
      const right = !!this.app.window.gZenVerticalTabsManager?._prefsRightSide;
      panel.setAttribute('side', right ? 'right' : 'left');
      panel.openPopup(anchor, {
        position: right ? 'topleft topright' : 'topright topleft',
        x: right ? -10 : 10,
        y: -(PANEL_HEIGHT / 2)
      });
      return;
    }
    panel.setAttribute('side', 'left');
    const tabHeight = tab ? tab.getBoundingClientRect().height : 0;
    panel.openPopup(tab || this.document.documentElement, 'end_before', 4, tabHeight);
  }

  stopWatch() {
    if (this.unbind) {
      this.unbind();
      this.unbind = null;
    }
    this.bound = null;
    this.boundId = null;
    this.polledPosition = null;
    this.polledDuration = null;
    if (this.tick) {
      this.app.window.clearInterval(this.tick);
      this.tick = null;
    }
    this.dragging = false;
  }

  watchController(controller) {
    const id = controllerId(controller);
    if (this.bound === controller && this.boundId === id) return;
    if (this.unbind) this.unbind();
    this.bound = controller;
    this.boundId = id;
    this.clock = null;
    if (!controller) {
      this.unbind = null;
      return;
    }
    this.unbind = bindController(controller, {
      playbackstatechange: () => this.render(),
      positionstatechange: (event) => this.onPositionEvent(event),
      metadatachange: () => this.onMetadataChange(),
      supportedkeyschange: () => this.render(),
      deactivated: () => this.onDeactivated()
    });
  }

  syncSession() {
    if (!this.panelVisible() || !this.app.hoveredTab) return;
    const controller = tabController(this.app.hoveredTab);
    let active = false;
    try { active = !!(controller && controller.isActive); } catch (e) {}
    const id = active ? controllerId(controller) : null;
    if (active && this.boundId != null && id != null && id !== this.boundId) {
      this.last = null;
      this.clock = null;
    }
    this.watchController(active ? controller : null);
    this.render();
    if (!this.tick) {
      this.tick = this.app.window.setInterval(() => this.syncSession(), 250);
    }
  }

  panelVisible() {
    try {
      const state = this.app.panelElement?.state;
      return state === 'open' || state === 'showing';
    } catch (e) {
      return false;
    }
  }

  adoptClock(state, playing) {
    if (!state) return;
    this.clock = {
      position: Number(state.position) || 0,
      duration: Number(state.duration) || 0,
      playbackRate: Number(state.playbackRate) || 1,
      playing: !!playing,
      reportedPosition: Number(state.position) || 0,
      reportedDuration: Number(state.duration) || 0,
      at: Date.now()
    };
  }

  currentPosition() {
    if (!this.clock) return 0;
    if (!this.clock.playing || this.dragging) return this.clock.position;
    const elapsed = (Date.now() - this.clock.at) / 1000;
    const next = this.clock.position + elapsed * this.clock.playbackRate;
    if (this.clock.duration > 0) return Math.min(this.clock.duration, next);
    return next;
  }

  onPositionEvent(event) {
    const state = positionFromEvent(event);
    const controller = this.controller();
    let playing = false;
    try { playing = !!controller?.isPlaying; } catch (e) {}
    if (state) this.adoptClock(state, playing);
    this.render();
  }

  onMetadataChange() {
    this.last = null;
    this.clock = null;
    this.render();
  }

  onDeactivated() {
    this.clock = null;
    this.render();
  }

  watchTitleSize(title) {
    if (!title || this.titleObserver) return;
    this.titleObserver = new this.app.window.ResizeObserver(() => this.measureTitle());
    this.titleObserver.observe(title);
  }

  measureTitle() {
    const ui = this.nodes();
    if (!ui) return;
    this.markTitleOverflow(ui.title, ui.titleText);
  }

  markTitleOverflow(title, text) {
    if (!title || !text || !title.clientWidth) return;
    const overflows = title.scrollWidth > title.clientWidth || text.scrollWidth > title.clientWidth;
    if (overflows) title.setAttribute('overflow', '');
    else title.removeAttribute('overflow');
  }

  paintPlay(button, playing) {
    if (!button) return;
    const label = playing ? 'Pause' : 'Play';
    button.title = label;
    button.setAttribute('aria-label', label);
    button.replaceChildren(this.icon(playing ? ICONS.pause : ICONS.play));
  }

  render() {
    const ui = this.nodes();
    const tab = this.app.hoveredTab;
    if (!ui || !tab) return;
    const session = readSession(tab);
    if (session.active) {
      if (this.last?.controllerId != null && session.controllerId != null && this.last.controllerId !== session.controllerId) {
        this.clock = null;
      }
      if (this.last?.title && session.title && this.last.title !== session.title) {
        this.clock = null;
      }
      this.last = session;
      const firstPoll = this.polledPosition == null && this.polledDuration == null;
      const polledMoved = this.polledPosition !== session.position || this.polledDuration !== session.duration;
      this.polledPosition = session.position;
      this.polledDuration = session.duration;
      if (!this.clock || (!firstPoll && polledMoved)) {
        this.adoptClock(session, session.playing);
      } else if (this.clock.playing !== session.playing) {
        this.clock.position = this.currentPosition();
        this.clock.playing = session.playing;
        this.clock.at = Date.now();
      }
    }
    const view = session.active ? session : (this.last || session);
    const live = session.active;
    const position = live ? this.currentPosition() : (this.clock?.position || view.position);
    const duration = this.clock?.duration || view.duration;

    const title = view.title || 'YouTube';
    if (ui.titleText.textContent !== title) {
      ui.titleText.textContent = title;
      this.app.window.requestAnimationFrame(() => this.measureTitle());
    } else if (!ui.title.clientWidth) {
      this.app.window.requestAnimationFrame(() => this.measureTitle());
    }
    ui.title.setAttribute('aria-label', 'Open ' + title);
    ui.artist.textContent = view.artist || '';
    if (view.artwork) {
      if (ui.art.getAttribute('src') !== view.artwork) ui.art.setAttribute('src', view.artwork);
      ui.art.hidden = false;
    } else {
      ui.art.removeAttribute('src');
    }

    this.paintPlay(ui.play, live && session.playing);
    this.setDisabled(ui.play, !live);
    this.setDisabled(ui.prev, !live || !session.canPrev);
    this.setDisabled(ui.next, !live || !session.canNext);
    this.setDisabled(ui.back, !live || !session.canSeek);
    this.setDisabled(ui.forward, !live || !session.canSeek);

    const hideBar = duration >= 900000;
    ui.progress.hidden = hideBar;
    const seekable = live && session.canSeek && !hideBar;
    if (seekable) ui.seek.removeAttribute('disabled');
    else ui.seek.setAttribute('disabled', '');
    if (!this.dragging && !hideBar && duration) {
      const value = Math.max(0, Math.min(100, (position / duration) * 100));
      ui.seek.value = String(value);
      ui.seek.style.setProperty('--control-value', String(value));
      ui.elapsed.textContent = formatSeconds(position);
      ui.duration.textContent = formatSeconds(duration);
      ui.seek.setAttribute('aria-valuetext', formatSeconds(position) + ' of ' + formatSeconds(duration));
    }
  }

  controller() {
    const tab = this.app.hoveredTab;
    const controller = tabController(tab);
    try {
      return controller?.isActive ? controller : null;
    } catch (e) {
      return null;
    }
  }

  toggle() {
    const controller = this.controller();
    if (!controller) return;
    try {
      if (controller.isPlaying) controller.pause('user');
      else controller.play();
    } catch (e) {}
    this.clock = null;
    this.render();
  }

  skip(which) {
    const controller = this.controller();
    if (!controller) return;
    try {
      if (which === 'prev' && hasKey(controller, 'previoustrack')) controller.prevTrack();
      if (which === 'next' && hasKey(controller, 'nexttrack')) controller.nextTrack();
    } catch (e) {}
  }

  nudge(delta) {
    const controller = this.controller();
    if (!controller || !hasKey(controller, 'seekto')) return;
    try {
      const state = controller.getPositionState() || {};
      const duration = Number(state.duration) || 0;
      let next = (Number(state.position) || 0) + delta;
      if (next < 0) next = 0;
      if (duration && next > duration) next = duration;
      controller.seekTo(next);
      if (this.clock) {
        this.clock.position = next;
        this.clock.reportedPosition = next;
        this.clock.at = Date.now();
      }
    } catch (e) {}
    this.render();
  }

  onSeekDrag() {
    const ui = this.nodes();
    const view = this.last;
    if (!ui || !view?.duration) return;
    this.dragging = true;
    const controller = this.controller();
    try { controller?.pause('user'); } catch (e) {}
    const time = (Number(ui.seek.value) / 100) * view.duration;
    ui.seek.style.setProperty('--control-value', ui.seek.value);
    ui.elapsed.textContent = formatSeconds(time);
    ui.seek.setAttribute('aria-valuetext', formatSeconds(time) + ' of ' + formatSeconds(view.duration));
  }

  onSeekComplete() {
    const ui = this.nodes();
    const view = this.last;
    this.dragging = false;
    const controller = this.controller();
    const duration = this.clock?.duration || view?.duration;
    if (!ui || !duration || !controller) return;
    try {
      if (hasKey(controller, 'seekto')) {
        const next = (Number(ui.seek.value) / 100) * duration;
        controller.seekTo(next);
        controller.play();
        this.adoptClock({
          position: next,
          duration,
          playbackRate: this.clock?.playbackRate || 1
        }, true);
      }
    } catch (e) {}
    this.render();
  }
}
