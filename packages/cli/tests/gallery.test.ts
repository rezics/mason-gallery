import {test,expect} from "bun:test";
import {createServer} from "node:http";
import {mkdtemp,mkdir,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import sharp from "sharp";
import {localGallery,galleryApi} from "../src/gallery";
test("read-only pages, Unicode originals and generated thumbnails",async()=>{
 const dir=await mkdtemp(path.join(tmpdir(),"mason-cli-test-"));
 const data=await sharp({create:{width:16,height:12,channels:3,background:"red"}}).png().toBuffer();
 const api=galleryApi(await localGallery(dir));
 const server=createServer((req,res)=>void api(req,res,new URL(req.url!,"http://localhost")));
 try{
 await mkdir(path.join(dir,"a"));
 await Promise.all(["a/2 猫.png","a/10.png",".hidden.jpg","notes.txt"].map(name=>writeFile(path.join(dir,name),data)));
 await new Promise<void>(done=>server.listen(0,"127.0.0.1",done));
 const address=server.address();
 if(!address||typeof address==="string")throw Error("missing address");
 const base="http://127.0.0.1:"+address.port;
 const page=await (await fetch(base+"/api/v1/gallery?limit=1")).json() as any;
 expect(page.total).toBe(2);
 expect(page.items[0].path).toBe("a/2 猫.png");
 expect(JSON.stringify(page)).not.toContain(dir);
 const next=await(await fetch(base+page.next)).json() as any;
 expect(next.items[0].path).toBe("a/10.png");
 expect(next.next).toBeNull();
 const original=await fetch(base+page.items[0].src);
 expect(original.headers.get("content-disposition")).toContain("%E7%8C%AB.png");
 expect(Buffer.from(await original.arrayBuffer())).toEqual(data);
 const thumb=await fetch(base+page.items[0].thumb);
 expect(thumb.status).toBe(200);
 expect((await sharp(Buffer.from(await thumb.arrayBuffer())).metadata()).format).toBe("webp");
 expect((await fetch(base+"/api/v1/gallery?limit=0")).status).toBe(400);
 expect((await fetch(base+"/api/v1/images/unknown")).status).toBe(404);
 expect((await fetch(base+page.items[0].src,{method:"DELETE"})).status).toBe(405);
 }finally{server.close();await rm(dir,{recursive:true,force:true});}
});
