import ImageViewer from "@mason-gallery/core/components/ImageViewer";
import WaterfallGrid from "@mason-gallery/core/components/WaterfallGrid";
import {
  PlatformContext,
  setPlatform,
} from "@mason-gallery/core/context/PlatformContext";
import {
  useGalleryReturn,
  useGallerySequence,
} from "@mason-gallery/core/hooks/useGallerySequence";
import { setI18nLanguage, useI18n } from "@mason-gallery/core/i18n";
import { browserFullscreen } from "@mason-gallery/core/lib/fullscreen";
import {
  type Config,
  channel,
  manifestPage,
  type Picture,
  parseConfig,
  record,
} from "@mason-gallery/core/lib/galleryProtocol";
import { computeBatchFolderCounts } from "@mason-gallery/core/lib/scanActions";
import { createDefaultSettings } from "@mason-gallery/core/persistence/settingsSchema";
import { useAppStore } from "@mason-gallery/core/stores/appStore";
import { useViewerStore } from "@mason-gallery/core/stores/viewerStore";
import type { PlatformService } from "@mason-gallery/core/types/platform";
import { resolveSupportedLanguage } from "@mason-gallery/i18n";
import { FolderTree } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { WebFolderRail } from "../features/gallery/WebFolderRail";

// Each frame owns one read-only adapter and one set of stores. No host
// shortcuts, persistence, folder handles or desktop file operations.
const media = new Map<string, Picture>();
const platform: PlatformService = {
  capabilities: {
    canDeleteFiles: false,
    canRevealFile: false,
    canSelectFolder: false,
    hasCustomTitlebar: false,
    canAutoUpdate: false,
    canDragDropFolders: false,
    canBrowseArchives: false,
    canBatchMoveFiles: false,
    hasSystemIntegration: false,
  },
  fullscreen: browserFullscreen,
  getImageUrl: (id) => media.get(id)?.src ?? "",
  getThumbUrl: (id) => media.get(id)?.thumb ?? "",
  downloadOriginal(image) {
    const a = document.createElement("a");
    a.href = this.getImageUrl(image.source);
    a.download = image.relativePath.split("/").pop() ?? image.source;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.click();
  },
  scanImages: async (_params, _batch, complete) => complete(),
  pickFolders: async () => null,
  onDragDrop: () => () => {},
  loadSettings: async () => createDefaultSettings(),
  saveSettings: async () => {},
  listDirectoryTree: async () => [],
};

function addPage(items: Picture[]) {
  const entries = items.map((item) => {
    if (media.has(item.id)) throw Error("Duplicate id across pages");
    return {
      source: item.id,
      relativePath: item.path,
      width: item.width ?? null,
      height: item.height ?? null,
      thumbnails: item.thumb
        ? [{ source: item.id, width: 640, height: 640 }]
        : undefined,
    };
  });
  for (const item of items) media.set(item.id, item);
  useViewerStore.getState().appendImages(entries);
  useAppStore.getState().updateFolderCounts(computeBatchFolderCounts(entries));
}

