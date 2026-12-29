# Heketrocera site

Static migration starter for heketrocera.co.uk. The pages use HTML and a shared stylesheet. Folder-based pages have an `index.html` so their public addresses can end in a slash.

## Preview locally

Open this folder in VS Code and launch Live Server from the root `index.html`. You can also use any static HTTP server with this folder as its document root.

## Routes

- `/` is the portfolio homepage.
- `/heketroceran-songs/` and `/musical-tele-visions/` give the former homepage sections their own pages.
- `/kafkatron/` is the intro. Its eleven scenes are direct subfolders and follow the existing adventure branches. Exhibition material belongs at `/kafkatron/about/`.
- `/leahs-cv/`, `/zines/` and `/ccsources/` keep their current paths. Acoustic Cabinet uses `/acoustic-cabinet/`.
- `/optical-cabinet/` is the visual synthesis and animation workstation.
- `/synaesthetic-cabinet/` combines visual and acoustic synthesis.
- `/compression-cabinet/` is the media encoding and colour laboratory.

## Acoustic Cabinet · Stridulator

- The waveform selector includes unpitched white and pink noise and a frequency
  modulation (FM) source. FM uses a sine carrier, a selectable modulator shape,
  a carrier-relative frequency ratio, modulation index and dedicated high/low
  cutoff filters and independent output trim (default +6 dB) before the shared pad effects.
- The two repeating amplitude envelopes are separate from the note ADSR.
  Channel A is the dry side and Channel B is the wet side. The blend is a linear
  crossfade; Flat / bypass supplies constant amplitude. LFO rates are independent.
- A compact ADSR preview illustrates the four parameters using a fixed
  example hold; the independent pitch envelope bends each new pitched or FM
  note up to 24 semitones back to its selected pitch.
- The Stridulator's Graph mode plots up to 32 ordered XY waypoints, editable
  by dragging or with the keyboard. Alt/Option-drag bends a point with
  paired Bézier handles; drag a visible handle to refine it or Alt-click
  the point to restore a corner. Play the path as a closed continuous trace
  or retriggered steps over 1–32 beats, referenced to the session or active
  loop tempo. Edit points and curves during playback without interrupting the
  cycle, or with audio disabled. Clearing the path stops playback; one
  remaining point holds its position. Switching modes retains
  the plotted points until the page closes.
- The arpeggiator spans 1–8 octaves and can repeat a full interval pattern
  or reset after 1–16 steps. Patterns that exceed the upper pitch limit
  shift down by whole octaves, preserving their intervals and direction.
  Its tempo follows the recording grid when quantisation is enabled.
- The metronome uses the session or active loop's audio clock, with a distinct
  downbeat. Its click is routed to playback, not the WAV recorder; headphones
  prevent microphone pickup.

- Save JSON and Open JSON in the workspace toolbar store versioned
  project settings locally: Stridulator sound, envelopes, FM, arpeggiator,
  graph points and Bézier handles, effects, metronome, recording grid,
  loop settings and visualiser display preferences. Open a project while
  the pad, live monitor and listening instruments are off. Opening never
  starts audio or requests microphone/tab access, and does not import
  device IDs or recording permission. Saved bitcrusher activation is
  queued until the pad is explicitly enabled. Recorded audio is not part
  of the JSON; download WAV separately. Any existing take remains intact.

Run the audio tests with `node --test tests/kaoss-pad.test.cjs tests/audio-*.test.cjs`.

## Optical Cabinet

The first visual workstation runs locally in the browser, without a build
step or an uploaded input. Open `/optical-cabinet/` from the homepage or Acoustic Cabinet.
The workspace warns about flashing, flicker and high-contrast patterns, and
starts paused; exported animations can also contain flashing imagery.

