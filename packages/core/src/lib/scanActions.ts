import { getPlatform } from "@/context/PlatformContext";
import { dedupeDroppedSources, droppedSourceKey } from "@/lib/dropPolicy";
import { isSelectableImage } from "@/lib/selectionIdentity";
import { sourceLabelFromLocator } from "@/lib/sourceLabel";
import { useAppStore } from "@/stores/appStore";
import { useLibraryStore } from "@/stores/libraryStore";
import { useSelectionStore } from "@/stores/selectionStore";
import { useSettingsStore } from "@/stores/settingsStore";
import { useViewerStore } from "@/stores/viewerStore";
import type { ScanParams, WImage } from "@/types";
import type {
  DroppedSource,
  LibraryEffect,
  RemoteSource,
} from "@/types/platform";
import { galleryPaths } from "./gallerySequence";

let activeScanOperation = 0;
let remoteRequest: AbortController | undefined;

export type ScanOpenOptions = {
  isRescan?: boolean;
  libraryEffect?: LibraryEffect;
};

export type OpenSourcesOptions = {
  libraryEffect?: LibraryEffect;
  password?: string;
};

function beginScanOperation(): number {
  remoteRequest?.abort();
  remoteRequest = undefined;
  activeScanOperation += 1;
  return activeScanOperation;
}

function isActiveScan(operation: number): boolean {
  return operation === activeScanOperation;
}

function sourcesFromLocators(
  locators: string[],
  kind: DroppedSource["kind"],
): DroppedSource[] {
  return locators.map((locator) => ({
    kind,
    locator,
    label: sourceLabelFromLocator(locator),
  }));
}

function rememberRecentSources(
  sources: DroppedSource[],
  lastOpenedAt: string,
): void {
  const addRecentSource = useSettingsStore.getState().addRecentSource;
  for (const source of sources) {
    addRecentSource({
      kind: source.kind,
      path: source.locator,
      label: source.label,
      lastOpenedAt,
    });
  }
}

async function rememberLibrarySources(
  sources: DroppedSource[],
  lastOpenedAt: string,
): Promise<void> {
  try {
    await useLibraryStore.getState().addSources(
      sources.map((source) => ({
        kind: source.kind,
        path: source.locator,
        label: source.label,
        lastOpenedAt,
      })),
    );
  } catch (error) {
    console.error("Failed to remember gallery sources:", error);
  }
}

export async function applyLibraryEffect(
  sources: DroppedSource[],
  effect: LibraryEffect,
): Promise<void> {
  if (effect === "none" || sources.length === 0) return;

  const lastOpenedAt = new Date().toISOString();
  if (effect === "touch") {
    const existingKeys = new Set(
      useLibraryStore
        .getState()
        .sources.map((source) =>
          droppedSourceKey({ kind: source.kind, locator: source.path }),
        ),
    );
    const known = sources.filter((source) =>
      existingKeys.has(droppedSourceKey(source)),
    );
    if (known.length === 0) return;
    rememberRecentSources(known, lastOpenedAt);
    await rememberLibrarySources(known, lastOpenedAt);
    return;
  }

  rememberRecentSources(sources, lastOpenedAt);
  await rememberLibrarySources(sources, lastOpenedAt);
}

function markLibrarySourcesScanned(paths: string[], imageCount?: number): void {
  const platform = getPlatform();
  if (!platform.markLibrarySourcesScanned) return;
  void platform
    .markLibrarySourcesScanned(paths, imageCount)
    .then(() => useLibraryStore.getState().refresh())
    .catch((error) =>
      console.error("Failed to update gallery scan metadata:", error),
    );
}

export async function requestArchiveUnlock(archivePath: string): Promise<void> {
  const platform = getPlatform();
  let requiresMasterPassword = false;

  try {
    requiresMasterPassword =
      (await platform.requiresMasterPassword?.(archivePath)) ?? false;
  } catch (error) {
    console.error("Failed to inspect stored archive password:", error);
  }

  useAppStore.setState({
    archivePasswordNeeded: requiresMasterPassword ? null : archivePath,
    archiveMasterPasswordNeeded: requiresMasterPassword ? archivePath : null,
  });
}

