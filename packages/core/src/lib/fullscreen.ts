import type { PlatformService } from "@/types/platform";

// The browser requires a synchronous user gesture. Desktop window state is
// asynchronous. Only unwind fullscreen if this viewer session acquired it.
type Screen = NonNullable<PlatformService["fullscreen"]>;
const sessions = new WeakMap<Screen, Promise<boolean>>();
export function enterViewerFullscreen(screen?: Screen) {
  if (!screen) return;
  const previous = sessions.get(screen);
  const active = screen.active();
  const enter = (already: boolean) =>
    already ? (previous ?? false) : screen.set(true).then(() => true);
  const pending =
    typeof active === "boolean"
      ? Promise.resolve(enter(active))
      : active.then(enter);
  sessions.set(
    screen,
    pending.catch(() => false),
  );
}
export async function leaveViewerFullscreen(screen?: Screen) {
  if (!screen) return;
  const owner = sessions.get(screen);
  sessions.delete(screen);
  if ((await owner) && !sessions.has(screen) && (await screen.active()))
    await screen.set(false);
}
export const browserFullscreen: Screen = {
  active: () => !!document.fullscreenElement,
  async set(value) {
    if (value) await document.documentElement.requestFullscreen();
    else if (document.fullscreenElement) await document.exitFullscreen();
  },
};