- The generator layer stack starts with A above B and supports one to four
  active channels. Add a channel above the stack; reorder using the grip or
  arrows, remove layers, and adjust their individual visibility, opacity and
  blend mode. Normal, multiply, screen, overlay, difference, exclusion,
  darken, lighten, add, subtract, hard/soft light, luminance mask and
  displacement are available. Each layer can generate a procedural pattern,
  use an imported local image or receive typography. Geometric/fractal
  sources include Sierpiński triangle, Sierpiński carpet, Mandelbrot,
  Julia set, hexagonal lattice and Truchet tiles. Spatial frequency sets
  repetition density or fractal zoom; distortion warps the geometry,
  and angle, colours and loop cycles behave like the other sources.
  Additional controls appear for the selected source: Sierpiński recursion
  depth; Mandelbrot and Julia iterations and integer power; Mandelbrot
  centre coordinates; Julia complex coefficient; noise octaves; hexagonal
  ring count; and Truchet arc thickness and pattern seed. These parameters
  are modulation targets in both the dual waveform and XY modulators.
  Each channel retains its own values when switching source types.
  The Perspective tunnels source group offers circular, polygonal, spiral
  and checker tunnels. Controls set perspective depth, vanishing aperture
  and X/Y position, ribs/arms and twist where applicable. Polygons also have a
  side count.
  Circular tunnels use concentric ribs; polygonal tunnels use facet seams and
  a roundness control (0% polygon to 100% circle). Travel cycles are signed:
  positive and negative produce opposite motion,
  and zero freezes travel. In Optical Cabinet the channel's Cycles per loop
  multiplies that signed count. Motion wraps seamlessly for fixed settings.
  All tunnel parameters can be routed independently through the waveform
  and XY modulation target picker.
  Imported images and text
  can optionally have transparent backgrounds for compositing; the final
  output can be flattened onto black or a custom colour, or retain
  transparency through the effects rack.
- The Typographic Generator changes word, font and the text/background colour
  pair independently. Colour shuffling selects contrasting pairs of at least
  4.5:1 luminance contrast; manual colour pickers remain unrestricted.
  The typography background picker includes No fill. This removes the actual
  background pixels in text previews and all text-source layers, preserves
  No fill when shuffling colours, and restores the fill when a colour is
  selected or No fill is unchecked.
  Enter your own text; the font remains the same until Font is clicked again.
  The local default uses Schelter Antiqua. Font shuffling chooses from a bundled
  selection of Google Fonts families and loads the actual typeface on demand;
  Google Fonts requires its own optional consent. No API key or full library download is needed. Failed requests retain the
  previous font. The linked specimen page opens only when requested.
- Text Animator is a separate movable panel with 11 animation modes, scope,
  amount, character phase, tracking and loop cycles. Route text to any
  active generator layer without changing that layer's opacity or blend.
- The eight reorderable effects have independent bypass and wet/dry controls.
  RGB separation defaults to smooth bilinear sub-pixel sampling with
  a 0.5% feather of the shorter image dimension; soften only the shifted
  red and blue planes (green stays sharp), adjust feather from 0–5%, and
  choose Clamp or Wrap boundaries. Pixel sampling, Wrap and zero feather
  reproduce the original hard-edged shift. Feather is also a modulation
  target. GIF's fixed 256-colour palette can still introduce colour bands;
  use PNG or WebM for more continuous colour. The Bitcrusher quantises
  each colour channel to 1–8 bits and samples one colour per 1–32 px
  block, independently. It supports wet/dry mixing, bypass, rack
  reordering and both controls as modulation targets.
  Colour Frequency cycles through hues across luminance, horizontal,
  vertical or radial maps. Frequency spans 0.25–16 hue repetitions,
  with saturation, hue phase, 0–8 animation cycles per loop and wet/dry.
  It preserves weighted source brightness instead of flattening detail.
  ASCII converts cell-average brightness into original 5×7 raster glyphs
  with classic punctuation, digits or binary character sets. Adjust
  6–32 px cell width, select source colour or a custom monochrome
  foreground/background, invert density, and mix wet/dry. Cell width
  can also be modulated.
  Time Displacement retains up to a second of input frames (48 MiB
  bounded history), smoothly interpolating past frames using horizontal,
  vertical, radial, luminance or uniform delay maps. Echo blends current,
  half-delay and full-delay images with adjustable decay. Clear history
  also resets the existing recursive feedback. Time delay, echo decay,
  colour frequency/saturation/hue phase are modulation targets.
  Dual waveform modulation and both XY axes use a shared pop-out
  target picker. It is a modeless floating window with move and resize controls;
  playback, the pad and other windows remain interactive while it is open.
  Choose an active channel, Text Animator or an
  individual effect to see only that category's parameters. Procedural
  channels expose spatial frequency, distortion, angle, integer cycles
  per loop and opacity, plus hue, saturation and lightness for each
  shadow/highlight swatch. Solid sources expose highlight and opacity;
  uploaded images expose shadow/background and opacity; typography
  exposes opacity. Inapplicable routes fall back to a valid control when
  a channel or its source is changed. Modulation affects only the
  rendered copy of values and leaves the source controls unchanged. Enable XY
  modulation and hold/drag the pad to control two parameters temporarily;
  release to restore their base values. Double-tap, press L, or use Latch
  to keep the pad active (including in exports). Space holds; Escape or
  Release stops the pad. Graph mode plays a closed path with up to 32
  points, editable while running; Pause path stops XY modulation without
  deleting it. Alt-drag bends an anchor; dragging a handle adjusts its
  tangent. Arrow keys, Enter, Delete and Alt+arrows support graph editing.
