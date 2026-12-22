import { type RefObject, useEffect, useMemo, useRef } from "react";
import { gallerySequence } from "@/lib/gallerySequence";
import { useAppStore } from "@/stores/appStore";
import { useSettingsStore } from "@/stores/settingsStore";
import { useViewerStore } from "@/stores/viewerStore";

export function useGallerySequence() {
  const images = useViewerStore((s) => s.images);
  const folder = useAppStore((s) => s.selectedFolder);
  const recursive = useSettingsStore((s) => s.gallery.recursive);
  return useMemo(
    () => gallerySequence(images, folder, recursive),
    [images, folder, recursive],
  );
}

// Keep the grid still on a quick peek. On navigation follow the last original,
// even when a locked placeholder or a different directory precedes it.
export function useGalleryReturn(
  images: ReturnType<typeof useGallerySequence>,
  jumpRef: RefObject<((index: number) => void) | null>,
) {
  const open = useViewerStore((s) => s.isViewerOpen);
  const current = useViewerStore((s) => s.images[s.currentIndex]?.source);
  const opening = useRef<string | undefined>(undefined);
  const roots = useAppStore((s) => s.folders);
  const folder = useAppStore((s) => s.selectedFolder);
  const scanning = useViewerStore((s) => s.isScanning);
  const restore = useRef<string[] | null>(null);
  useEffect(() => {
    if (open) {
      opening.current ??= current;
      return;
    }
    const first = opening.current;
    opening.current = undefined;
    if (!first || !current) return;
    const index = images.findIndex((img) => img.source === current);
    if (index < 0) return;
    if (first !== current) jumpRef.current?.(index);
    const root = roots[0];
    if (roots.length === 1 && root)
      useSettingsStore
        .getState()
        .rememberImage({ root, source: current, folder });
  }, [open, current, images, roots, folder, jumpRef]);
  useEffect(() => {
    if (
      scanning ||
      !images.length ||
      roots === restore.current ||
      roots.length !== 1
    )
      return;
    restore.current = roots;
    const settings = useSettingsStore.getState();
    const saved = settings.positions.find((p) => p.root === roots[0]);
    if (
      open ||
      !settings.gallery.rememberPosition ||
      !saved ||
      saved.folder !== folder
    )
      return;
    const index = images.findIndex((img) => img.source === saved.source);
    if (index < 0) return;
    const frame = requestAnimationFrame(() => jumpRef.current?.(index));
    return () => cancelAnimationFrame(frame);
  }, [images, open, roots, folder, scanning, jumpRef]);
}