export function computeBatchFolderCounts(
  images: { relativePath: string; galleryPath?: string }[],
): Record<string, number> {
  const counts: Record<string, number> = Object.create(null);
  for (const img of images) {
    const path = img.galleryPath ?? img.relativePath;
    const lastSlash = path.lastIndexOf("/");
    if (lastSlash < 0) continue;
    let dir = path.substring(0, lastSlash);
    while (dir) {
      counts[dir] = (counts[dir] ?? 0) + 1;
      const parentSlash = dir.lastIndexOf("/");
      dir = parentSlash > 0 ? dir.substring(0, parentSlash) : "";
    }
  }
  return counts;
}

export function noteSeenSelectableFiles(images: WImage[]): void {
  const selection = useSelectionStore.getState();
  if (selection.status !== "ready" || selection.entries.size === 0) return;
  const seen = images
    .filter(isSelectableImage)
    .map((image) => image.selectableFile)
    .filter((identity) => selection.entries.has(identity.entryKey));
  if (seen.length > 0) {
    selection.markSeen(seen);
  }
}

export async function startScan(
  paths: string[],
  options: ScanOpenOptions = {},
) {
  const isRescan = options.isRescan === true;
  const libraryEffect = options.libraryEffect ?? (isRescan ? "none" : "ensure");
  const shouldMarkLibrary = isRescan || libraryEffect !== "none";
  const operation = beginScanOperation();
  const {
    resetAndScan,
    setScanning,
    appendImages,
    setTotalCount,
    setInfoProgress,
    setThumbProgress,
  } = useViewerStore.getState();
  const appState = useAppStore.getState();
  const { setFolders, resetDirectoryState, updateFolderCounts } = appState;
  const { formats, sortMethod, pageSize, openGallerySidebarByDefault } =
    useSettingsStore.getState();

  resetAndScan();

  // Reset directory state fully on new folder selection; preserve expanded folders on re-scan
  if (isRescan) {
    // Keep expandedFolders and isSidebarOpen; reset counts and tree (will be repopulated)
    useAppStore.setState({
      directoryTree: [],
      selectedFolder: appState.selectedFolder,
      folderImageCounts: {},
    });
  } else {
    resetDirectoryState();
    const { positions, gallery } = useSettingsStore.getState();
    if (gallery.rememberPosition && paths.length === 1) {
      const saved = positions.find((p) => p.root === paths[0]);
      if (saved?.folder) appState.setSelectedFolder(saved.folder);
    }
  }
  setFolders(paths);
  if (!isRescan) {
    await applyLibraryEffect(
      sourcesFromLocators(paths, "folder"),
      libraryEffect,
    );
  }
  useAppStore.setState({ isSidebarOpen: openGallerySidebarByDefault });

  const params: ScanParams = {
    paths,
    formats,
    page_size: pageSize,
    sort_method: sortMethod,
    preserveExistingUrls: false,
  };

  const platform = getPlatform();
  let latestTotal: number | undefined;

  const project = galleryPaths(paths);
  try {
    await platform.scanImages(
      params,
      (batch) => {
        if (!isActiveScan(operation)) return;
        if (batch.images.length > 0) {
          const items = batch.images.map(project);
          appendImages(items);
          noteSeenSelectableFiles(items);
          const counts = computeBatchFolderCounts(items);
          if (Object.keys(counts).length > 0) {
            updateFolderCounts(counts);
          }
        }
      },
      () => {
        if (isActiveScan(operation)) {
          const { selectedFolder, folderImageCounts, setSelectedFolder } =
            useAppStore.getState();
          if (
            selectedFolder &&
            !Object.hasOwn(folderImageCounts, selectedFolder)
          )
            setSelectedFolder(null);
          setScanning(false);
          if (shouldMarkLibrary) {
            markLibrarySourcesScanned(
              paths,
              paths.length === 1 ? latestTotal : undefined,
            );
          }
        }
      },
      (total) => {
        if (isActiveScan(operation)) {
          latestTotal = total;
          setTotalCount(total);
        }
      },
      (progress) => {
        if (isActiveScan(operation)) setInfoProgress(progress);
      },
      (progress) => {
        if (isActiveScan(operation)) setThumbProgress(progress);
      },
    );
  } catch (e) {
    console.error("Scan failed:", e);
    if (isActiveScan(operation)) setScanning(false);
  }
}