- The Visual Arpeggiator works with both pad and graph. It steps through
  ladder, triad, zigzag, four-corner, orbit or scatter patterns around the
  active XY position. Choose the axis, direction, range, gate, up to 16
  steps per cycle (or the full pattern), and up to 16 cycles per image
  loop. Gate returns to the anchor between steps; the dashed marker shows
  the unarpeggiated position. The step clock follows the image transport
  so it repeats at the loop boundary in preview, GIF and WebM. Latch the
  pad for a sustained animation export. Very fast steps may fall between
  rendered frames.
- Arrange windows to reorder panels using the grips or arrow buttons.
  Free drag (desktop widths of at least 1024 px) uses the same position and
  resize geometry as Acoustic Cabinet. Move by the grip, resize with ↔, or use
  the arrow keys; click a window to raise it. Switch back to the normal
  grid without losing either arrangement. Both layouts stay in memory for
  the page session, or across visits when the optional Optical Cabinet layout
  preference is enabled. Narrow screens fall back to the grid. The default
  opens with playback paused, regardless of motion preferences.
- PNG, JPEG and WebP export the displayed frame. JPEG composites any
  transparent pixels onto black, while PNG and supported WebP exports
  retain alpha. JPEG and WebP have an adjustable quality setting.
  GIF, APNG, animated WebP and ZIP archives of PNG frames
  render the selected loop offline with a 25-million-frame-pixel budget.
  GIF uses binary transparency with an adjustable alpha threshold; APNG
  and PNG frames retain the full alpha channel. Animated WebP uses
  native browser still-WebP encoding and a local animated container.
  Linked mode exports one pass; Ping-pong doubles the duration and frame
  budget by following the loop phase forwards and backwards. Continuous
  mode records the live preview to WebM only, with generator and effect
  controls editable, until Stop recording, pause, a hidden tab or the
  two-minute / 64 MiB safety limit. WebM uses browser MediaRecorder in
  real time; transparent WebM requires a successful local encode/decode
  alpha test. No MP4 encoder is included.
  Time Displacement primes its history from the preceding loop for
  animation exports. Recursive feedback may leave a visible seam.
  Preview and real-time WebM frame rates depend on device performance.
- Project JSON saves the generator, typography, effects, layer/effect
  order, output and modulation settings (including XY paths and handles).
  Opening a project starts paused; uploaded media remain local and must
  be reattached by filename. An external saved Google font requires a
  deliberate Load saved typeface action and the optional Google Fonts
  consent. Unknown or invalid settings are discarded or bounded.
- The Text Animator adds Stretch & squash, Shear, Perspective flip, Bend,
  Pendulum, Slice, Dissolve, Scan reveal, Outline pulse, Glyph shuffle,
  Radial, Spiral and Tunnel. Each uses the same scope, amount, loop cycles
  and phase controls as the existing animations, including text layers.

Run the image tests with `node --test tests/image-*.test.cjs` and the
existing audio tests with `node --test tests/kaoss-pad.test.cjs tests/audio-*.test.cjs`.

