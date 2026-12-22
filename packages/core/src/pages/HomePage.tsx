import { useCallback, useRef, useState } from "react";
import DropZone from "@/components/DropZone";
import FolderSidebar from "@/components/FolderSidebar";
import ImageViewer from "@/components/ImageViewer";
import MasterPasswordDialog from "@/components/MasterPasswordDialog";
import MigrationConfirmDialog from "@/components/MigrationConfirmDialog";
import PasswordDialog from "@/components/PasswordDialog";
import { RemoteNotice } from "@/components/RemoteSourceDialog";
import SelectionActionBar from "@/components/SelectionActionBar";
import SolidArchiveWarningDialog from "@/components/SolidArchiveWarningDialog";
import { Progress } from "@/components/ui/progress";
import WaterfallGrid from "@/components/WaterfallGrid";
import { usePlatform } from "@/context/PlatformContext";
import {
  useGalleryReturn,
  useGallerySequence,
} from "@/hooks/useGallerySequence";
import { useI18n } from "@/i18n";
import { useActionInputs, useInputSuspension } from "@/input/useActionInputs";
import {
  executeArchiveScan,
  expandLockedArchive,
  startArchiveScan,
  startScan,
} from "@/lib/scanActions";
import { visibleSelectableIdentities } from "@/lib/selectionActions";
import { useAppStore } from "@/stores/appStore";
import { useSelectionStore } from "@/stores/selectionStore";
import { useSettingsStore } from "@/stores/settingsStore";
import { useViewerStore } from "@/stores/viewerStore";

