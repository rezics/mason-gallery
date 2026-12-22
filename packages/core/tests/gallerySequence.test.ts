import {expect,test} from "bun:test";
import {galleryPaths,gallerySequence} from "../src/lib/gallerySequence";
import {computeBatchFolderCounts} from "../src/lib/scanActions";
import {enterViewerFullscreen,leaveViewerFullscreen} from "../src/lib/fullscreen";

const img=(source:string,relativePath:string)=>({source,relativePath,width:1,height:1});
test("duplicate roots, sibling names and archive members have distinct logical paths",()=>{
 const project=galleryPaths(["D:/A/Photos","D:/B/Photos"]);
 const items=[img("D:/A/Photos/a/1.jpg","a/1.jpg"),img("D:/B/Photos/a/1.jpg","a/1.jpg"),img("archive:///D:/A/Photos/a/test.cbz#part/2.jpg","part/2.jpg"),img("D:/A/Photos/ab/1.jpg","ab/1.jpg")].map(project);
 expect(items.map(i=>i.galleryPath)).toEqual(["Photos/a/1.jpg","Photos (2)/a/1.jpg","Photos/a/test.cbz/part/2.jpg","Photos/ab/1.jpg"]);
 expect(items[2]?.relativePath).toBe("part/2.jpg");
 expect(gallerySequence(items,"Photos/a").map(i=>i.globalIndex)).toEqual([0,2]);
 expect(gallerySequence(items,"Photos/a",false).map(i=>i.globalIndex)).toEqual([0]);
 expect(computeBatchFolderCounts(items)["Photos/a"]).toBe(2);
 expect(computeBatchFolderCounts([img("x","__proto__/x")]).__proto__).toBe(1);
});
test("Web source keys disambiguate identical filenames",()=>{
 const project=galleryPaths(["web://1/root","web://2/root"]);
 expect(project({...img("web-file://id/foo","foo"),rootPath:"web://2/root"}).galleryPath).toBe("root (2)/foo");
});
test("only exit fullscreen when the viewer owns it, including rapid close",async()=>{
 let full=true;
 const screen={active:async()=>full,set:async(value:boolean)=>{full=value;}};
 enterViewerFullscreen(screen);await leaveViewerFullscreen(screen);
 expect(full).toBe(true);
 full=false;
 enterViewerFullscreen(screen);await leaveViewerFullscreen(screen);
 expect(full).toBe(false);
});
