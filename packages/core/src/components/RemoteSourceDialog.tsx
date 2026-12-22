import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { useI18n } from "@/i18n";
import { incrementalRefresh, openRemote } from "@/lib/scanActions";
import { useViewerStore } from "@/stores/viewerStore";
import type { RemoteSource } from "@/types/platform";

export function RemoteSourceDialog({
  open,
  onClose,
  onReady,
}: {
  open: boolean;
  onClose: () => void;
  onReady?: () => void;
}) {
  const t = useI18n();
  const [kind, setKind] = useState<RemoteSource["kind"]>("manifest");
  const [address, setAddress] = useState("");
  const [error, setError] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Dialog
      title={t("home:remote")}
      open={open}
      onClose={() => {
        pending.current?.abort();
        onClose();
      }}
    >
      <form
        className="space-y-3"
        onSubmit={async (event) => {
          event.preventDefault();
          if (busy) return;
          setError(false);
          setBusy(true);
          const controller = new AbortController();
          pending.current = controller;
          try {
            await openRemote(
              { kind, address: address.trim() },
              () => {
                pending.current = null;
                onClose();
                onReady?.();
              },
              controller.signal,
            );
          } catch {
            setError(true);
          } finally {
            pending.current = null;
            setBusy(false);
          }
        }}
      >
        <NativeSelect
          aria-label={t("home:remote")}
          value={kind}
          onChange={(event) =>
            setKind(event.target.value as RemoteSource["kind"])
          }
        >
          <option value="manifest">{t("home:manifest")}</option>
          <option value="webdav">WebDAV</option>
        </NativeSelect>
        <Input
          type="url"
          aria-label="URL"
          placeholder={
            kind === "manifest"
              ? "https://photos.example.com/api/v1/gallery"
              : "https://dav.example.com/photos/"
          }
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          autoComplete="off"
          required
        />
        <p className="text-sm text-muted-foreground">{t("home:remoteHint")}</p>
        {error && <p role="alert">{t("home:sourceUnavailable")}</p>}
        <Button type="submit" disabled={busy}>
          {busy ? t("home:scanning") : t("home:remote")}
        </Button>
      </form>
    </Dialog>
  );
}

export function RemoteNotice() {
  const t = useI18n();
  const error = useViewerStore((s) => s.remoteError);
  if (!error) return null;
  return (
    <div role="alert" className="px-3 py-2 text-sm">
      {t("home:sourceUnavailable")}{" "}
      <button
        type="button"
        className="underline"
        onClick={() => void incrementalRefresh()}
      >
        {t("home:retrySource")}
      </button>
    </div>
  );
}
