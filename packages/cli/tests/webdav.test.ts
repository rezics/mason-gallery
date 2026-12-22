import {expect,test} from "bun:test";
import {createServer} from "node:http";
import {galleryApi} from "../src/gallery";
import {webdavGallery} from "../src/webdav";

function response(href:string,kind=""){
 return '<D:response><D:href>'+href+'</D:href><D:propstat><D:prop><D:resourcetype>'+kind+'</D:resourcetype><D:getetag>abc</D:getetag></D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>';
}
async function bind(server:ReturnType<typeof createServer>){
 await new Promise<void>(done=>server.listen(0,"127.0.0.1",done));
 const addr=server.address();
 if(typeof addr==="string"||!addr) throw Error("no address");
 return "http://127.0.0.1:"+addr.port;
}

test("WebDAV gateway restricts discovery to children and never exposes credentials",async()=>{
 const calls:string[]=[];
 let offline=true;
 const dav=createServer((req,res)=>{
   if(req.headers.authorization!=="Bearer test-token"){res.writeHead(401).end();return;}
   calls.push(req.method+" "+req.url);
   if(offline){res.writeHead(503).end();return;}
   if(req.method==="PROPFIND"&&req.headers.depth==="1"){
    const children=req.url==="/photos/"?response("/photos/album/","<D:collection/>")+response("/other/unrelated.jpg")+response("https://example.com/different.jpg")+response("/photos/ignored.txt")+response("/photos/skip%2Ffile.jpg"):response("/photos/album/%E7%8C%AB%20A.jpg");
    res.writeHead(207).end('<D:multistatus xmlns:D="DAV:">'+response(req.url!,"<D:collection/>")+children+'</D:multistatus>');
    return;
   }
   if(req.method==="GET"){res.end("original-file");return;}
   res.writeHead(405).end();
 });
 const base=await bind(dav);
 const api=galleryApi(webdavGallery(base+"/photos",{MASON_DAV_TOKEN:"test-token"}));
 const gateway=createServer((req,res)=>void api(req,res,new URL(req.url!,"http://localhost")));
 try{
  const url=await bind(gateway);
  expect((await fetch(url+"/api/v1/gallery")).status).toBe(502);
  offline=false;
  const result=await(await fetch(url+"/api/v1/gallery")).json() as {items:{path:string,src:string}[]};
  expect(result.items.map(x=>x.path)).toEqual(["album/猫 A.jpg"]);
  expect(JSON.stringify(result)).not.toContain("test-token");
  expect(JSON.stringify(result)).not.toContain(base);
  expect(calls).toEqual(["PROPFIND /photos/","PROPFIND /photos/","PROPFIND /photos/album/"]);
  expect(await(await fetch(url+result.items[0]!.src)).text()).toBe("original-file");
  expect(calls.at(-1)).toBe("GET /photos/album/%E7%8C%AB%20A.jpg");
 }finally{gateway.close();dav.close();}
});

test("credentials are supplied outside WebDAV URLs",()=>{
 expect(()=>webdavGallery("https://foo:bar@example.com/photos")).toThrow();
 expect(()=>webdavGallery("http://example.com/photos")).toThrow();
 expect(()=>webdavGallery("https://example.com/photos",{MASON_DAV_USER:"a"})).toThrow();
});