## Migration status

This first commit establishes the routes and includes five silent VP9 WebMs under `assets/video/kafkatron/`. The About page has a local media preview. Most page copy, images, audio and embeds still need to be migrated.

Move the Musical Tele-Visions HTML and its local dependencies into a dedicated embed folder. Keep the newspaper PNGs for the initial build and migrate them to HTML once the InDesign sources are available. Restore the word-by-word reveal with CSS and JavaScript while keeping the adventure text accessible without animation.

When choosing the production host, map `/aboutkafkatron/` to `/kafkatron/about/` and each old scene URL such as `/hound/` to its new path under `/kafkatron/`. Keep the WordPress export and original media backed up separately.


## Error and holding pages

The status pages use the shared Heketrocera fonts and four original
phosphermoth illustrations on a plain black background. One paired moth and
message is selected at random on each fresh page load and remains static.
Left-facing moths appear to the right of their messages, and the others to
the left. The first message and homepage link work without JavaScript.

| Preview path | Intended use |
| --- | --- |
| `/404.html` | Missing page |
| `/403.html` | Forbidden |
| `/410.html` | Permanently removed page |
| `/500.html` | Unexpected server error |
| `/503.html` | Temporary outage or maintenance |
| `/under-construction/` | Unfinished content, linked intentionally |

All paths and assets are relative to the site's document root, so a missing
nested URL can display the same 404 page without breaking the art or
stylesheet. Preview from the root folder in Live Server.

Deploy `404.html` as the host's not-found document. Some static hosts recognise
the root file automatically; otherwise configure the host's custom error
document setting. The other numbered pages are templates to map to their
corresponding HTTP status codes where the host supports custom error documents.
Serving these HTML files directly is only a preview, not a way to set an HTTP
status code. The under-construction page is a normal route. No catch-all
redirects or server configuration are installed by this change.

## Cookie preferences and privacy

A shared floating phosphermoth notice appears until a visitor makes a
choice. Essential consent storage lasts up to 90 days. YouTube embeds,
Adobe InDesign embeds, saving the Acoustic Cabinet arrangement, saving the Optical
Cabinet arrangement, saving the Synaesthetic Cabinet arrangement, saving the Compression Cabinet arrangement, and Google Fonts requests are separate optional choices
and remain off until accepted. Older choices preserve their original expiry;
new categories default to off. Revoking a layout preference removes that
layout’s storage. Revoking Google Fonts restores the local typeface. Declining does not block
ordinary local content or the Cabinets themselves. A visitor can change
or withdraw choices through the footer or the privacy page.

`assets/cookie-consent.js` must run before `assets/audio-workspace.js`.
External embeds must use `data-cookie-src` with a corresponding
`data-cookie-category`, not an eager `src`. The Musical Tele-Visions local
script is deferred using `data-cookie-script`; its original player code
is unchanged.

The privacy page describes the storage and third-party integrations found
in the static repository. Before making the migration public, confirm the
production host's identity, access-log retention, processing countries
and privacy terms, and audit third-party cookie behaviour on the deployed
site (both before and after consent). The production host or CDN could
add storage or tracking not present in this code. Update the notice if
additional purposes or providers are introduced.

## Synaesthetic Cabinet

Open `/synaesthetic-cabinet/` to combine the original Acoustic and Optical Cabinet engines in
one audiovisual instrument. The workspace starts paused and silent with a
photosensitivity warning; Play starts animation and Enable sound separately
activates the local synthesiser. No capture permissions or external assets
are required.

- A shared XY pad or closed Bézier graph drives any of its assigned routes.
  Click to add points, drag to move, Alt-drag or Alt-arrow to shape the curve.
  Points remain editable during playback. Trace and stepped motion share the
  tempo-based loop phase. All three Cabinet graphs share the numbered Acoustic Cabinet
  anchors and curve-handle styling. During playback, Synaesthetic Cabinet displays a
  dashed ring for the shared XY control and a moving relative-pitch cursor
  for the current arp step, returning to the ring on rests. This is a display
  only: the underlying XY routes are unchanged.