export async function openFolderAndScan() {
  const platform = getPlatform();
  const paths = await platform.pickFolders();
  if (paths && paths.length > 0) {
    await startScan(paths, { libraryEffect: "ensure" });
  }
}

export async function openSources(
  sources: DroppedSource[],
  options: OpenSourcesOptions = {},
): Promise<void> {
  const libraryEffect = options.libraryEffect ?? "ensure";
  const unique = dedupeDroppedSources(sources);
  if (unique.length === 0) return;

  await applyLibraryEffect(unique, libraryEffect);

  const folders = unique.filter((source) => source.kind === "folder");
  const archives = unique.filter((source) => source.kind === "archive");

  if (archives.length === 1 && folders.length === 0 && archives[0]) {
    await startArchiveScan(archives[0].locator, {
      password: options.password,
      libraryEffect: "none",
    });
    return;
  }

  if (unique.length > 0) {
    await startScan(
      unique.map((source) => source.locator),
      { libraryEffect: "none" },
    );
  }
}

export async function openRemote(
  source: RemoteSource,
  onReady?: () => void,
  signal?: AbortSignal,
) {
  const read = getPlatform().remoteImages;
  if (!read) throw Error("Unsupported source");
  const operation = beginScanOperation();
  const controller = new AbortController();
  remoteRequest = controller;
  const viewer = useViewerStore.getState();
  const app = useAppStore.getState();
  let started = false;
  if (!onReady) viewer.setScanning(true);
  try {
    for await (const batch of read(
      source,
      signal ? AbortSignal.any([controller.signal, signal]) : controller.signal,
    )) {
      if (!isActiveScan(operation)) return;
      if (!batch.length) continue;
      if (!started) {
        viewer.resetAndScan();
        app.resetDirectoryState();
        app.setFolders([]);
        useViewerStore.setState({ remote: source });
        started = true;
        onReady?.();
      }
      viewer.appendImages(batch);
      app.updateFolderCounts(computeBatchFolderCounts(batch));
    }
    if (!started) throw Error("No images");
  } catch (error) {
    if (isActiveScan(operation) && !signal?.aborted) {
      if (started || viewer.remote)
        useViewerStore.setState({ remoteError: true });
      throw error;
    }
  } finally {
    if (isActiveScan(operation)) {
      remoteRequest = undefined;
      viewer.setScanning(false);
      viewer.setTotalCount(useViewerStore.getState().images.length);
    }
  }
}

export function refresh() {
  if (useViewerStore.getState().remote) {
    void incrementalRefresh();
    return;
  }
  const { folders } = useAppStore.getState();
  if (folders.length > 0) {
    void startScan(folders, { isRescan: true });
  }
}

