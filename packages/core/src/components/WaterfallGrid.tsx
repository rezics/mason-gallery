import { Check, Lock } from "lucide-react";
import {
  type Positioner,
  type RenderComponentProps,
  useMasonry,
  useResizeObserver,
} from "masonic";
import type { RefCallback, RefObject } from "react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { toast } from "@/components/ui/toast";
import { useGalleryPlatform } from "@/hooks/useGalleryPlatform";
import { useThumbnailRequest } from "@/hooks/useThumbnailRequest";
import { useI18n } from "@/i18n";
import { getColumnCount } from "@/lib/columnBreakpoints";
import { enterViewerFullscreen } from "@/lib/fullscreen";
import {
  anchorAt,
  anchorTop,
  appendLayout,
  type GalleryAnchor,
  galleryLayout,
  resolveAnchor,
} from "@/lib/galleryPosition";
import { requestArchiveUnlock } from "@/lib/scanActions";
import { selectableIdentitiesInRange } from "@/lib/selectionIdentity";
import { useEntryThumbnails } from "@/lib/thumbnailCache";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/stores/appStore";
import { useSelectionStore } from "@/stores/selectionStore";
import { useSettingsStore } from "@/stores/settingsStore";
import { useViewerStore } from "@/stores/viewerStore";
import type { WImage } from "@/types";

const GridSelectionContext = createContext<{
  pick?: (source: string) => void;
  onActivate: (index: number, shiftKey: boolean) => void;
} | null>(null);

function archivePathFromSource(source: string): string | null {
  if (!source.startsWith("archive:///")) return null;
  const withoutScheme = source.slice("archive:///".length);
  const hashIdx = withoutScheme.indexOf("#");
  return hashIdx === -1 ? withoutScheme : withoutScheme.slice(0, hashIdx);
}

function useContainerScroll(ref: RefObject<HTMLElement | null>) {
  const [scrollTop, setScrollTop] = useState(0);
  const [isScrolling, setIsScrolling] = useState(false);
  const rafRef = useRef(0);
  const timeoutRef = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const onScroll = () => {
      if (rafRef.current) return;
      rafRef.current = requestAnimationFrame(() => {
        setScrollTop(el.scrollTop);
        setIsScrolling(true);
        clearTimeout(timeoutRef.current);
        timeoutRef.current = setTimeout(() => setIsScrolling(false), 150);
        rafRef.current = 0;
      });
    };

    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      el.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(rafRef.current);
      clearTimeout(timeoutRef.current);
    };
  }, [ref]);

  return { scrollTop, setScrollTop, isScrolling };
}

function useContainerSize(ref: RefObject<HTMLElement | null>) {
  const [size, setSize] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      setSize({
        width: entry.contentRect.width,
        height: entry.contentRect.height,
      });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);

  return size;
}

interface ImageCellData extends WImage {
  globalIndex: number;
}