- The audio engine has oscillator, white/pink noise and FM sources, key and
  octave, ADSR/pitch envelope, filter, delay, chorus and flanger. The arp
  uses the common clock, with up to 16 steps and four octaves.
- Image A is above optional B, with opacity and blend controls. The source
  selection includes procedural waves, geometric fractals, perspective
  tunnels, typography and a locally imported still. Both A and B have independent
  source-specific fractal, geometric and tunnel parameters; travel
  counts follow the shared bar loop, with a continuously integrated 0–12×
  travel speed multiplier (zero holds, signed counts reverse). Speed and
  geometry can be linked to audio analysis, the XY graph or the dual envelopes.
  Circular tunnels have transverse ribs; polygonal tunnels have facet seams
  and roundness, with 100% matching the cylinder. Spiral and checker tunnels
  retain their own angular patterns. B also has independent angle,
  distortion and spatial frequency. Julia sources independently orbit their
  routed real/imaginary seed on the shared bar loop, with adjustable radius
  (zero freezes the orbit) and orbits per loop. Other procedural sources
  have independent motion amount and motion cycles: a Mandelbrot initial-seed
  orbit, smoothly changing Sierpiński recursion, hexagonal ring motion,
  Truchet tile transitions, noise/grain evolving through four smoothly
  interpolated seed fields, and propagating wave phases.
  Zero motion leaves the original pattern stationary. Default zoom and rotation
  routes are off; enable them separately if wanted. RGB
  separation and pixelation reuse the Optical Cabinet effect engine.
- The dual envelopes have beat-relative rates and an adjustable A/B blend.
  Route shared X/Y, envelopes, beat and arp signals, synth level/frequency
  bands/generated pitch, or sampled image brightness/hue/contrast to sound
  or image parameters. Each route has output range (reverse for inversion),
  depth and an enable switch. Routes are processed top-to-bottom. The target
  menu tracks the selected sources and enabled layers; incompatible routes
  pause without losing their settings and resume when the target returns. Image
  analysis uses the previous completed frame and a moving scanline; the
  guide is outside the captured canvas. Measurements are smoothed and
  routed values are bounded; no pixel streams feed speakers directly.
- Enable sound to record an audiovisual WebM where the browser supports
  canvas capture and WebM MediaRecorder. Continuous mode records while
  playing until manually stopped; Linked mode starts at the origin and
  captures one tempo/bar loop; Ping-pong records a forward and reverse
  pass. The graph, envelopes, arpeggio and procedural motion follow the
  reflected transport, but sound is synthesised live rather than sample
  reversed. The elapsed-time indicator and progress bar retain the last
  take duration. Recordings are limited to 120 seconds (or 64 MiB) and
  can be downloaded after stopping. PNG captures the current canvas.
  Recording stops on pause, audio disable, hidden tab or project reopening.
- Save/Open JSON stores the generator parameters, modulation routes and
  editable graph, not uploaded images, generated media or playback state.
  Opening a project stops audio and motion; reselect any imported image.
  Layouts use the existing arrange/free-drag geometry. Enable Remember layout
  in the Cabinet toolbar (or Cookie preferences) to automatically save and
  restore the panel order, free/docked mode, positions and sizes in the same
  browser; narrower screens still fall back to a docked grid. Turning it off
  removes only the saved arrangement, not the current workspace.

Run the combined regression suite with `node --test tests/*.test.cjs`.

## Site maintenance and deployment checks

All ordinary pages use the same nine navigation destinations (the Songs link
has separate desktop and mobile targets). The navigation fills the viewport
inside the site gutters. `site-navigation.js` measures the actual rectangles
of neighbouring visible links and draws decorative separators at their
midpoints, without placing a separator at a row break. With JavaScript
disabled, navigation remains usable without the decorative dots.

The Pause motion button remembers the user's explicit choice in the current
tab session. It pauses the local decorative video loops, portfolio motion
and decorative CSS animations without changing the user's individual Cabinet
or television playback controls. The original system reduced-motion
preference remains respected. The session preference is documented in the
privacy policy and is removed when the user resumes motion.