export async function incrementalRefresh() {
  const { folders } = useAppStore.getState();
  const viewerState = useViewerStore.getState();
  if (viewerState.isScanning) return;
  if (viewerState.remote) {
    await openRemote(viewerState.remote).catch(() => {});
    return;
  }
  if (!folders.length) return;

  const { relayout, setScanning } = viewerState;
  const project = galleryPaths(folders);
  const { formats, sortMethod, pageSize } = useSettingsStore.getState();
  const operation = beginScanOperation();

  // Phase 1: Instant re-layout (re-sort existing images, preserve scroll)
  relayout();

  // Capture scanId to detect stale results
  const startScanId = useViewerStore.getState().scanId;

  // Phase 2: Background incremental scan

  const scannedImages: WImage[] = [];

  const params: ScanParams = {
    paths: folders,
    formats,
    page_size: pageSize,
    sort_method: sortMethod,
    preserveExistingUrls: true,
  };

  const platform = getPlatform();

  try {
    setScanning(true);
    await platform.scanImages(
      params,
      (batch) => {
        if (isActiveScan(operation))
          scannedImages.push(...batch.images.map(project));
      },
      () => {
        // Stale scan guard: discard if scanId changed
        if (
          !isActiveScan(operation) ||
          useViewerStore.getState().scanId !== startScanId
        ) {
          return;
        }

        // Preserve the platform's sort order and the open original across
        // refreshes, including sorts with no additions or removals.
        const viewer = useViewerStore.getState();
        const source = viewer.images[viewer.currentIndex]?.source;
        const index = scannedImages.findIndex((img) => img.source === source);
        useViewerStore.setState({
          images: scannedImages,
          currentIndex: Math.max(0, index),
          isViewerOpen: viewer.isViewerOpen && index >= 0,
          totalCount: scannedImages.length,
        });
        relayout();
        noteSeenSelectableFiles(scannedImages);

        // Recalculate folder counts from the final image set
        const finalImages = useViewerStore.getState().images;
        const freshCounts = computeBatchFolderCounts(finalImages);
        useAppStore.setState({
          folderImageCounts: freshCounts,
          directoryTree: Object.keys(freshCounts),
        });

        setScanning(false);
      },
      () => {},
    );
  } catch (e) {
    console.error("Incremental refresh failed:", e);
    if (isActiveScan(operation)) setScanning(false);
  }
}

export async function startArchiveScan(
  archivePath: string,
  options: OpenSourcesOptions = {},
) {
  const libraryEffect = options.libraryEffect ?? "ensure";
  beginScanOperation();
  const { resetAndScan, setScanning } = useViewerStore.getState();
  const { setFolders, resetDirectoryState } = useAppStore.getState();

  resetAndScan();
  resetDirectoryState();
  setFolders([archivePath]);
  await applyLibraryEffect(
    sourcesFromLocators([archivePath], "archive"),
    libraryEffect,
  );
  const { gallery, positions, openGallerySidebarByDefault } =
    useSettingsStore.getState();
  useAppStore.setState({
    archivePath,
    isSidebarOpen: openGallerySidebarByDefault,
    selectedFolder: gallery.rememberPosition
      ? (positions.find((p) => p.root === archivePath)?.folder ?? null)
      : null,
  });

  const platform = getPlatform();
  if (!platform.scanArchive) {
    console.error("Archive scanning not supported on this platform");
    setScanning(false);
    return;
  }

  // Check for migration candidate before scanning
  if (platform.checkMigration) {
    try {
      const candidate = await platform.checkMigration(archivePath);
      if (candidate) {
        useAppStore.setState({
          archiveMigrationCandidate: {
            archiveId: candidate.sourceId,
            oldPath: candidate.oldPath,
            newPath: archivePath,
          },
        });
        setScanning(false);
        return; // Wait for user to confirm migration or scan fresh
      }
    } catch {
      // Migration check failed, proceed normally
    }
  }

  await executeArchiveScan(archivePath, options.password, {
    markLibrary: libraryEffect !== "none",
  });
}

