import { createPositioner, type Positioner } from "masonic";
import type { WImage } from "@/types";

export const GAP = 8;

export function galleryLayout(width: number, columns: number) {
  return createPositioner(
    columns,
    Math.max(1, Math.floor((width - GAP * (columns - 1)) / columns)),
    GAP,
  );
}

export function appendLayout(layout: Positioner, images: readonly WImage[]) {
  for (let i = layout.size(); i < images.length; i++) {
    const img = images[i];
    const ratio = img?.width && img.height ? img.height / img.width : 1;
    layout.set(i, Math.max(1, Math.round(layout.columnWidth * ratio)));
  }
}

export interface GalleryAnchor {
  index: number;
  source: string;
  ratio: number;
  edge?: "start" | "end";
}

// Use the actual tiles intersecting the viewport. A tall image can cover its
// centre even if its top lies many screens above the first visible row.
export function anchorAt(
  layout: Positioner,
  images: readonly WImage[],
  top: number,
  height: number,
  maxTop: number,
  target?: number,
): GalleryAnchor | null {
  if (!images.length || !height) return null;
  const y = top + height / 2;
  const x = (layout.columnCount * (layout.columnWidth + GAP) - GAP) / 2;
  const edge = top <= 1 ? "start" : top >= maxTop - 1 ? "end" : undefined;
  let index =
    target ?? (edge === "start" ? 0 : edge === "end" ? images.length - 1 : -1);
  if (index < 0) {
    let best = Infinity;
    layout.range(top, top + height, (i, left, t) => {
      const tile = layout.get(i);
      if (!tile) return;
      const dx = Math.max(0, left - x, x - left - layout.columnWidth);
      const dy = Math.max(0, t - y, y - t - tile.height);
      const distance = dx * dx + dy * dy;
      if (distance < best || (distance === best && i < index)) {
        index = i;
        best = distance;
      }
    });
  }
  const tile = layout.get(index),
    image = images[index];
  if (!tile || !image) return null;
  return {
    source: image.source,
    index,
    ratio: (y - tile.top) / tile.height,
    edge: target === undefined ? edge : undefined,
  };
}

export function resolveAnchor(
  anchor: GalleryAnchor,
  images: readonly WImage[],
) {
  if (images[anchor.index]?.source === anchor.source) return anchor.index;
  const index = images.findIndex((img) => img.source === anchor.source);
  return index >= 0 ? index : Math.min(anchor.index, images.length - 1);
}

export function anchorTop(
  layout: Positioner,
  anchor: GalleryAnchor,
  index: number,
  height: number,
  maxTop: number,
) {
  if (anchor.edge === "start") return 0;
  if (anchor.edge === "end") return maxTop;
  const tile = layout.get(index);
  if (!tile) return 0;
  return Math.max(
    0,
    Math.min(maxTop, tile.top + tile.height * anchor.ratio - height / 2),
  );
}