Ordinary pages have unique descriptions, canonical URLs on
`https://heketrocera.co.uk/`, and social metadata using the existing moth
logo. The sitemap contains ordinary public routes only; the error and
maintenance pages keep their noindex metadata. When the migration is
deployed, check the live URLs, external embeds and social previews.

The GitHub Actions workflow runs JavaScript syntax checks and the full
Node regression suite on pushes and pull requests. No package installation
or build is needed.


The three creative workstations use the canonical routes
`/acoustic-cabinet/`, `/optical-cabinet/` and `/synaesthetic-cabinet/`.
The former /audio-toys/, /image-toys/ and /signal-toys/ paths are static
redirect pages, with a no-JavaScript fallback link and meta refresh. The
navigation, canonical/social metadata and sitemap use the new paths.
Internal module names, existing storage keys and versioned JSON formats
are retained for compatibility.

## Compression Cabinet

The fourth Cabinet is a browser-local compression and colour laboratory at
`/compression-cabinet/`. Begin with procedural colour bars, gradients, chroma
resolution patterns, zone plates, noise, transparency ramps or test tones, or
inspect an uploaded image, audio file, video or Cabinet project. File signatures
identify media before decoding; ambiguous WebM/MP4 track types are resolved by
the browser. Project files restore validated settings, with Optical/Synaesthetic
procedural renderers and an approximate offline Acoustic/Synaesthetic synth
render. Recorded samples, external fonts, and audio-reactive measurements are
not embedded; uploaded image layers may be reattached.

- The colour lab demonstrates full/limited-range BT.601, BT.709 and BT.2020
  non-constant-luminance YCbCr matrices, an analogue PAL YUV model, reversible
  YCoCg (as used by FLIF), RGB and greyscale. Decode matrix/range deliberately
  may differ from encoding; view components, sample individual pixels, and
  compare scopes, output and absolute error. Chroma sampling and quantisation
  are raster preprocessing, not direct control of the browser's internal
  JPEG/WebP codec.
- Chain real JPEG, PNG, WebP (browser capability dependent), QOI, binary
  Netpbm and RLE TGA round-trips, repeatedly from the original, cumulatively,
  or with feedback. Creative DCT, wavelet, progressive reconstruction,
  bitplane, dithering, row displacement and packet-loss experiments are models
  rather than implementations of the named codecs. Encoded-byte mutation is
  separate; invalid streams are downloadable with an explicit clean-preview
  fallback. FLIF/BPG files are identified but not decoded; JPEG XL and JPEG
  2000 input require native browser support. No FLIF encoder is bundled.
- Combine two modulation envelopes or plot an editable, curved or stepped
  time graph. Target generation counts, quality, chroma/luma controls,
  artefacts, byte mutation or effective audio bit depth. Export still images,
  GIF, APNG, animated WebP, PNG sequence ZIP or supported native WebM/MP4
  recordings; linked and ping-pong render finite loops, continuous records
  a silent processed canvas. Native video transparency and precise timing
  are not guaranteed. Audio supports resampling, channel conversion, bit
  depth and PCM WAV, with optional native Opus/AAC containers and requested
  bitrate. Video audio is not carried into the visual exports.
- Resource caps keep experiments bounded (64 MiB source, working dimensions,
  30 seconds of audio, frame/generation budgets and a two-minute live capture).
  Browser output format support is checked before recording. Recipe JSON stores
  settings, not source media. Position/size/order of instruments can be saved
  only with the independent Compression Cabinet layout preference.

### Compression Cabinet · second iteration

- **Patch synthesis**: the built-in Synth patch source and imported Acoustic or
  Synaesthetic patch settings expose waveform overrides, transposition, filter
  cutoff, FM index, playback speed and level. This remains an offline
  reconstruction, not the original live sound graph or a recovered recording.
- **Audio generations**: choose up to four stages and eight generations, with
  independent, cumulative or feedback input. Real round-trips include PCM WAV
  at 8/16/24 bits, G.711 μ-law/A-law WAV, and IMA ADPCM WAV. The packed 4-bit
  DPCM stage is a laboratory format, not standard interchange. AAC and Opus
  remain browser-dependent *final exports*, not stages in this chain. Audio
  preview processing uses a local worker where available, with a synchronous
  fallback; obsolete preview jobs are terminated and a brief debounce avoids
  needless work during slider edits.
