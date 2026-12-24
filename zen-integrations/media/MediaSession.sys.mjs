const LONG_MEDIA_SECONDS = 900000;

export function tabController(tab) {
  try {
    return tab?.linkedBrowser?.browsingContext?.mediaController || null;
  } catch (e) {
    return null;
  }
}

export function tabLoaded(tab) {
  if (!tab?.linkedBrowser) return false;
  try {
    if (tab.hasAttribute('discarded')) return false;
    if (tab.linkedBrowser.browsingContext?.discarded) return false;
    return !!tab.linkedBrowser.browsingContext;
  } catch (e) {
    return false;
  }
}

export function sessionActive(tab) {
  const controller = tabController(tab);
  try {
    return !!(controller && controller.isActive);
  } catch (e) {
    return false;
  }
}

export function controllerId(controller) {
  try {
    return controller?.id ?? null;
  } catch (e) {
    return null;
  }
}

export function positionFromEvent(event) {
  if (!event) return null;
  const duration = Number(event.duration);
  const position = Number(event.position);
  const playbackRate = Number(event.playbackRate);
  if (!Number.isFinite(duration) && !Number.isFinite(position)) return null;
  return {
    duration: Number.isFinite(duration) ? duration : 0,
    position: Number.isFinite(position) ? position : 0,
    playbackRate: Number.isFinite(playbackRate) && playbackRate ? playbackRate : 1
  };
}

export function supportedKeys(controller) {
  try {
    return Array.from(controller?.supportedKeys || []);
  } catch (e) {
    return [];
  }
}

export function hasKey(controller, key) {
  return supportedKeys(controller).includes(key);
}

export function formatSeconds(seconds) {
  if (!seconds || isNaN(seconds)) return '0:00';
  const total = Math.max(0, Math.ceil(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60).toString();
  const secs = (total % 60).toString();
  if (hours > 0) return hours + ':' + minutes.padStart(2, '0') + ':' + secs.padStart(2, '0');
  return minutes + ':' + secs.padStart(2, '0');
}

function standInArtwork(src) {
  return !src || /^(jar|chrome|resource|moz-src):/i.test(src) || /defaultFavicon|globe/i.test(src);
}

export function artworkUrl(controller, tab) {
  try {
    const artwork = controller?.getMetadata?.()?.artwork;
    if (Array.isArray(artwork)) {
      const usable = artwork.filter((item) => !standInArtwork(item?.src));
      const area = (item) => {
        let best = 0;
        for (const size of String(item.sizes || '').split(/\s+/)) {
          const [w, h] = size.split('x');
          const value = (parseInt(w, 10) || 0) * (parseInt(h, 10) || 0);
          if (value > best) best = value;
        }
        return best;
      };
      const best = [...usable].sort((a, b) => area(b) - area(a))[0]?.src;
      if (best) return best;
    }
  } catch (e) {}
  try {
    const icon = tab?.linkedBrowser?.mIconURL || tab?.getAttribute('image') || '';
    if (icon && !standInArtwork(icon)) return icon;
  } catch (e) {}
  return '';
}

export function readSession(tab) {
  const controller = tabController(tab);
  const active = sessionActive(tab);
  let title = '';
  let artist = '';
  let playing = false;
  let position = 0;
  let duration = 0;
  let playbackRate = 1;
  if (active) {
    try {
      const metadata = controller.getMetadata() || {};
      title = String(metadata.title || '');
      artist = String(metadata.artist || '');
    } catch (e) {}
    try { playing = !!controller.isPlaying; } catch (e) {}
    try {
      const state = controller.getPositionState() || {};
      position = Number(state.position) || 0;
      duration = Number(state.duration) || 0;
      playbackRate = Number(state.playbackRate) || 1;
    } catch (e) {}
  }
  if (!title) title = String(tab?.getAttribute('label') || tab?.label || '');
  return {
    controller: active ? controller : null,
    controllerId: active ? controllerId(controller) : null,
    active,
    title,
    artist,
    playing,
    position,
    duration,
    playbackRate,
    artwork: artworkUrl(active ? controller : null, tab),
    canSeek: active && hasKey(controller, 'seekto'),
    canPrev: active && hasKey(controller, 'previoustrack'),
    canNext: active && hasKey(controller, 'nexttrack'),
    hidePosition: duration >= LONG_MEDIA_SECONDS
  };
}

export function bindController(controller, handlers) {
  if (!controller || !handlers) return () => {};
  const entries = Object.entries(handlers);
  for (const [name, fn] of entries) {
    try { controller.addEventListener(name, fn); } catch (e) {}
  }
  return () => {
    for (const [name, fn] of entries) {
      try { controller.removeEventListener(name, fn); } catch (e) {}
    }
  };
}
