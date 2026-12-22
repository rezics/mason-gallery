import type { WImage } from "@/types";
import type { RemoteSource } from "@/types/platform";
import { manifestPage } from "./galleryProtocol";
import {
  collection,
  type DavMember,
  davListing,
  propfindBody,
  walkDav,
} from "./webdav";

async function list(url: URL, signal: AbortSignal): Promise<DavMember[]> {
  const response = await fetch(url, {
    method: "PROPFIND",
    headers: { Depth: "1", "Content-Type": "application/xml" },
    body: propfindBody,
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
    signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]),
  });
  const doc = new DOMParser().parseFromString(
    await davListing(response),
    "application/xml",
  );
  if (doc.documentElement.localName !== "multistatus")
    throw Error("Invalid WebDAV response");
  const members: DavMember[] = [];
  for (const row of doc.getElementsByTagNameNS("DAV:", "response")) {
    const href = row.getElementsByTagNameNS("DAV:", "href")[0]?.textContent;
    const status = Array.from(
      row.getElementsByTagNameNS("DAV:", "propstat"),
    ).find((p) =>
      p
        .getElementsByTagNameNS("DAV:", "status")[0]
        ?.textContent?.includes(" 200"),
    );
    if (href && status)
      members.push({
        href,
        directory:
          status.getElementsByTagNameNS("DAV:", "collection").length > 0,
        revision: "",
      });
  }
  return members;
}

// Used by both webview adapters. Private DAV credentials stay at the CLI
// gateway. Direct WebDAV requires a server that permits browser PROPFIND.
export async function* remoteImages(
  source: RemoteSource,
  signal: AbortSignal,
): AsyncGenerator<WImage[]> {
  if (source.kind === "webdav") {
    let batch: WImage[] = [];
    for await (const file of walkDav(collection(source.address), (url) =>
      list(url, signal),
    )) {
      if (!/\.(avif|png|jpe?g|jfif|webp|bmp|gif)$/i.test(file.path)) continue;
      batch.push({
        source: file.url.href,
        relativePath: file.path,
        width: null,
        height: null,
      });
      if (batch.length >= 50) {
        yield batch;
        batch = [];
      }
    }
    if (batch.length) yield batch;
    return;
  }
  const address = new URL(source.address);
  if (
    address.username ||
    address.password ||
    !["http:", "https:"].includes(address.protocol)
  )
    throw Error("Invalid manifest");
  let href: string | undefined = address.href;
  const seen = new Set<string>();
  const ids = new Set<string>();
  while (href) {
    if (seen.has(href) || seen.size >= 10000)
      throw Error("Manifest page limit");
    seen.add(href);
    const page = await manifestPage(href, signal);
    yield page.items.map((item) => {
      if (ids.has(item.id) || ids.size >= 200000)
        throw Error("Invalid manifest IDs");
      ids.add(item.id);
      return {
        source: item.src,
        relativePath: item.path,
        width: item.width ?? null,
        height: item.height ?? null,
        thumbnails: item.thumb
          ? [{ source: item.thumb, width: 640, height: 640 }]
          : undefined,
      };
    });
    href = page.next;
  }
}
