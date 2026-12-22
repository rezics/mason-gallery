export const channel = "mason-gallery/v1";
export type Mode = "gallery" | "viewer" | "picker";
export type Picture = {
  id: string;
  src: string;
  thumb?: string;
  path: string;
  width?: number;
  height?: number;
};
export interface Config {
  mode: Mode;
  items?: Picture[];
  manifest?: string;
  start?: string;
  theme: "light" | "dark" | "system";
  language?: string;
}
export function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function url(value: unknown, base: string) {
  if (typeof value !== "string" || !value || value.length > 8192)
    throw Error("Invalid URL");
  const parsed = new URL(value, base);
  if (
    !["http:", "https:"].includes(parsed.protocol) ||
    parsed.username ||
    parsed.password
  )
    throw Error("Expected HTTP(S) URL without credentials");
  return parsed.href;
}
function dimension(value: unknown) {
  if (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value > 0 &&
    value <= 100000
  )
    return value;
  return undefined;
}
export function pictures(value: unknown, base: string): Picture[] {
  if (!Array.isArray(value) || value.length > 20000)
    throw Error("Invalid gallery items");
  const ids = new Set<string>();
  return value.map((item) => {
    if (
      !record(item) ||
      typeof item.id !== "string" ||
      !item.id ||
      item.id.length > 1024 ||
      ids.has(item.id)
    )
      throw Error("Expected unique image ids");
    ids.add(item.id);
    const src = url(item.src, base);
    const path =
      typeof item.path === "string" && item.path ? item.path : item.id;
    if (path.length > 4096 || path.split("/").length > 128)
      throw Error("Invalid gallery path");
    return {
      id: item.id,
      path,
      src,
      thumb: item.thumb === undefined ? undefined : url(item.thumb, base),
      width: dimension(item.width),
      height: dimension(item.height),
    };
  });
}
export function parseConfig(input: unknown, base: string): Config {
  if (!record(input)) throw Error("Missing config");
  const { mode = "gallery", theme = "system", start, language } = input;
  if (mode !== "gallery" && mode !== "viewer" && mode !== "picker")
    throw Error("Invalid mode");
  if (theme !== "light" && theme !== "dark" && theme !== "system")
    throw Error("Invalid theme");
  if ((input.manifest != null) === (input.items != null))
    throw Error("Supply one gallery source");
  return {
    mode,
    theme,
    start: typeof start === "string" ? start : undefined,
    language: typeof language === "string" ? language : undefined,
    ...(input.manifest != null
      ? { manifest: url(input.manifest, base) }
      : { items: pictures(input.items, base) }),
  };
}

export async function manifestPage(href: string, signal: AbortSignal) {
  const response = await fetch(href, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]),
    credentials: "same-origin",
    redirect: "error",
    referrerPolicy: "no-referrer",
  });
  if (!response.ok) throw Error("Gallery unavailable");
  const body: unknown = await response.json();
  if (!record(body) || body.version !== 1) throw Error("Unsupported gallery");
  const items = pictures(body.items, href);
  const next = body.next == null ? undefined : url(body.next, href);
  if (next && (!items.length || new URL(next).origin !== new URL(href).origin))
    throw Error("Invalid next page");
  return { items, next };
}
