# Better Media Toolbar

Rebuilds Zen’s sidebar media cards in the style of [Zia](https://github.com/z1n-k/zia)’s music player. Card corners stay Zen’s own radius and corner shape.

## Features

- **Artwork tile** — album art sits in the card, with the site icon or a letter when a track has none. A new picture flips into place.
- **Progress ring** — a thin ring around the art follows playback, tinted from the artwork. It starts at the top and runs clockwise.
- **Sound bars** — the mute button is a set of bars. They move while audio is playing and collapse to dots when muted.
- **Collapsed card** — title, artist, artwork, and mute at the end of the title. Hover (or keyboard focus) opens the scrubber, elapsed time, and time remaining. Previous, play, and next sit in the middle of the card. Picture-in-picture sits at the start, in line with the artwork, and close sits at the end. On a narrow sidebar the five buttons share the row evenly.
- **Glow** — while the card is hovered and playing, a coloured beam runs along its bottom edge, in colours taken from the artwork. The beam follows the card's own corner radius. Turn it off under the mod's Sine settings.
- **Live** — streams without a duration, and a Kick channel page, show a LIVE mark instead of the scrubber. The ring stays whole, in the artwork's colours.
- **Stack** — several sessions still peek behind the front card. The peek is a sliver until the toolbar is open. The peek stays filled while the front card is leaving.
- Cards can’t be dragged out of the sidebar. The card also stays up when its video is in picture-in-picture, unless that tab is the one in front or the window is fullscreen.

## Requirements

- [Zen Browser](https://zen-browser.app/)
- [Sine](https://github.com/CosmoCreeper/Sine) mod loader
- **Enable installing JS from unofficial sources** in Sine settings

## Installation

1. Open `about:settings` → **Sine Mods**
2. Enable JS from unofficial sources if prompted
3. Install: `Zylaah/zen-mods/tree/main/better-media-toolbar`  
   Or clone this repo and point Sine at the `better-media-toolbar` folder.
4. Restart Zen

## Usage

1. Play media in a tab so a sidebar media card appears
2. The card shows the track. Hover it to scrub, skip, or close it
3. The mute button still toggles sound

## How it works

- **UI** runs in browser chrome via `better-media-toolbar.uc.js` on `browser.xhtml`, with `chrome.css`. The bottom-edge beam is `media-glow.js`.
- Hooks the media card’s `updateIcon` and `updatePosition` so each card gets artwork, a progress ring, and the remaining time
- Samples artwork (and favicons) on a canvas for the glow, the ring, and the mute bars
- Tints the card from the sidebar background so it sits in the same paint as the rest of the sidebar

## Compatibility

- Targets Zen’s stacked media-card toolbar
- Picture-in-picture stays available even when Zen would hide it for pages with more than one video
- Does not change the card’s corner radius or corner shape