function ImageCell({
  data,
  index,
  width: cellWidth,
}: RenderComponentProps<ImageCellData>) {
  const t = useI18n();
  const openViewer = useViewerStore((s) => s.openViewer);
  const platform = useGalleryPlatform();
  const folderThumbnails = useSettingsStore((s) => s.folderThumbnails);
  const gallery = useSettingsStore((s) => s.gallery);
  const modeEnabled = useSelectionStore((s) => s.modeEnabled);
  const selected = useSelectionStore((s) =>
    data.selectableFile ? s.entries.has(data.selectableFile.entryKey) : false,
  );
  const selection = useContext(GridSelectionContext);
  const liveThumbnails = useEntryThumbnails(data);
  const entry =
    liveThumbnails === data.thumbnails
      ? data
      : { ...data, thumbnails: liveThumbnails };
  const selectable = data.selectableFile != null;
  const selectMode = modeEnabled && selectable;
  const organize = gallery.mode === "organize";
  const showSelected = (selectMode || organize) && selected;

  const hookEnabled =
    folderThumbnails === "lazy" &&
    !entry.locked &&
    entry.sourceId !== undefined &&
    !(entry.thumbnails && entry.thumbnails.length > 0);

  const tileRef = useThumbnailRequest(entry, hookEnabled);

  if (entry.locked) {
    const archivePath = archivePathFromSource(entry.source);
    const archiveName = archivePath
      ? archivePath.split(/[\\/]/).pop() || archivePath
      : entry.relativePath;
    return (
      <button
        ref={tileRef as RefCallback<HTMLButtonElement>}
        type="button"
        className="flex aspect-square w-full cursor-pointer flex-col items-center justify-center gap-2 overflow-hidden rounded-md border border-border bg-muted p-3 transition-shadow hover:shadow-lg"
        onClick={() => {
          if (archivePath) {
            void requestArchiveUnlock(archivePath);
          }
        }}
      >
        <Lock className="size-8" />
        <span className="line-clamp-2 break-all text-center text-xs">
          {archiveName}
        </span>
      </button>
    );
  }

  const thumbs = entry.thumbnails ?? [];
  const srcSet =
    thumbs.length > 0
      ? thumbs
          .map((t) => {
            const url = platform.getThumbUrl(t.source);
            return url ? `${url} ${t.width}w` : "";
          })
          .filter(Boolean)
          .join(", ")
      : undefined;
  const sizes = cellWidth > 0 ? `${Math.round(cellWidth)}px` : undefined;
  const firstThumb = thumbs[0];
  const fallback = firstThumb
    ? platform.getThumbUrl(firstThumb.source)
    : platform.getImageUrl(entry.source);

  return (
    <div className="relative">
      <button
        ref={tileRef as RefCallback<HTMLButtonElement>}
        type="button"
        className={cn(
          "relative block w-full cursor-pointer overflow-hidden rounded-md bg-muted p-0 transition-shadow hover:shadow-lg",
          showSelected
            ? "ring-2 ring-brand ring-offset-1 ring-offset-background"
            : "border-0",
        )}
        onClick={(event) => {
          if (selection?.pick) {
            selection.pick(entry.source);
            return;
          }
          if (selectMode) {
            selection?.onActivate(index, event.shiftKey);
            return;
          }
          if (gallery.fullscreenOnOpen)
            enterViewerFullscreen(platform.fullscreen);
          openViewer(data.globalIndex);
        }}
        draggable={!!platform.dragOriginals || !!platform.prepareImageDrag}
        onDragStart={(event) => {
          if (platform.dragOriginals) {
            event.preventDefault();
            const entries = useSelectionStore.getState().entries;
            const sources = showSelected
              ? Array.from(entries.values(), (entry) => entry.locator)
              : [data.source];
            void platform
              .dragOriginals(sources)
              .catch(() =>
                toast.add({ title: t("viewer:dragFailed"), type: "error" }),
              );
          } else {
            platform.prepareImageDrag?.(data, event.dataTransfer);
          }
        }}
        aria-pressed={selectMode ? selected : undefined}
        aria-label={
          selectMode
            ? selected
              ? t("selection:selectedPressed")
              : t("selection:notSelectedPressed")
            : undefined
        }
      >
        <img
          src={fallback || platform.getImageUrl(entry.source)}
          draggable={
            platform.dragOriginals || platform.prepareImageDrag
              ? false
              : undefined
          }
          srcSet={srcSet}
          onError={(event) => {
            const img = event.currentTarget;
            if (!firstThumb || img.dataset.failed === firstThumb.source) return;
            img.dataset.failed = firstThumb.source;
            img.removeAttribute("srcset");
            img.src = platform.getImageUrl(entry.source);
          }}
          sizes={sizes}
          alt={entry.relativePath.split("/").pop() ?? entry.relativePath}
          loading="lazy"
          width={entry.width ?? undefined}
          height={entry.height ?? undefined}
          className="block w-full"
          style={{
            aspectRatio:
              entry.width && entry.height
                ? `${entry.width} / ${entry.height}`
                : undefined,
          }}
        />
        {organize && !selectMode && (
          <span
            className="absolute inset-x-0 bottom-0 truncate bg-black/60 px-2 py-1 text-left text-xs text-white"
            title={data.galleryPath ?? data.relativePath}
          >
            {data.relativePath.split("/").pop()}
          </span>
        )}
        {showSelected && (
          <>
            <span className="pointer-events-none absolute inset-0 bg-brand/20" />
            <span className="absolute top-1.5 right-1.5 flex size-6 items-center justify-center rounded-full bg-brand text-brand-foreground shadow">
              <Check className="size-3.5" />
            </span>
          </>
        )}
      </button>
      {organize && selectable && !selectMode && (
        <button
          type="button"
          aria-pressed={selected}
          aria-label={t(
            selected
              ? "selection:selectedPressed"
              : "selection:notSelectedPressed",
          )}
          className="absolute top-1.5 right-1.5 size-6 rounded-full border-2 border-white bg-black/20 shadow"
          onClick={(e) => {
            useSelectionStore.getState().setModeEnabled(true);
            selection?.onActivate(index, e.shiftKey);
          }}
        />
      )}
    </div>
  );
}

interface WaterfallGridProps {
  pick?: (source: string) => void;
  scrollContainerRef: RefObject<HTMLElement | null>;
  images: ImageCellData[];
  onPositionChange?: (index: number) => void;
  jumpRef?: RefObject<((index: number) => void) | null>;
}

