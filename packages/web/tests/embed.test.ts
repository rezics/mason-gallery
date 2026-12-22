import {expect,test} from "bun:test";
import {parseConfig,manifestPage} from "../../core/src/lib/galleryProtocol";
const base="https://example.com/a/";
test("embeds resolve relative media URLs and reject invalid sources",()=>{
 const cfg=parseConfig({items:[{src:"a.jpg",id:"one",thumb:"b.webp"}]},base);
 expect(cfg.items?.[0]?.src).toBe(base+"a.jpg");
 for(const input of [{},{items:[],manifest:base},{items:[],mode:"edit"},{manifest:"file:///etc/passwd"},{items:[{id:"b",src:"javascript:alert(1)"}]},{items:[{id:"a",src:"a"},{id:"a",src:"b"}]}]){
   expect(()=>parseConfig(input,base)).toThrow();
 }
});
test("rejects manifest version changes and cross-origin cursors",async()=>{
 const original=globalThis.fetch;
 try{
 for(const body of [{version:2,items:[]},{version:1,items:[{id:"a",src:"a"}],next:"https://other.example/"}]){
  globalThis.fetch=(async()=>Response.json(body)) as typeof fetch;
  await expect(manifestPage(base,new AbortController().signal)).rejects.toThrow();
 }
 }finally{globalThis.fetch=original;}
});
