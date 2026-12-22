import { Readable } from "node:stream";
import { XMLParser } from "fast-xml-parser";
import {
  collection,
  type DavMember,
  davListing,
  propfindBody,
  walkDav,
} from "../../core/src/lib/webdav";
import { type Entry, imageType, type Source } from "./gallery";

const xml = new XMLParser({
  removeNSPrefix: true,
  parseTagValue: false,
  trimValues: false,
  isArray: (name) => name === "response" || name === "propstat",
});
type DavResponse = {
  href?: string;
  propstat?: {
    status?: string;
    prop?: {
      resourcetype?: unknown;
      getetag?: string;
      getlastmodified?: string;
      getcontentlength?: string;
    };
  }[];
};
export function parseListing(text: string): DavMember[] {
  const rows = xml.parse(text)?.multistatus?.response as
    | DavResponse[]
    | undefined;
  if (!Array.isArray(rows)) throw Error("Invalid WebDAV response");
  const result: DavMember[] = [];
  for (const row of rows) {
    if (typeof row.href !== "string") continue;
    const properties = row.propstat?.find((p) =>
      p.status?.includes(" 200"),
    )?.prop;
    if (!properties) continue;
    const kind = properties.resourcetype;
    result.push({
      href: row.href,
      directory:
        typeof kind === "object" && kind !== null && "collection" in kind,
      revision:
        properties.getetag ||
        [properties.getlastmodified, properties.getcontentlength].join("-"),
    });
  }
  return result;
}

export function webdavGallery(
  address: string,
  env: NodeJS.ProcessEnv = process.env,
): Source {
  const root = collection(address);
  const {
    MASON_DAV_USER: user,
    MASON_DAV_PASSWORD: password,
    MASON_DAV_TOKEN: token,
  } = env;
  if (token && (user || password))
    throw Error("Choose Basic or Bearer authentication");
  if (Boolean(user) !== Boolean(password))
    throw Error("WebDAV requires both username and password");
  const headers = new Headers();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  else if (user)
    headers.set(
      "Authorization",
      `Basic ${Buffer.from(`${user}:${password}`).toString("base64")}`,
    );
  const list = async (url: URL) => {
    const requestHeaders = new Headers(headers);
    requestHeaders.set("Depth", "1");
    requestHeaders.set("Content-Type", "application/xml; charset=utf-8");
    const response = await fetch(url, {
      method: "PROPFIND",
      body: propfindBody,
      headers: requestHeaders,
      redirect: "error",
      signal: AbortSignal.timeout(20000),
    });
    return parseListing(await davListing(response));
  };
  return async () => {
    const entries: Entry[] = [];
    for await (const item of walkDav(root, list)) {
      if (!imageType(item.path)) continue;
      entries.push({
        name: item.path,
        revision: item.revision,
        async open(signal) {
          const response = await fetch(item.url, {
            headers,
            redirect: "error",
            signal: AbortSignal.any([signal, AbortSignal.timeout(120000)]),
          });
          if (!response.ok || !response.body)
            throw Error("Remote image unavailable");
          return Readable.fromWeb(
            response.body as import("node:stream/web").ReadableStream<Uint8Array>,
          );
        },
      });
    }
    return entries;
  };
}
