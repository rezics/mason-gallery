const bundle = "packages/desktop/src-tauri/target";
const common = { args: "", "bundle-dir": `${bundle}/release/bundle` };
const targets = [
  {
    name: "Windows",
    platform: "windows-latest",
    cache: "windows",
    target: "windows-x86_64",
    ...common,
  },
  {
    name: "macOS Apple Silicon",
    platform: "macos-latest",
    cache: "macos-aarch64",
    target: "darwin-aarch64",
    args: "--target aarch64-apple-darwin",
    "bundle-dir": `${bundle}/aarch64-apple-darwin/release/bundle`,
  },
  {
    name: "macOS Intel",
    platform: "macos-15-intel",
    cache: "macos-x86_64",
    target: "darwin-x86_64",
    args: "--target x86_64-apple-darwin",
    "bundle-dir": `${bundle}/x86_64-apple-darwin/release/bundle`,
  },
  {
    name: "Linux",
    platform: "ubuntu-22.04",
    cache: "linux",
    target: "linux-x86_64",
    ...common,
  },
];

export function desktopMatrix(recovery) {
  if (!recovery || recovery === "all") return { include: targets };
  const selected = targets.find(
    (item) => item.target === recovery && item.target.startsWith("darwin-"),
  );
  if (!selected) throw Error("Choose a supported macOS target");
  // A recovery build must not depend on the ARM runner pool. Preserve the
  // target triple and bundle path so the updater still checks the requested CPU.
  return {
    include: [
      {
        ...selected,
        platform: "macos-15-intel",
        cache: `${selected.cache}-intel-host`,
      },
    ],
  };
}
