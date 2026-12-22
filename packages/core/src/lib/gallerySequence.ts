import type { WImage } from "@/types";
import { sourceLabelFromLocator } from "./sourceLabel";

const normalize = (path: string) =>
  path.replaceAll("\\", "/").replace(/\/+$/, "");

// UI namespaces are independent of the source-relative keys used by the
// thumbnail cache and selection. Match nested input roots most-specific first.
export function galleryPaths(paths: string[]) {
  const used = new Set<string>();
  const roots = paths
    .map((path) => {
      const base = sourceLabelFromLocator(path).replace(/[\\/]/g, "_") || "/";
      let name = base;
      for (let n = 2; used.has(name); n++) name = `${base} (${n})`;
      used.add(name);
      return {
        path: normalize(path),
        prefix: paths.length > 1 ? `${name}/` : "",
      };
    })
    .sort((a, b) => b.path.length - a.path.length);
  return (image: WImage): WImage => {
    const archive = image.source.startsWith("archive:///");
    const path = normalize(
      archive
        ? (image.source.slice("archive:///".length).split("#")[0] ?? "")
        : (image.rootPath ?? image.source),
    );
    const root = roots.find(
      (r) => path === r.path || path.startsWith(`${r.path}/`),
    );
    let prefix = root?.prefix ?? "";
    if (archive && root && path !== root.path) {
      const child = path.slice(root.path.length + 1);
      if (image.locked) return { ...image, galleryPath: prefix + child };
      prefix += `${child}/`;
    }
    return prefix
      ? { ...image, galleryPath: prefix + image.relativePath }
      : image;
  };
}

export function gallerySequence(
  images: WImage[],
  folder: string | null,
  recursive = true,
) {
  const prefix = folder ? `${folder}/` : "";
  return images.flatMap((img, globalIndex) => {
    const path = img.galleryPath ?? img.relativePath;
    if (
      !path.startsWith(prefix) ||
      (!recursive && folder && path.includes("/", prefix.length))
    )
      return [];
    return [{ ...img, globalIndex }];
  });
}