export default function HomePage() {
  const t = useI18n();
  const allImages = useViewerStore((s) => s.images);
  const remote = useViewerStore((s) => s.remote);
  const isScanning = useViewerStore((s) => s.isScanning);
  const totalCount = useViewerStore((s) => s.totalCount);
  const infoLoaded = useViewerStore((s) => s.infoLoaded);
  const infoTotal = useViewerStore((s) => s.infoTotal);
  const thumbGenerated = useViewerStore((s) => s.thumbGenerated);
  const thumbTotal = useViewerStore((s) => s.thumbTotal);
  const showGridPosition = useSettingsStore((s) => s.showGridPosition);

  const platform = usePlatform();
  const archivePasswordNeeded = useAppStore((s) => s.archivePasswordNeeded);
  const archiveMasterPasswordNeeded = useAppStore(
    (s) => s.archiveMasterPasswordNeeded,
  );
  const archiveSolidWarning = useAppStore((s) => s.archiveSolidWarning);
  const archiveMigrationCandidate = useAppStore(
    (s) => s.archiveMigrationCandidate,
  );
  const [passwordError, setPasswordError] = useState("");
  const [masterPasswordError, setMasterPasswordError] = useState("");
  const [isMasterPasswordSetupOpen, setIsMasterPasswordSetupOpen] =
    useState(false);
  const pendingArchivePasswordRef = useRef<{
    path: string;
    password: string;
  } | null>(null);

  const images = useGallerySequence();
  const minimal = useSettingsStore((s) => s.gallery.mode === "minimal");
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const jumpRef = useRef<((index: number) => void) | null>(null);
  useGalleryReturn(images, jumpRef);
  const [currentIndex, setCurrentIndex] = useState(1);
  const [isJumpInputOpen, setIsJumpInputOpen] = useState(false);
  const [jumpValue, setJumpValue] = useState("");

  const handleJumpConfirm = useCallback(() => {
    const n = Number.parseInt(jumpValue, 10);
    if (!Number.isNaN(n)) {
      const clamped = Math.max(1, Math.min(n, images.length));
      jumpRef.current?.(clamped - 1);
    }
    setIsJumpInputOpen(false);
    setJumpValue("");
  }, [jumpValue, images.length]);

  useInputSuspension(isJumpInputOpen);
  const selectionMode = useSelectionStore((state) => state.modeEnabled);
  const openJump = () => setIsJumpInputOpen(true);
  useActionInputs("grid", {
    ...(images.length > 0 && showGridPosition ? { "grid.jump": openJump } : {}),
    ...(selectionMode
      ? {
          "grid.cancelSelection": () =>
            useSelectionStore.getState().setModeEnabled(false),
          "grid.selectAll": () =>
            useSelectionStore
              .getState()
              .selectMany(visibleSelectableIdentities(images)),
        }
      : {}),
  });

  const hasImages = allImages.length > 0;
  const showDropZone = !hasImages && !isScanning;
  const progressValue =
    isScanning && totalCount > 0
      ? (allImages.length / totalCount) * 100
      : undefined;

  const resumeArchive = useCallback((path: string, password?: string) => {
    const placeholderSource = `archive:///${path}`;
    const hasPlaceholder = useViewerStore
      .getState()
      .images.some((img) => img.locked && img.source === placeholderSource);

    pendingArchivePasswordRef.current = null;
    setIsMasterPasswordSetupOpen(false);
    setPasswordError("");
    setMasterPasswordError("");
    useAppStore.setState({
      archivePasswordNeeded: null,
      archiveMasterPasswordNeeded: null,
    });

    if (hasPlaceholder) {
      void expandLockedArchive(path, password).catch(() => {});
    } else {
      void executeArchiveScan(path, password);
    }
  }, []);

  const handleArchivePasswordSubmit = useCallback(
    async (password: string, remember: boolean) => {
      const path = archivePasswordNeeded;
      if (!path) return;

      const { passwordStorageMode } = useSettingsStore.getState();
      try {
        if (platform.unlockArchive) {
          await platform.unlockArchive(
            path,
            password,
            remember,
            passwordStorageMode,
          );
        }
        resumeArchive(path, platform.unlockArchive ? undefined : password);
      } catch (error) {
        const message = String(error);
        if (message.includes("MasterPasswordRequired")) {
          pendingArchivePasswordRef.current = { path, password };
          setPasswordError("");
          setMasterPasswordError("");
          setIsMasterPasswordSetupOpen(true);
          useAppStore.setState({ archivePasswordNeeded: null });
          return;
        }

        setPasswordError(
          message.includes("WrongPassword")
            ? t("archive:wrongPassword")
            : t("archive:passwordStorageFailed"),
        );
      }
    },
    [archivePasswordNeeded, platform, resumeArchive, t],
  );

  const handleMasterPasswordSubmit = useCallback(
    async (masterPassword: string): Promise<boolean> => {
      const pending = pendingArchivePasswordRef.current;
      if (isMasterPasswordSetupOpen && pending) {
        if (!platform.unlockArchive) return false;
        try {
          await platform.unlockArchive(
            pending.path,
            pending.password,
            true,
            "master",
            masterPassword,
          );
          resumeArchive(pending.path);
          return true;
        } catch (error) {
          console.error("Failed to save encrypted archive password:", error);
          setMasterPasswordError(t("archive:passwordStorageFailed"));
          return false;
        }
      }

      const path = archiveMasterPasswordNeeded;
      if (!path || !platform.unlockArchiveWithMasterPassword) return false;
      try {
        await platform.unlockArchiveWithMasterPassword(path, masterPassword);
        resumeArchive(path);
        return true;
      } catch (error) {
        const message = String(error);
        if (
          message.includes("WrongPassword") ||
          message.includes("MasterPasswordNotStored")
        ) {
          setMasterPasswordError("");
          useAppStore.setState({
            archiveMasterPasswordNeeded: null,
            archivePasswordNeeded: path,
          });
          return true;
        }

        setMasterPasswordError(t("archive:wrongMasterPassword"));
        return false;
      }
    },
    [
      archiveMasterPasswordNeeded,
      isMasterPasswordSetupOpen,
      platform,
      resumeArchive,
      t,
    ],
  );

  const handleMasterPasswordCancel = useCallback(() => {
    const pending = pendingArchivePasswordRef.current;
    pendingArchivePasswordRef.current = null;
    setIsMasterPasswordSetupOpen(false);
    setMasterPasswordError("");

    if (pending) {
      useAppStore.setState({ archivePasswordNeeded: pending.path });
      return;
    }
    useAppStore.setState({ archiveMasterPasswordNeeded: null });
  }, []);

  return (
    <div className="flex h-full flex-col">
      {isScanning && (
        <Progress
          aria-label={t("home:scanning")}
          value={progressValue ?? null}
          className="gap-0 [&_[data-slot=progress-track]]:h-1 [&_[data-slot=progress-track]]:rounded-none"
        />
      )}

      {showDropZone ? (
        <div className="min-h-0 flex-1 overflow-auto">
          <DropZone
            onFoldersSelected={(paths) => {
              void startScan(paths, { libraryEffect: "ensure" });
            }}
            onArchiveSelected={(path) => {
              void startArchiveScan(path, { libraryEffect: "ensure" });
            }}
          />
        </div>
      ) : (
        <>
          <div
            className={
              minimal && !isScanning && !selectionMode && !isJumpInputOpen
                ? "hidden"
                : "flex flex-wrap items-center gap-2 px-4 py-2"
            }
          >
            {isScanning ? (
              <div className="flex items-center gap-3 text-sm text-muted-foreground">
                <span>
                  {totalCount > 0
                    ? t("home:scanProgress", {
                        loaded: allImages.length,
                        total: totalCount,
                      })
                    : t("home:scanning")}
                </span>
                {infoTotal > 0 && (
                  <span>
                    {" "}
                    -{" "}
                    {t("home:infoProgress", {
                      loaded: infoLoaded,
                      total: infoTotal,
                    })}
                  </span>
                )}
                {thumbTotal > 0 && (
                  <span>
                    {" "}
                    -{" "}
                    {t("home:thumbProgress", {
                      generated: thumbGenerated,
                      total: thumbTotal,
                    })}
                  </span>
                )}
              </div>
            ) : showGridPosition && images.length > 0 ? (
              isJumpInputOpen ? (
                <div className="flex items-center gap-2">
                  <input
                    className="h-7 w-20 rounded-md border border-input bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    type="number"
                    value={jumpValue}
                    onChange={(e) => setJumpValue(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.nativeEvent.isComposing) return;
                      if (e.key === "Enter") handleJumpConfirm();
                      if (e.key === "Escape") {
                        setIsJumpInputOpen(false);
                        setJumpValue("");
                      }
                    }}
                    onBlur={() => {
                      setIsJumpInputOpen(false);
                      setJumpValue("");
                    }}
                    placeholder={String(currentIndex)}
                    min={1}
                    max={images.length}
                  />
                  <span className="text-sm text-muted-foreground">
                    / {images.length}
                  </span>
                </div>
              ) : (
                <button
                  type="button"
                  className="select-none text-sm text-muted-foreground hover:text-foreground"
                  onClick={openJump}
                  title={t("home:goToImage")}
                >
                  {currentIndex} / {images.length}
                </button>
              )
            ) : (
              <span className="text-sm text-muted-foreground">
                {t("home:imageCount", { count: images.length })}
              </span>
            )}
            {!remote && <SelectionActionBar visibleCount={images.length} />}
          </div>
          <div className="flex flex-1 overflow-hidden">
            <FolderSidebar />
            <div
              ref={scrollContainerRef}
              className="min-w-0 flex-1 overflow-auto p-2"
            >
              <WaterfallGrid
                scrollContainerRef={scrollContainerRef}
                images={images}
                jumpRef={jumpRef}
                onPositionChange={setCurrentIndex}
              />
            </div>
          </div>
        </>
      )}

      <RemoteNotice />
      <ImageViewer />

      {/* Archive Password Dialog */}
      <PasswordDialog
        open={!!archivePasswordNeeded}
        archivePath={archivePasswordNeeded ?? ""}
        error={passwordError}
        onSubmit={handleArchivePasswordSubmit}
        onCancel={() => {
          useAppStore.setState({ archivePasswordNeeded: null });
          setPasswordError("");
        }}
      />

      <MasterPasswordDialog
        open={isMasterPasswordSetupOpen || !!archiveMasterPasswordNeeded}
        mode={isMasterPasswordSetupOpen ? "set" : "enter"}
        error={masterPasswordError}
        onSubmit={handleMasterPasswordSubmit}
        onCancel={handleMasterPasswordCancel}
      />

      {/* Migration Confirm Dialog */}
      <MigrationConfirmDialog
        open={!!archiveMigrationCandidate}
        oldPath={archiveMigrationCandidate?.oldPath ?? ""}
        newPath={archiveMigrationCandidate?.newPath ?? ""}
        onUseCache={async () => {
          const candidate = archiveMigrationCandidate;
          if (!candidate || !platform.confirmMigration) return;
          await platform.confirmMigration(
            candidate.archiveId,
            candidate.newPath,
          );
          useAppStore.setState({ archiveMigrationCandidate: null });
          executeArchiveScan(candidate.newPath);
        }}
        onScanFresh={() => {
          const candidate = archiveMigrationCandidate;
          useAppStore.setState({ archiveMigrationCandidate: null });
          if (candidate) {
            executeArchiveScan(candidate.newPath);
          }
        }}
      />

      {/* Solid Archive Warning */}
      <SolidArchiveWarningDialog
        open={!!archiveSolidWarning}
        onContinue={() => {
          const path = archiveSolidWarning;
          useAppStore.setState({ archiveSolidWarning: null });
          if (path) {
            executeArchiveScan(path);
          }
        }}
        onCancel={() => {
          useAppStore.setState({ archiveSolidWarning: null });
        }}
      />
    </div>
  );
}
