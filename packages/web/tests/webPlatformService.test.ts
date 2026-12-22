import { describe, expect, test } from "bun:test";
import { getWebImageSource, webPlatformService } from "../src/adapters/WebPlatformService";

describe("web platform image sources", () => {
  test("drag suggests the original leaf name and original URL", () => {
    const data = new Map<string,string>();
    const transfer = {setData(type:string,value:string){data.set(type,value)}} as DataTransfer;
    webPlatformService.prepareImageDrag?.({
      source:"blob:original",relativePath:"sub/風景 #2.webp",
      width:null,height:null,thumbnails:[{width:80,height:80,source:"blob:thumb"}],
    },transfer);
    expect(transfer.effectAllowed).toBe("copy");
    expect(data.get("DownloadURL")).toBe("application/octet-stream:風景 #2.webp:blob:original");
  });
  test("keeps source ids stable for the same root and relative path", () => {
    expect(getWebImageSource(0, "album/photo.jpg")).toBe(
      getWebImageSource(0, "album/photo.jpg"),
    );
  });

  test("separates equal relative paths from different dropped roots", () => {
    expect(getWebImageSource(0, "photo.jpg")).not.toBe(
      getWebImageSource(1, "photo.jpg"),
    );
  });
});

describe("web platform batch-move capability", () => {
  test("does not expose multi-select persistence or file moves", () => {
    expect(webPlatformService.capabilities.canBatchMoveFiles).toBe(false);
    expect(webPlatformService.loadSelectionState).toBeUndefined();
    expect(webPlatformService.moveFiles).toBeUndefined();
  });
});
