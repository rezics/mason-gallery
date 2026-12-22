# CHANGELOG

## [2.7.0] - 2026-12-23

### added
- Open a gallery manifest or browser-accessible WebDAV collection on desktop or in [the Web app](https://mason-gallery.rezics.com/app/). Remote sources are read-only and kept out of local file operations and position history.
- Serve private WebDAV collections with `mason-gallery --webdav https://dav.example.org/photos/ --port 8080`. Configure Basic or Bearer authentication on the server. No credentials are sent to the embedded client.
- Connect other storage via a read-only rclone bridge. See the [setup and deployment guide](https://github.com/rezics/mason-gallery/blob/v2.7.0/docs/web.md#remote-galleries) and [live embedding example](https://mason-gallery.rezics.com/integration/).

## [2.6.0] - 2026-12-23

### added
- Deploy a read-only gallery from a local folder with `mason-gallery --root ./photos --port 8080` on Node.js 22.12 or newer. Includes a paginated JSON API, bounded thumbnail cache and streamed originals.
- Embed an isolated gallery, launch a viewer or pick an image by ID using JavaScript, React, a Web Component or the v1 iframe protocol.
- Try the [two-instance demo](https://mason-gallery.rezics.com/integration/) and follow the [integration guide](https://github.com/rezics/mason-gallery/blob/v2.6.0/docs/web.md).

## [2.5.0] - 2026-12-23

### added
- Choose Classic (default), Minimal or Organize in Gallery preferences or quick controls. Organize shows file names and offers direct selection for ordinary desktop files.
- Follow the current directory while viewing originals. Use fullscreen, rotate, zoom, slideshow and configurable fading controls. Enable optional position memory for the last 32 single-source galleries.
- Browse mixed folder and archive drops, separate same-name roots and optionally limit a selected directory to its immediate files.

### improved
- Build the directory tree as batches arrive and probe desktop image sizes one page at a time. Refresh now respects the requested sort order.
- Skip locked placeholders during playback and return to the last viewed image when closing. Existing settings migrate to version 6. Browsers can deny fullscreen and keep the viewer in the tab.

## [2.4.1] - 2026-12-23

### fixed
- Keep the visible image in place when resizing the gallery or changing column count. The counter and jump controls now use actual tile positions ([#28](https://github.com/rezics/mason-gallery/issues/28)).
- Drag original files from the desktop grid with their original names, including images inside archives. In browsers, use Download original when dragging to a folder is unsupported ([#29](https://github.com/rezics/mason-gallery/issues/29)).

## [2.4.0] - 2026-11-26

### added
- play and pause automatic image advancement from the single-image viewer, with a configurable interval in Settings → Gallery ([#27](https://github.com/rezics/mason-gallery/issues/27))

### fixed
- gallery columns now fit within the viewport without a horizontal scrollbar

## [2.3.0] - 2026-10-11

### added
- customize keyboard, mouse, and wheel bindings in Preferences → Controls & shortcuts ([#24](https://github.com/rezics/mason-gallery/issues/24))
- Wheel navigation preset: the wheel changes images, and the left and right mouse buttons zoom
- settings search that focuses the matching control

### fixed
- the Windows installer keeps the selected language on the system integration page
- upgrading from v2.2.0 finds the previous publisher's install directory before uninstall
- an explicitly chosen install directory is preserved

### migration
- saved settings move to schema 4 and keep the current viewer controls
- v2.2.1 can install this release through the signed updater

## [2.2.1] - 2026-10-06

### fixed
- desktop update checks now use releases with a complete signed update manifest; release builds verify all supported platforms before publication
- update queries time out after 15 seconds and show the failure reason when a manual check fails
- failed update refreshes clear stale installation state; repeated manual checks can show their result again
- web landing-page folder drops open the app with the selected folders

### added
- desktop system open-with integration for folders and archives, with registration controls in Settings

### migration
- the updater signing key has changed: manually install v2.2.1 if upgrading from v2.2.0 or earlier, then use this version as the starting point for future automatic updates
- v2.2.1 can check the update feed; while it remains the latest release, a manual check reports that the app is up to date

## [2.2.0] - 2026-09-01

### added
- desktop multi-select: mark images, persist the selection, batch-move to a folder, or move to trash ([#14](https://github.com/rezics/mason-gallery/issues/14))
- open zip, rar, 7z, cbz, and cbr archives as galleries (desktop), including passwords and solid-archive warnings
- gallery library for folders and archives, with favorites, recent, rename, search, and type filters
- drop folders or archives into the app and choose whether to add them to the library
- lazy folder thumbnails and scan-time archive thumbnails; the grid uses thumbnails, the viewer uses originals
- settings sections for general, appearance, gallery, files, and cache
- light, dark, and system theme
- Simplified Chinese and Japanese, in addition to English and Traditional Chinese
- desktop update checks: manual check, automatic check toggle, and install-now or later
- collapsible app sidebar and folder-sidebar default
- web marketing site with locale routes (en, zh-hans, zh-hant, ja)

### changed
- redesign the management shell and settings around a shared library home
- split durable library data from disposable thumbnail and extract caches
- web app ships as an Astro site with automatic locale routing

### performance
- parallel thumbnail generation during archive scans
- on-demand folder thumbnails for the masonry grid
- viewport-aware column breakpoints

## [2.0.0] - 2026-04-08

### added
- introduce monorepo architecture (core, desktop, web, cli)
- add multi-platform support (desktop, web, cli)
- add folder sidebar and directory tree
- add position indicator and jump
- add incremental refresh and scan progress
- add i18n support

### changed
- migrate desktop to tauri v2 and react 19
- redesign UI with new layout and top menu bar
- introduce platform abstraction layer

### performance
- add axum-based local image server
- parallelize image scanning with rayon
- optimize virtual scrolling and layout prefill

### developer
- replace eslint + prettier with biome
- add github actions ci/cd

### breaking
- full rewrite, no migration from v1
