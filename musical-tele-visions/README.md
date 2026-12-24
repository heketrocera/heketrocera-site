# Musical Tele-Visions

The cabinet is original, scalable SVG artwork. Desktop uses the replacement 16:9 legacy-aperture frame at `assets/images/television/television-frame.svg`, paired with the matching circular SVG controls. Narrow displays use the compact SVG with the controls below the screen. The Play/Pause buttons use the same illustrated style as the supplied mute and channel artwork.

- `assets/television.css` — cabinet layout, screen glow and accessible controls.
- `assets/television.js` — inline `videoUrls` preset list, shuffled channels, auto-advance, play/pause, mute, channel selection and bounded error handling. No musical media is active in the initial migration.

The old WordPress component was a standalone HTML document using the YouTube IFrame API. The original recovered identifiers are retained below as historical, inactive reference data only.

```text
64iEKfZNPpQ
LfA1H5C_EHE
QS5asNIwGxs
xKcr2a2XO5k
-Dd_Nituli4
dCS73QWl0Pg
doEtvwwntvQ
bwgusQ0px_4
_mCB00isZ5s
OHMpn5Mlk3w
92L_H1ulqfY
af1ISPkV7oE
DzeKRwJe-5w
ogE_8MOZ5xg
```

The revised selection supplied for the Musical Tele-Visions page is recorded separately as inactive reference data (14 unique video IDs):

```text
64iEKfZNPpQ
LfA1H5C_EHE
xKcr2a2XO5k
-Dd_Nituli4
dCS73QWl0Pg
QS5asNIwGxs
doEtvwwntvQ
bwgusQ0px_4
92L_H1ulqfY
OHMpn5Mlk3w
af1ISPkV7oE
MwA1HO6VoF4
DzeKRwJe-5w
00o8dLIIz5c
```

The supplied URL for `QS5asNIwGxs` included a 595-second timestamp. All identifiers above are reference metadata, not active player sources.

The preset video-ID array is defined inside `assets/television.js`, matching the structure of the original player. The television uses a preset catalogue with no visitor file picker or upload controls. The original video channel is [HEKETROCERA on YouTube](https://www.youtube.com/@HEKETROCERA/videos). With no active sources, the screen displays a no-signal state.

## Improvements over the legacy implementation

- The media catalogue and player are decoupled from WordPress.
- The YouTube API is loaded only when a YouTube channel is selected, and has a timeout and error handler.
- A single YouTube `YT.Player` instance is reused across YouTube channel changes, with `loadVideoById()` for immediate tuning.
- The channel list is Fisher–Yates shuffled once at startup. Channel presses and the YouTube `ENDED` event advance through the same shuffled sequence; the sequence wraps back to the first channel indefinitely. This matches the legacy player's randomised order without repeating a channel within a complete cycle.
- Channel changes invalidate stale callbacks and ignore an ended event from a departing video. No queued one-second skips can change a later selection.
- Errors skip unavailable channels, retry recoverable errors once, and stop when every channel is unavailable rather than looping indefinitely.
- Muting persists across channels. Playback starts muted on valid sources.
- Added a play/pause control and autoplay-blocked status.
- Removed the unused preload function (cueing a video could interrupt the active channel).
- Added accessible state labels, focus indicators, reduced-motion styling, mobile control sizes and a compact cabinet.
