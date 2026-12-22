// Transport and XML decoding are supplied by the browser or the server.
// Only the configured collection and direct descendants are traversed.
export type DavMember = { href: string; directory: boolean; revision: string };
export type DavFile = { url: URL; path: string; revision: string };
export const propfindBody =
  '<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/><d:getetag/><d:getlastmodified/><d:getcontentlength/></d:prop></d:propfind>';

export function collection(address: string) {
  const root = new URL(address);
  if (
    root.protocol !== "https:" &&
    !(
      root.protocol === "http:" &&
      ["localhost", "127.0.0.1", "[::1]"].includes(root.hostname)
    )
  )
    throw Error("Use HTTPS or a loopback WebDAV endpoint");
  if (root.username || root.password || root.search || root.hash)
    throw Error(
      "Use a collection URL without embedded credentials, query or fragment",
    );
  if (!root.pathname.endsWith("/")) root.pathname += "/";
  return root;
}

export async function* walkDav(
  root: URL,
  list: (url: URL) => Promise<DavMember[]>,
) {
  const pending = [{ url: root, prefix: "", depth: 0 }];
  const seen = new Set<string>();
  let count = 0;
  for (let index = 0; index < pending.length; index++) {
    const folder = pending[index];
    if (!folder) break;
    if (folder.depth > 64 || index >= 10000)
      throw Error("Choose a smaller WebDAV collection");
    const members = await list(folder.url);
    for (const member of members) {
      let url: URL;
      let leaf: string;
      try {
        url = new URL(member.href, folder.url);
        if (
          url.origin !== root.origin ||
          url.username ||
          url.password ||
          url.search ||
          url.hash ||
          !url.pathname.startsWith(folder.url.pathname)
        )
          continue;
        leaf = decodeURIComponent(
          url.pathname.slice(folder.url.pathname.length).replace(/\/$/, ""),
        );
      } catch {
        continue;
      }
      if (
        !leaf ||
        leaf.startsWith(".") ||
        /[\\/]/.test(leaf) ||
        [...leaf].some((c) => c.charCodeAt(0) < 32) ||
        /%[a-f\d]{2}/i.test(leaf)
      )
        continue;
      const path = folder.prefix + leaf;
      if (seen.has(path)) continue;
      seen.add(path);
      if (++count > 200000) throw Error("WebDAV entry limit exceeded");
      if (member.directory) {
        if (!url.pathname.endsWith("/")) url.pathname += "/";
        pending.push({ url, prefix: `${path}/`, depth: folder.depth + 1 });
      } else {
        yield { url, path, revision: member.revision };
      }
    }
  }
}

export async function davListing(response: Response) {
  if (response.status !== 207 || !response.body)
    throw Error("WebDAV listing unavailable");
  const reader = response.body.getReader();
  const decode = new TextDecoder();
  let data = "",
    size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 16 * 1024 * 1024) throw Error("WebDAV listing too large");
      data += decode.decode(value, { stream: true });
    }
  } finally {
    await reader.cancel();
  }
  data += decode.decode();
  if (/<!DOCTYPE|<!ENTITY/i.test(data)) throw Error("Unsupported XML");
  return data;
}
