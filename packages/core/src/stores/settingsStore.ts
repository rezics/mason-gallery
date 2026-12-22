import { resolveSupportedLanguage } from "@mason-gallery/i18n";
import { create } from "zustand";
import { getPlatform } from "@/context/PlatformContext";
import {
  type ActionId,
  type InputBinding,
  type InputSettings,
  inputSettingsSchema,
} from "@/input/bindings";
import {
  createDefaultSettings,
  settingsSchema,
  slideshowIntervalSecondsSchema,
} from "@/persistence/settingsSchema";
import type { ColumnBreakpoints, Locale, SortMethod } from "@/types";
import type {
  CacheCleanupStrategy,
  CachePolicy,
  ExternalDropBehavior,
  FolderThumbnailsMode,
  GallerySourceShortcut,
  PasswordStorageMode,
  Settings,
  ThemePreference,
} from "@/types/platform";

interface SettingsState extends Settings {
  /** UI convenience derived from the authoritative cachePolicy field. */
  thumbnailSizes: number[];
  _hydrated: boolean;

  setGallery: (preferences: Partial<Settings["gallery"]>) => void;
  rememberImage: (item: Settings["positions"][number]) => void;
  setFormats: (formats: string[]) => void;
  setSortMethod: (method: SortMethod) => void;
  setPageSize: (size: number) => void;
  setSlideshowIntervalSeconds: (seconds: number) => void;
  setLanguage: (lang: Locale) => void;
  setTheme: (theme: ThemePreference) => void;
  setBreakpoints: (bp: ColumnBreakpoints) => void;
  setShowGridPosition: (show: boolean) => void;
  setOpenGallerySidebarByDefault: (open: boolean) => void;
  setConfirmDelete: (value: boolean) => void;
  setShowDeleteToast: (value: boolean) => void;
  setCacheCleanupStrategy: (strategy: CacheCleanupStrategy) => void;
  setPasswordStorageMode: (mode: PasswordStorageMode) => void;
  setCachePolicy: (policy: CachePolicy) => void;
  setThumbnailSizes: (sizes: number[]) => void;
  setFolderThumbnails: (mode: FolderThumbnailsMode) => void;
  addRecentSource: (source: GallerySourceShortcut) => void;
  toggleFavoriteSource: (source: GallerySourceShortcut) => void;
  setAutoCheckUpdates: (value: boolean) => void;
  setExternalDropBehavior: (value: ExternalDropBehavior) => void;
  hydrate: () => Promise<void>;
  setInputBindings: (settings: InputSettings) => void;
  setActionBindings: (
    id: ActionId,
    bindings: InputBinding[] | undefined,
  ) => void;
}

const DEFAULT_SETTINGS = createDefaultSettings();
const DEFAULTS = {
  ...DEFAULT_SETTINGS,
  thumbnailSizes: DEFAULT_SETTINGS.cachePolicy.thumbnailSizes,
};

const MAX_RECENT_SOURCES = 8;
const MAX_FAVORITE_SOURCES = 24;

let persistenceQueue = Promise.resolve();
let hydrationPromise: Promise<void> | null = null;

function sameGallerySource(
  a: GallerySourceShortcut,
  b: GallerySourceShortcut,
): boolean {
  return a.kind === b.kind && a.path === b.path;
}

function toPersistedSettings(state: SettingsState): Settings {
  return settingsSchema.parse({
    gallery: state.gallery,
    positions: state.positions,
    formats: state.formats,
    sortMethod: state.sortMethod,
    pageSize: state.pageSize,
    slideshowIntervalSeconds: state.slideshowIntervalSeconds,
    language: state.language,
    theme: state.theme,
    breakpoints: state.breakpoints,
    showGridPosition: state.showGridPosition,
    openGallerySidebarByDefault: state.openGallerySidebarByDefault,
    confirmDelete: state.confirmDelete,
    showDeleteToast: state.showDeleteToast,
    cacheCleanupStrategy: state.cacheCleanupStrategy,
    passwordStorageMode: state.passwordStorageMode,
    cachePolicy: state.cachePolicy,
    folderThumbnails: state.folderThumbnails,
    recentSources: state.recentSources,
    favoriteSources: state.favoriteSources,
    autoCheckUpdates: state.autoCheckUpdates,
    externalDropBehavior: state.externalDropBehavior,
    inputBindings: state.inputBindings,
  });
}

function persist(state: SettingsState): void {
  let settings: Settings;
  try {
    settings = toPersistedSettings(state);
  } catch (error) {
    console.error("Refusing to persist invalid settings:", error);
    return;
  }
  persistenceQueue = persistenceQueue
    .catch(() => undefined)
    .then(() => getPlatform().saveSettings(settings))
    .catch((error) => {
      console.error("Failed to persist settings document:", error);
    });
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error("Settings hydration timed out")),
      timeoutMs,
    );
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

