# Deploying and embedding Mason Gallery

[Run the live integration example](https://mason-gallery.rezics.com/integration/) to try two independent galleries, a viewer and a picker. All four share the same rendering code. Each frame owns its keyboard bindings, selection, theme and scroll position.

## Self-hosting

Use Node.js 22.12 or newer. Download the `mason-gallery-VERSION.tgz` asset from [Releases](https://github.com/rezics/mason-gallery/releases). Install the file with `npm install -g ./mason-gallery-VERSION.tgz`, substituting the version you downloaded. From a checkout, run `bun install`, `task build:cli` and use `node packages/cli/dist/index.js` in place of `mason-gallery`.

```sh
mason-gallery --port 8080 --root ./photos --no-open
```

Open [the local gallery](http://127.0.0.1:8080/). The server listens on IPv4 loopback. Without a source it serves the website and the local browser app at `/app/`. With a source it also serves the read-only API and opens that gallery by default. The source is shared with **all clients able to access the server**. Choose a dedicated directory. Dotfiles and symlinks are skipped. The CLI reads raster images, with no archive extraction or mutation endpoints.

For network access, put an authenticated HTTPS reverse proxy in front of the entire service, including the API. Pass the public origin using `--origin https://photos.example.com` and preserve the Host header. Add `--parent https://editor.example.com` for each trusted embedding origin. This sets the frame policy and grants no filesystem operations. Keep private galleries on the same site as the host when relying on browser cookies. A static deployment of `packages/web/dist` can also use your own manifest endpoint.

## Direct invocation

Pass a URL-encoded manifest address to `/embed/?manifest=/api/v1/gallery`. Append `&mode=viewer&start=IMAGE_ID` to open one original. The gallery stays usable in a tab if fullscreen is unavailable. For a plain iframe, set a height and grant fullscreen.

```html
<iframe src="/embed/?manifest=/api/v1/gallery" title="Photos"
  style="border:0;width:100%;height:70vh" allow="fullscreen"></iframe>
```

## JavaScript

Load the module from the gallery origin or import `mason-gallery/embed` from the installed package. For a bundled SDK, set `endpoint` to the deployed frame URL. Browser URLs in the options resolve against the host page. Use a container with a nonzero height.

```js
import { mountGallery, openViewer, pickImage } from "/mason-gallery.js"

const source = { endpoint: "/embed/", manifest: "/api/v1/gallery" }
const gallery = mountGallery(document.querySelector("#photos"), {
  ...source, theme: "system", language: "zh-hans",
  onEvent: ({ type, id }) => console.log(type, id)
})

document.querySelector("#preview").onclick = () => openViewer({
  items: [{ id: "cover", src: "/images/cover.jpg", path: "Album/Cover.jpg" }],
  start: "cover"
})
document.querySelector("#choose").onclick = async () => {
  const id = await pickImage(source)
  if (id !== null) gallery.open(id)
}
// Call gallery.destroy() when the host view unmounts.
```

The picker resolves with a single ID or null on cancellation. It accepts an AbortSignal. The viewer and gallery return a handle with `frame`, `open(id)`, `close()` and `destroy()`. Use `start` for an ID beyond the first page. Calling `open` requires an already loaded ID.

## Web Component and React

```html
<script type="module" src="/mason-gallery.js"></script>
<mason-gallery manifest="/api/v1/gallery" theme="dark"
  style="display:block;height:70vh"></mason-gallery>
```

Listen for DOM events such as `mason-change` or `mason-pick` on the custom element. The selected ID is in `event.detail.id`. In React use the browser entry with a stable options object and your own installation of React.

```jsx
import { MasonGallery } from "mason-gallery/react"
const options = { endpoint: "/embed/", manifest: "/api/v1/gallery" }
export function Library() {
  return <MasonGallery options={options} style={{height: "70vh"}} />
}
```

## Manifest v1

`GET /api/v1/gallery?limit=100&offset=0` accepts page sizes from 1 to 500. The CLI indexes the configured root and rechecks it on a fresh listing after one minute. Each item has a unique string ID and a URL. Include dimensions for stable initial layout, a slash-separated path for folder navigation and a thumbnail for lower bandwidth. A missing thumbnail falls back to the original. The server generates WebP previews on demand with four concurrent conversions and a 32 MiB memory cache. Opening the viewer requests originals and preloads adjacent images. IDs are opaque to clients.

```json
{
  "version": 1,
  "items": [
    {"id":"a","path":"Trip/01.jpg","src":"./full/a.jpg","thumb":"./small/a.webp","width":1600,"height":900}
  ],
  "next": null
}
```

Media URLs resolve relative to the current manifest. A non-null `next` is a same-origin next-page URL. The client loads more pages near the end of the grid or viewer. External manifest servers must allow CORS for the frame origin. The client uses HTTP(S), rejects URL credentials and does not follow manifest redirects. Use a trusted manifest, and keep secrets out of query strings and host messages.

## Native host or direct message integration

Create the frame with `/embed/?parent=URL_ENCODED_HOST_ORIGIN`. Always check the event origin and the exact frame window, and use the gallery origin as the postMessage target. Every message carries `channel: "mason-gallery/v1"`.

1. Wait for `{channel, type:"ready"}` and reply once with `{channel, type:"init", config}`. The configuration takes either `items` or `manifest`, one of the modes `gallery`, `viewer`, `picker`, and optional language, theme and start ID. Use absolute URLs in raw messages.
2. After `loaded`, send `{channel, type:"open", id}` or `{channel, type:"close"}`.
3. Handle `change`, `pick`, `close` and `error`. Media events return IDs. Destroy the frame and unregister listeners on unmount.

The reference host is in [public/mason-gallery.js](../public/mason-gallery.js). The [example page](../public/integration/index.html) runs directly from the CLI at `/integration/`.

## Remote galleries

On desktop choose **File → Open remote gallery**. In the standalone [Web app](https://mason-gallery.rezics.com/app/), use **Open remote gallery** under the folder button. You can enter a manifest URL or a public WebDAV collection. Direct WebDAV requires HTTPS (or loopback), browser access to PROPFIND with Depth and Content-Type headers, and access to the original images. Direct connections have no server-side thumbnail generator. When you control the server, use the gateway below for private sources or large originals.

### Read-only WebDAV gateway

```sh
mason-gallery --webdav https://dav.example.org/albums/ --port 8080 --no-open
```

Use a read-only account. Configure the service environment with `MASON_DAV_USER` and `MASON_DAV_PASSWORD` for Basic authentication, or only `MASON_DAV_TOKEN` for Bearer authentication. Never put a password in a URL. The host selects a single collection at startup. A client cannot request an arbitrary upstream address. The gateway uses Depth 1 PROPFIND requests, ignores redirects and links outside the configured collection, and streams image content on demand. Publishing a private source makes it available to anyone who can reach the gateway, so restrict client access separately.

The gateway lists the collection before returning the first page. Use a smaller collection if it exceeds 64 levels, 10,000 directories, 200,000 entries or 16 MiB per directory response. The memory cache only contains previews. Creating a preview downloads the remote original on the gateway. The original is fetched again when opened. Retry a failed listing from the gallery. After a restart the gateway rebuilds the catalog on demand.

By default, open the CLI URL directly. To let an application on another origin read the API, add `--allow-origin https://editor.example.com` for each trusted client. For desktop WebViews, use the exact origin for that installation, such as `http://tauri.localhost` or `tauri://localhost`. Enabling cross-origin access allows cross-origin image display. The API and iframe allowlists are separate. Restrict the network boundary and use an authenticated reverse proxy for shared deployments.

### SFTP, SMB, S3 and other storage

Configure a read-only [rclone remote](https://rclone.org/overview/) named `photos`. Keep its credentials in rclone. Start the [WebDAV bridge](https://rclone.org/commands/rclone_serve_webdav/) on loopback, then run Mason Gallery in another process.

```sh
rclone serve webdav photos:albums --read-only --addr 127.0.0.1:8686
mason-gallery --webdav http://127.0.0.1:8686/ --port 8080 --no-open
```

Use the same bridge for SFTP, SMB, S3, FTP and FTPS configurations. Configure the backend protocol and encryption in rclone. For a local smoke test, replace `photos:albums` with a directory containing a few images. Check `http://127.0.0.1:8080/api/v1/gallery` and open the gallery root to verify thumbnail and original loading.
