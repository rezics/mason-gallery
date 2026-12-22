import { useMemo } from "react";
import { usePlatform } from "@/context/PlatformContext";
import { useViewerStore } from "@/stores/viewerStore";
import type { PlatformService } from "@/types/platform";
export function useGalleryPlatform() {
  const platform = usePlatform();
  const remote = useViewerStore((s) => s.remote);
  return useMemo<PlatformService>(
    () =>
      remote
        ? {
            ...platform,
            capabilities: {
              ...platform.capabilities,
              canDeleteFiles: false,
              canRevealFile: false,
              canBatchMoveFiles: false,
            },
            getImageUrl: (source) => source,
            getThumbUrl: (source) => source,
            dragOriginals: undefined,
            prepareImageDrag: undefined,
            downloadOriginal: undefined,
            deleteFile: undefined,
            revealFile: undefined,
          }
        : platform,
    [remote, platform],
  );
}
