import {expect,test} from "bun:test";
import {anchorAt,anchorTop,appendLayout,galleryLayout,resolveAnchor} from "../src/lib/galleryPosition";

const items=Array.from({length:2345},(_,i)=>({
  width:100,height:[150,75,100,135,56,125,178,100,140][i%9]??100,
  source:"/folder/"+i,relativePath:String(i),
}));
function build(width:number,columns:number){
  const layout=galleryLayout(width,columns);
  appendLayout(layout,items);
  return layout;
}
test("maintains the same point through three to five columns, same-column resize and back",()=>{
  const first=build(916,3);
  const anchor=anchorAt(first,items,2406,720,80000);
  if(!anchor)throw Error("missing anchor");
  expect(anchor.index).toBe(24);
  for(const [layout,height] of [[build(1782,5),1040],[build(1010,3),900],[first,720]] as const){
    const top=anchorTop(layout,anchor,anchor.index,height,80000);
    const tile=layout.get(anchor.index);
    if(!tile)throw Error("missing tile");
    expect((top+height/2-tile.top)/tile.height).toBeCloseTo(anchor.ratio,6);
    if(layout===first)expect(top).toBeCloseTo(2406);
  }
});
test("pin edges and locate the same original after removals or inserts",()=>{
 const layout=build(916,3);
 expect(anchorAt(layout,items,0,720,500)?.edge).toBe("start");
 expect(anchorAt(layout,items,500,720,500)?.edge).toBe("end");
 const a=anchorAt(layout,items,2406,720,80000);
 if(!a)throw Error("missing anchor");
 expect(resolveAnchor(a,items.slice(3))).toBe(a.index-3);
 expect(resolveAnchor(a,items.filter(img=>img.source!==a.source))).toBe(a.index);
 expect(resolveAnchor(a,[])).toBe(-1);
});
test("unknown dimensions get a slot before later batches",()=>{
 const layout=galleryLayout(1010,3);
 appendLayout(layout,[{source:"a",relativePath:"a",width:null,height:null}]);
 appendLayout(layout,items);
 expect(layout.get(0)?.height).toBe(layout.columnWidth);
 expect(layout.size()).toBe(items.length);
 expect(layout.get(2344)).toBeDefined();
});