export default function WaterfallGrid({
  pick,
  scrollContainerRef,
  images,
  onPositionChange,
  jumpRef,
}: WaterfallGridProps) {
  const scanId = useViewerStore((s) => s.scanId);
  const isRelayout = useViewerStore((s) => s.isRelayout);
  const breakpoints = useSettingsStore((s) => s.breakpoints);
  const selectedFolder = useAppStore((s) => s.selectedFolder);
  const lastClickedIndexRef = useRef<number | null>(null);

  const onActivate = useCallback(
    (index: number, shiftKey: boolean) => {
      const image = images[index];
      if (!image?.selectableFile) return;
      const { toggle, selectMany } = useSelectionStore.getState();
      if (shiftKey && lastClickedIndexRef.current != null) {
        selectMany(
          selectableIdentitiesInRange(
            images,
            lastClickedIndexRef.current,
            index,
          ),
        );
      } else {
        toggle(image.selectableFile);
      }
      lastClickedIndexRef.current = index;
    },
    [images],
  );

  const { scrollTop, setScrollTop, isScrolling } =
    useContainerScroll(scrollContainerRef);
  const { width, height } = useContainerSize(scrollContainerRef);

  useEffect(() => {
    useAppStore.getState().setGalleryLayoutWidth(width > 0 ? width : null);
  }, [width]);

  useEffect(() => {
    return () => {
      useAppStore.getState().setGalleryLayoutWidth(null);
    };
  }, []);

  const containerRef = useRef<HTMLElement>(null);
  const columns = getColumnCount(width, breakpoints);
  const previous = useRef<{
    layout: Positioner;
    folder: string | null;
    scan: number;
    height: number;
    anchor: GalleryAnchor | null;
    top: number;
    maxTop: number;
    images: ImageCellData[];
  } | null>(null);
  // Masonic's usePositioner copies old pixel heights when width changes.
  // Recompute from aspect ratios, including off-screen tiles. Append-only
  // batches are filled in the layout effect without rebuilding the index.
  const positioner = useMemo(() => {
    const old = previous.current;
    if (
      old &&
      old.scan === scanId &&
      old.folder === selectedFolder &&
      old.layout.columnWidth ===
        Math.max(1, Math.floor((width - 8 * (columns - 1)) / columns)) &&
      old.layout.columnCount === columns &&
      images.length >= old.images.length &&
      (images === old.images ||
        old.images.every((img, i) => img.source === images[i]?.source))
    ) {
      return old.layout;
    }
    const layout = galleryLayout(width, columns);
    if (width > 0) appendLayout(layout, images);
    return layout;
  }, [width, columns, images, scanId, selectedFolder]);
  const [, redraw] = useState(0);

  useLayoutEffect(() => {
    const pane = scrollContainerRef.current;
    if (!pane || !width || !height) return;
    if (positioner.size() < images.length) {
      appendLayout(positioner, images);
      redraw((n) => n + 1);
      return;
    }
    const old = previous.current;
    const maxTop = Math.max(0, pane.scrollHeight - pane.clientHeight);
    const moved = old && (old.layout !== positioner || old.height !== height);
    const reset =
      old &&
      (old.folder !== selectedFolder || (old.scan !== scanId && !isRelayout));
    let anchor = old?.anchor ?? null;
    let top = pane.scrollTop;
    if (reset) {
      top = 0;
      anchor = null;
    } else if (moved && anchor) {
      const index = resolveAnchor(anchor, images);
      top = anchorTop(positioner, anchor, index, height, maxTop);
      const source = images[index]?.source;
      anchor = source === anchor.source ? { ...anchor, index } : null;
    } else if (!old || Math.abs(top - old.top) > 1 || images !== old.images) {
      anchor = null;
    }
    if (top !== pane.scrollTop) pane.scrollTop = top;
    top = pane.scrollTop;
    if (scrollTop !== top) setScrollTop(top);
    anchor ??= anchorAt(positioner, images, top, height, maxTop);
    const current = {
      layout: positioner,
      scan: scanId,
      folder: selectedFolder,
      height,
      anchor,
      top,
      maxTop,
      images,
    };
    previous.current = current;
    onPositionChange?.((anchor?.index ?? 0) + 1);
    if (!jumpRef) return;
    jumpRef.current = (index) => {
      const image = images[index];
      if (!image) return;
      const target = { index, source: image.source, ratio: 0.5 };
      pane.scrollTop = anchorTop(positioner, target, index, height, maxTop);
      current.top = pane.scrollTop;
      current.anchor = target;
      setScrollTop(current.top);
      onPositionChange?.(index + 1);
    };
    return () => {
      jumpRef.current = null;
    };
  });
  const resizeObserver = useResizeObserver(positioner);

  const grid = useMasonry({
    positioner,
    resizeObserver,
    items: images,
    scrollTop,
    isScrolling,
    height,
    overscanBy: 5,
    style: { overflowAnchor: "none" },
    render: ImageCell,
    containerRef,
  });

  if (images.length === 0 || width === 0) return null;

  return (
    <GridSelectionContext.Provider value={{ onActivate, pick }}>
      {grid}
    </GridSelectionContext.Provider>
  );
}
