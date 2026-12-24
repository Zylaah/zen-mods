const { debugLog } = ChromeUtils.importESModule(
  'chrome://sine/content/zen-integrations/Util.sys.mjs' + new URL(import.meta.url).search
);
const { MediaPanel } = ChromeUtils.importESModule(
  'chrome://sine/content/zen-integrations/media/MediaPanel.sys.mjs' + new URL(import.meta.url).search
);
const { MediaTabs } = ChromeUtils.importESModule(
  'chrome://sine/content/zen-integrations/media/MediaTabs.sys.mjs' + new URL(import.meta.url).search
);

export class MediaHover {
  constructor(window) {
    this.window = window;
    this.hoveredTab = null;
    this.pendingShowTab = null;
    this.panelElement = null;
    this.showTimer = null;
    this.hideTimer = null;
    this.compactPinTarget = null;
    this.panel = new MediaPanel(this);
    this.tabs = new MediaTabs(this);
  }

  init() {
    debugLog('Initializing media hover');
    this.panel.create();
    this.tabs.setup();
  }

  destroy() {
    this.panel.hide();
    if (this.panelElement?.remove) {
      try { this.panelElement.remove(); } catch (e) {}
    }
    this.panelElement = null;
  }
}

export function createMediaHover(window) {
  return new MediaHover(window);
}