- **Loop listening / null testing**: enable Loop listening and explicitly
  choose processed, original or residual. The Web Audio monitor keeps playing
  and phase-aligns short crossfades when the processed buffer changes. No
  sound plays automatically on import. Where Web Audio is unavailable,
  ordinary native looping remains available without the live buffer replacement.
  The residual is the common-rate/channel source minus reconstructed PCM,
  including sample rate and stereo loss; listen, save it as WAV or promote it
  to the working source. This is a sample-domain difference measurement,
  not a psychoacoustic quality score.
- **Audio artefacts**: FFT magnitude quantisation, band rejection, magnitude
  freezing, packet loss/concealment, buffer displacement, effective sample
  rate automation, mid/side quantisation, signed PCM bitplane masking and a
  linked-channel dynamic range compressor. These are models/preprocessing and
  not implementations of AAC/Opus's psychoacoustic coding algorithms.
- **Visualisers**: original/processed/residual spectrograms, spectra and
  waveforms; sample bitplanes, packet maps, per-generation size/error,
  decoded-block DCT, image bitplanes and encoded byte mosaics. Export PNG
  or an animated APNG/GIF. Image DCT is measured from decoded pixels and the
  byte map marks actual mutation where the clean stream is available.
- **Temporal coding model**: keyframe interval/removal, reference freeze,
  block prediction/displacement, frame repeat/drop. The model feeds the
  authentic still-image encoding chain; it does not change a native video
  bitstream. Two measurement routes retain the most recently measured audio
  and image statistics in memory and affect the next processing pass (the
  other medium can be selected later). This is discrete cross-media feedback,
  not simultaneous audiovisual streaming. Recipe JSON stores route settings
  but not measurements, media or listening state.
- **Extra formats**: local PCX RGB RLE and Radiance RGBE (shared-exponent
  linear RGB, SDR raster conversion), indexed GIF still export and the
  corresponding generation stages. PCX supports 8-bit indexed and 24-bit
  RGB input. The raster workspace does not preserve HDR or alpha in PCX/RGBE.

### Long-run encoder

The dedicated batch panel accepts **1–1,000,000 completed round-trips**.
It is deliberately separate from the eight-generation interactive preview.
Specify a small image working edge (down to 16 pixels) or a short audio
excerpt (down to 20 ms), then start an explicit job. Select an independent
image/audio compression type or use the corresponding preview codec chain.
Direct JPEG/WebP has its own quality control and modulation target; direct audio uses a fixed codec
precision. Chain mode cycles through actual encoding stages, omitting “No codec”;
cumulative, independent and feedback modes are respected. Optional
preprocessing reapplies the configured compression artefacts each pass.
No pass is skipped, treated as an extrapolation, or counted merely because
the output has converged. A failed encode/decode stops the run and leaves
the last successful checkpoint available.

Processing cooperatively yields to the page, with pause/resume, cancellation,
completed-pass count, active elapsed time and an estimate based on observed
throughput. Native encoding speed, browser scheduling, clip length and
resolution determine the actual runtime; one million passes can take hours
or longer. The tab must remain open. For large experiments, start at a
small resolution/short excerpt and measure the rate before increasing the
target. Logarithmic checkpoints (1, 2, 5 times powers of ten and the last
completed pass) retain up to 32 MiB of encoded streams/raster snapshots.
The report preserves older checkpoint metadata even when binary snapshots
are evicted. Export the latest actual stream, a ZIP with retained checkpoint
streams and report, an image checkpoint APNG, or use the latest decoded
output as a fresh source. The APNG samples real checkpoints rather than
attempting a million-frame animation.


### Compression parameter diagrams

The Colour laboratory displays the actual subsampling block geometry and
nominal quantisation transfers. Audio laboratory shows signed PCM quantisation.
Patch controls include an editable ADSR override and initial one-pole filter
response. Imported envelope settings remain the default; attack and decay are
fitted proportionally and release is bounded to the retrigger interval of
the approximate offline synthesiser. The envelope plot uses the same
calculation as the audio render. Audio effects display the FFT passband,
steady-state compressor characteristic and an illustrative compressor gain
response to a test pulse. These parameter diagrams are not signal measurements;
the existing compression visualisers display measured source/output data.