export async function executeArchiveScan(
  archivePath: string,
  password?: string,
  options: { markLibrary?: boolean } = {},
) {
  const shouldMarkLibrary =
    options.markLibrary ??
    useLibraryStore
      .getState()
      .sources.some((source) => source.path === archivePath);
  const operation = beginScanOperation();
  const {
    resetAndScan,
    setScanning,
    appendImages,
    setTotalCount,
    setInfoProgress,
    setThumbProgress,
  } = useViewerStore.getState();
  const { formats, sortMethod, pageSize } = useSettingsStore.getState();

  const platform = getPlatform();
  if (!platform.scanArchive) return;
  let latestTotal: number | undefined;

  // Check if solid and warn
  if (platform.getArchiveInfo) {
    try {
      const info = await platform.getArchiveInfo(archivePath);
      if (info.isSolid) {
        useAppStore.setState({
          archiveSolidWarning: archivePath,
        });
        setScanning(false);
        return; // Wait for user confirmation
      }
    } catch {
      // Info check failed, proceed anyway
    }
  }

  if (!isActiveScan(operation)) return;
  resetAndScan();
  useAppStore.setState({ directoryTree: [], folderImageCounts: {} });
  try {
    await platform.scanArchive(
      {
        path: archivePath,
        formats,
        pageSize,
        sortMethod,
        password,
      },
      (batch) => {
        if (!isActiveScan(operation)) return;
        if (batch.images.length > 0) {
          appendImages(batch.images);
          useAppStore
            .getState()
            .updateFolderCounts(computeBatchFolderCounts(batch.images));
        }
      },
      () => {
        if (isActiveScan(operation)) {
          const { selectedFolder, folderImageCounts, setSelectedFolder } =
            useAppStore.getState();
          if (
            selectedFolder &&
            !Object.hasOwn(folderImageCounts, selectedFolder)
          )
            setSelectedFolder(null);
          setScanning(false);
          if (shouldMarkLibrary) {
            markLibrarySourcesScanned([archivePath], latestTotal);
          }
        }
      },
      (total) => {
        if (isActiveScan(operation)) {
          latestTotal = total;
          setTotalCount(total);
        }
      },
      (progress) => {
        if (isActiveScan(operation)) setInfoProgress(progress);
      },
      (progress) => {
        if (isActiveScan(operation)) setThumbProgress(progress);
      },
    );
  } catch (e) {
    const errorMsg = String(e);
    if (
      errorMsg.includes("PasswordRequired") ||
      errorMsg.includes("WrongPassword")
    ) {
      await requestArchiveUnlock(archivePath);
    } else {
      console.error("Archive scan failed:", e);
    }
    if (isActiveScan(operation)) setScanning(false);
  }
}

export function resetToDropZone() {
  beginScanOperation();
  useViewerStore.getState().reset();
  useAppStore.getState().setFolders([]);
  useAppStore.setState({ isSidebarOpen: false });
}

/**
 * Unlock an encrypted archive that is currently rendered as a locked
 * placeholder inside a folder view, then stream its entries into that
 * placeholder's position without resetting the rest of the grid.
 */
export async function expandLockedArchive(
  archivePath: string,
  password?: string,
): Promise<void> {
  const { replaceLockedArchive } = useViewerStore.getState();
  const { formats, sortMethod, pageSize } = useSettingsStore.getState();
  const platform = getPlatform();
  if (!platform.scanArchive) return;

  const operation = activeScanOperation;
  const project = galleryPaths(useAppStore.getState().folders);
  const collected: WImage[] = [];
  try {
    await platform.scanArchive(
      {
        path: archivePath,
        formats,
        pageSize,
        sortMethod,
        password,
      },
      (batch) => {
        if (batch.images.length > 0) {
          collected.push(...batch.images.map(project));
        }
      },
      () => {
        if (isActiveScan(operation) && collected.length > 0) {
          replaceLockedArchive(archivePath, collected);
          const folderImageCounts = computeBatchFolderCounts(
            useViewerStore.getState().images,
          );
          useAppStore.setState({
            folderImageCounts,
            directoryTree: Object.keys(folderImageCounts),
          });
        }
      },
    );
  } catch (e) {
    const errorMsg = String(e);
    if (
      errorMsg.includes("PasswordRequired") ||
      errorMsg.includes("WrongPassword")
    ) {
      await requestArchiveUnlock(archivePath);
    } else {
      console.error("Archive expand failed:", e);
    }
    throw e;
  }
}