export default function Embed() {
  const t = useI18n();
  const [config, setConfig] = useState<Config>();
  const [error, setError] = useState(false);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(false);

  const pane = useRef<HTMLDivElement>(null);
  const jump = useRef<((index: number) => void) | null>(null);
  const sentinel = useRef<HTMLDivElement>(null);
  const advance = useRef<() => void>(() => {});
  const target = useRef<string | null>(null);
  const visible = useGallerySequence();
  const folders = useAppStore((s) => s.directoryTree.length);
  const isOpen = useViewerStore((s) => s.isViewerOpen);
  const current = useViewerStore((s) => s.currentIndex);
  const total = useViewerStore((s) => s.images.length);
  useGalleryReturn(visible, jump);
  const send = useCallback((type: string, id?: string) => {
    if (target.current)
      window.parent.postMessage({ channel, type, id }, target.current);
  }, []);
  useEffect(() => {
    setPlatform(platform);
    const params = new URLSearchParams(location.search);
    const parent = params.get("parent");
    function initialize(value: unknown, base: string) {
      try {
        const next = parseConfig(value, base);
        setI18nLanguage(
          resolveSupportedLanguage(next.language ?? navigator.language),
        );
        document.documentElement.classList.toggle(
          "dark",
          next.theme === "dark" ||
            (next.theme === "system" &&
              matchMedia("(prefers-color-scheme:dark)").matches),
        );
        setConfig(next);
        setError(false);
      } catch {
        setError(true);
        send("error");
      }
    }
    if (!parent) {
      initialize(Object.fromEntries(params), location.href);
      return;
    }
    if (
      window.parent === window ||
      !/^https?:\/\//.test(parent) ||
      URL.parse(parent)?.origin !== parent
    ) {
      setError(true);
      return;
    }
    target.current = parent;
    let initialized = false;
    const listener = (event: MessageEvent) => {
      if (
        event.origin !== parent ||
        event.source !== window.parent ||
        !record(event.data) ||
        event.data.channel !== channel
      )
        return;
      const { type, config, id } = event.data;
      if (type === "init" && !initialized) {
        initialized = true;
        initialize(config, `${parent}/`);
        return;
      }
      if (!initialized) return;
      const view = useViewerStore.getState();
      if (type === "close") view.closeViewer();
      if (type === "open" && typeof id === "string") {
        const index = view.images.findIndex((i) => i.source === id);
        if (index >= 0) {
          useAppStore.getState().setSelectedFolder(null);
          view.openViewer(index);
        } else send("error");
      }
    };
    window.addEventListener("message", listener);
    send("ready");
    return () => window.removeEventListener("message", listener);
  }, [send]);
  useEffect(() => {
    if (!config) return;
    media.clear();
    useViewerStore.getState().reset();
    useAppStore.getState().resetDirectoryState();
    const controller = new AbortController();
    let href = config.manifest;
    let first = true;
    let busy = false;
    let start = config.start;
    const visited = new Set<string>();
    const load = async () => {
      if (busy || (!first && !href)) return;
      busy = true;
      setLoading(true);
      try {
        if (href && (visited.has(href) || visited.size >= 10000))
          throw Error("Pagination loop");
        const page = href
          ? await manifestPage(href, controller.signal)
          : { items: config.items ?? [], next: undefined };
        if (controller.signal.aborted) return;
        if (href) visited.add(href);
        addPage(page.items);
        href = page.next;
        setMore(!!href);
        const state = useViewerStore.getState();
        if (first) send("loaded");
        if ((first && config.mode === "viewer") || start) {
          const index = start
            ? state.images.findIndex((i) => i.source === start)
            : 0;
          if (index >= 0 && state.images[index]) {
            if (config.mode === "viewer") state.openViewer(index);
            else requestAnimationFrame(() => jump.current?.(index));
            start = undefined;
          } else if (!href && start) throw Error("Missing start image");
        }
        first = false;
        if (start && href) queueMicrotask(() => void load());
      } catch {
        if (!controller.signal.aborted) {
          setError(true);
          send("error");
        }
      } finally {
        busy = false;
        if (!controller.signal.aborted) setLoading(false);
      }
    };
    advance.current = () => void load();
    void load();
    return () => controller.abort();
  }, [config, send]);
  useEffect(() => {
    if (!more || error || loading) return;
    if (isOpen && current >= total - 3) {
      advance.current();
      return;
    }
    if (!sentinel.current) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) advance.current();
      },
      { root: pane.current, rootMargin: "600px" },
    );
    observer.observe(sentinel.current);
    return () => observer.disconnect();
  }, [more, error, loading, isOpen, current, total]);
  useEffect(() => {
    if (!target.current || isOpen) return;
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") send("close", "");
    };
    window.addEventListener("keydown", onEscape);
    return () => window.removeEventListener("keydown", onEscape);
  }, [send, isOpen]);
  const last = useRef<string | undefined>(undefined);
  useEffect(() => {
    const id = useViewerStore.getState().images[current]?.source;
    if (isOpen && id) {
      send("change", id);
      last.current = id;
    } else if (last.current) {
      send("close", last.current);
      last.current = undefined;
    }
  }, [isOpen, current, send]);
  const pick =
    config?.mode === "picker" ? (id: string) => send("pick", id) : undefined;
  return (
    <PlatformContext.Provider value={platform}>
      <main className="relative flex h-dvh min-w-0 overflow-hidden">
        {config?.mode === "picker" && target.current && (
          <button
            type="button"
            className="absolute left-4 top-3 z-30 rounded-lg border bg-background/90 px-3 py-2 text-sm shadow-sm"
            onClick={() => send("close", "")}
          >
            {t("actions:close")}
          </button>
        )}
        {folders > 0 && (
          <>
            <WebFolderRail />
            <button
              type="button"
              aria-label={t("sidebar:folders")}
              onClick={() => useAppStore.getState().toggleSidebar()}
              className="absolute right-4 top-3 z-30 rounded-lg border bg-background/90 p-2 shadow-sm"
            >
              <FolderTree size={18} />
            </button>
          </>
        )}
        <div ref={pane} className="min-w-0 flex-1 overflow-auto p-2">
          <WaterfallGrid
            images={visible}
            scrollContainerRef={pane}
            jumpRef={jump}
            pick={pick}
          />
          {more && <div ref={sentinel} className="h-px" />}
          {loading && (
            <p role="status" className="p-4 text-sm text-muted-foreground">
              {t("home:scanning")}
            </p>
          )}
          {!error && config && !total && !loading && (
            <p className="p-4 text-sm">{t("home:imageCount", { count: 0 })}</p>
          )}
          {error && (
            <div role="alert" className="p-4 text-sm">
              {t("home:sourceUnavailable")}{" "}
              {config && (
                <button
                  type="button"
                  className="underline"
                  onClick={() => {
                    setError(false);
                    setConfig({ ...config });
                  }}
                >
                  {t("home:retrySource")}
                </button>
              )}
            </div>
          )}
        </div>
        <ImageViewer />
      </main>
    </PlatformContext.Provider>
  );
}
