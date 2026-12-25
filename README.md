# Heketrocera site

Static migration starter for heketrocera.co.uk. The pages use HTML and a shared stylesheet. Folder-based pages have an `index.html` so their public addresses can end in a slash.

## Preview locally

Open this folder in VS Code and launch Live Server from the root `index.html`. You can also use any static HTTP server with this folder as its document root.

## Routes

- `/` is the portfolio homepage.
- `/heketroceran-songs/` and `/musical-tele-visions/` give the former homepage sections their own pages.
- `/video-windows/` is the former Socials Portfolio, presented as native window-style cards.
- `/kafkatron/` is the intro. Its eleven scenes are direct subfolders and follow the existing adventure branches. Exhibition material belongs at `/kafkatron/about/`.
- `/leahs-cv/`, `/audio-toys/`, `/zines/` and `/ccsources/` keep their current paths.

## Migration status

This first commit establishes the routes and includes five silent VP9 WebMs under `assets/video/kafkatron/`. The About page has a local media preview. Most page copy, images, audio and embeds still need to be migrated.

Move the Musical Tele-Visions HTML and its local dependencies into a dedicated embed folder. Keep the newspaper PNGs for the initial build and migrate them to HTML once the InDesign sources are available. Restore the word-by-word reveal with CSS and JavaScript while keeping the adventure text accessible without animation.

When choosing the production host, map `/aboutkafkatron/` to `/kafkatron/about/` and each old scene URL such as `/hound/` to its new path under `/kafkatron/`. Keep the WordPress export and original media backed up separately.
