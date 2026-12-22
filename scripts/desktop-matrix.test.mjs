import { expect, test } from "bun:test";
import { desktopMatrix } from "./desktop-matrix.mjs";

test("default release builds all targets", () => {
  expect(desktopMatrix("").include.map((item) => item.target)).toEqual([
    "windows-x86_64",
    "darwin-aarch64",
    "darwin-x86_64",
    "linux-x86_64",
  ]);
  expect(desktopMatrix("all")).toEqual(desktopMatrix());
});
test("recovery preserves the selected target and leaves other assets untouched", () => {
  for (const target of ["darwin-x86_64", "darwin-aarch64"]) {
    const normal = desktopMatrix().include.find((row) => row.target === target);
    const retry = desktopMatrix(target).include;
    expect(retry).toHaveLength(1);
    expect(retry[0]).toMatchObject({
      platform: "macos-15-intel",
      target,
      args: normal.args,
      "bundle-dir": normal["bundle-dir"],
    });
  }
  expect(() => desktopMatrix("other")).toThrow();
});