The Long-run encoder offers direct JPEG, PNG, WebP, GIF, QOI, TGA, PCX,
Netpbm and RGBE, plus a reversible YCoCg-R packing experiment. The latter
stores every component and alpha in two opaque RGB pixels per source pixel,
round-trips them through a standard PNG encoder and reverses the transform.
The raw downloaded stream is packed PNG, not FLIF or a normal-viewable
raster; **Use latest decode as source** restores the image. FLIF, FLAC,
Opus and AAC long-run codecs are explicitly unavailable, rather than
simulated or counted as genuine encodings. PCM, G.711, IMA ADPCM and the
laboratory DPCM scheme are supported locally for audio round-trips.


### Magnified comparison detail

The Comparison Monitor has an optional original/processed magnified view
with a shared working-raster crop (1–32× zoom). Select an inspection point
by clicking either main view or use arrow keys (Shift + arrow moves ten
pixels). A dashed outline marks the selected region; both detail canvases
retain the exact RGBA samples and use nearest-neighbour display scaling.
This is display-only, does not trigger re-encoding or change exported
media, stays available in split/difference modes, and is hidden for audio.
The visibility and zoom settings are retained in Compression recipes.


### Synaesthetic bitcrusher and arrangement grids

The Sound Generator includes the Acoustic Cabinet's AudioWorklet bitcrusher:
2–16 bit PCM quantisation, sample-rate reduction by 1–64, and an independent
wet/dry mix. Enable it before or during playback. Worklet loading is lazy
and fails open to dry audio; recordings and audio-driven image routes receive
the post-crusher limited signal. The routing matrix exposes the three
amounts when the effect is enabled. Project JSON remembers the effect and
its settings without activating sound. The Image Generator also offers
1–8 bit colour precision independently of its existing pixel-size effect;
both may be modulated.

In free-position arranging mode, the Acoustic, Optical, Synaesthetic and
Compression Cabinets use matching 24-pixel workspace grids. The grid is a
layout guide, not a snap constraint, and disappears when arranging is done.

### Cabinet sessions and randomisation

All four Cabinets offer **Remember session**, **Reset session**, and **Randomise** with a function-group lock menu. Session permission is separate from the existing per-Cabinet layout permissions. Sessions restore validated local project settings and locks, with playback and sound off; uploaded media and recorded takes are not stored. Reset restores initial settings and clears randomisation locks without resetting window geometry. It does not delete an Acoustic recording.

The Acoustic loop deck accepts local audio files and supported video soundtracks (up to 64 MiB / five minutes), which it converts to PCM WAV for looping, effects and downloading. Compression accepts local image, audio, video and JSON inputs; **Use video soundtrack** and **Return to video** switch between the two tracks of a supported video. Its audio processing retains the existing 30-second duration limit: longer sources default to their first 30 seconds, and the Media inspector allows the start and length to be changed before applying another excerpt. Browser support determines which source containers and codecs can be decoded.

### Cabinet upload and audio playback feedback

File pickers report the selected filename and a specific rejection reason (for example, an empty file, size/duration or image-dimension limit, unsupported/damaged media, or invalid project JSON). Feedback remains beside the input independently of preview rendering. Compression accepts adjustable audio excerpts of up to 30 seconds, from supported WAV, compressed audio or video soundtracks. The source stays unchanged; the selection is applied to the preview, audio measurements and exports. Local files must fit within 64 MiB; native Web Audio decoding (e.g. MP3) additionally has a 10-minute source limit to bound full-track decoding memory. Supported PCM, G.711 and IMA WAV files read the chosen samples directly without this duration limit. Availability of native formats depends on the browser decoder.

The Compression Comparison monitor switches between visual animation controls and original, processed, and residual audio audition. Original audio is available immediately after decoding; processed and residual audition wait for the first successful render. If processing fails or is updating, the monitor explains why and retains the previous completed result where available. Playback is always explicit.