export const useSettingsStore = create<SettingsState>((set, get) => ({
  ...DEFAULTS,
  _hydrated: false,

  setFormats: (formats) => {
    set({ formats });
    persist(get());
  },
  setSortMethod: (sortMethod) => {
    set({ sortMethod });
    persist(get());
  },
  setPageSize: (pageSize) => {
    set({ pageSize });
    persist(get());
  },
  setSlideshowIntervalSeconds: (seconds) => {
    const interval = slideshowIntervalSecondsSchema.safeParse(seconds);
    if (!interval.success || interval.data === get().slideshowIntervalSeconds) {
      return;
    }
    set({ slideshowIntervalSeconds: interval.data });
    persist(get());
  },
  setLanguage: (language) => {
    const resolvedLanguage = resolveSupportedLanguage(
      language,
      DEFAULTS.language,
    );
    set({ language: resolvedLanguage });
    persist(get());
  },
  setTheme: (theme) => {
    set({ theme });
    persist(get());
  },
  setBreakpoints: (breakpoints) => {
    set({ breakpoints });
    persist(get());
  },
  setGallery: (preferences) => {
    const gallery = { ...get().gallery, ...preferences };
    set({ gallery, ...(!gallery.rememberPosition ? { positions: [] } : {}) });
    persist(get());
  },
  rememberImage: (item) => {
    if (!get().gallery.rememberPosition) return;
    const positions = [
      item,
      ...get().positions.filter((p) => p.root !== item.root),
    ].slice(0, 32);
    set({ positions });
    persist(get());
  },
  setShowGridPosition: (showGridPosition) => {
    set({ showGridPosition });
    persist(get());
  },
  setOpenGallerySidebarByDefault: (openGallerySidebarByDefault) => {
    set({ openGallerySidebarByDefault });
    persist(get());
  },
  setConfirmDelete: (confirmDelete) => {
    set({ confirmDelete });
    persist(get());
  },
  setShowDeleteToast: (showDeleteToast) => {
    set({ showDeleteToast });
    persist(get());
  },
  setCacheCleanupStrategy: (cacheCleanupStrategy) => {
    set({ cacheCleanupStrategy });
    persist(get());
  },
  setPasswordStorageMode: (passwordStorageMode) => {
    set({ passwordStorageMode });
    persist(get());
  },
  setCachePolicy: (cachePolicy) => {
    set({
      cachePolicy,
      thumbnailSizes: cachePolicy.thumbnailSizes,
    });
    persist(get());
    getPlatform()
      .setCachePolicy?.(cachePolicy)
      .catch((error) =>
        console.error("Failed to sync cachePolicy to backend:", error),
      );
  },
  setThumbnailSizes: (thumbnailSizes) => {
    const cachePolicy = {
      ...get().cachePolicy,
      thumbnailSizes,
    };
    set({ thumbnailSizes, cachePolicy });
    persist(get());
    getPlatform()
      .setCachePolicy?.(cachePolicy)
      .catch((error) =>
        console.error("Failed to sync cachePolicy to backend:", error),
      );
  },
  setFolderThumbnails: (folderThumbnails) => {
    set({ folderThumbnails });
    persist(get());
  },
  addRecentSource: (source) => {
    const nextSource = {
      ...source,
      lastOpenedAt: source.lastOpenedAt || new Date().toISOString(),
    };
    const recentSources = [
      nextSource,
      ...get().recentSources.filter((item) => !sameGallerySource(item, source)),
    ].slice(0, MAX_RECENT_SOURCES);
    set({ recentSources });
    persist(get());
  },
  setAutoCheckUpdates: (autoCheckUpdates) => {
    set({ autoCheckUpdates });
    persist(get());
  },
  setExternalDropBehavior: (externalDropBehavior) => {
    set({ externalDropBehavior });
    persist(get());
  },
  setInputBindings: (value) => {
    const inputBindings = inputSettingsSchema.parse(value);
    set({ inputBindings });
    persist(get());
  },
  setActionBindings: (id, bindings) => {
    const inputBindings = get().inputBindings;
    const overrides = { ...inputBindings.overrides };
    if (bindings === undefined) delete overrides[id];
    else overrides[id] = bindings;
    get().setInputBindings({ ...inputBindings, overrides });
  },
  toggleFavoriteSource: (source) => {
    const favoriteSources = get().favoriteSources.some((item) =>
      sameGallerySource(item, source),
    )
      ? get().favoriteSources.filter((item) => !sameGallerySource(item, source))
      : [
          {
            ...source,
            lastOpenedAt: source.lastOpenedAt || new Date().toISOString(),
          },
          ...get().favoriteSources,
        ].slice(0, MAX_FAVORITE_SOURCES);
    set({ favoriteSources });
    persist(get());
  },

  hydrate: async () => {
    if (get()._hydrated) return;
    if (hydrationPromise) return hydrationPromise;

    hydrationPromise = (async () => {
      try {
        const platform = getPlatform();
        const settings = settingsSchema.parse(
          await withTimeout(platform.loadSettings(), 3000),
        );

        set({
          ...settings,
          thumbnailSizes: settings.cachePolicy.thumbnailSizes,
          _hydrated: true,
        });

        platform
          .setCachePolicy?.(settings.cachePolicy)
          .catch((error) =>
            console.error("Failed to sync cachePolicy to backend:", error),
          );
      } catch (error) {
        console.error("Failed to hydrate settings:", error);
        set({
          ...createDefaultSettings(),
          thumbnailSizes: DEFAULTS.thumbnailSizes,
          _hydrated: true,
        });
      }
    })();

    try {
      await hydrationPromise;
    } finally {
      hydrationPromise = null;
    }
  },
}));
