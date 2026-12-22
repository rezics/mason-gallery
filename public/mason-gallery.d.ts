export type Item = {id:string; src:string; path?:string; thumb?:string; width?:number; height?:number};
export type GalleryEvent = {type:"loaded"|"change"|"close"|"pick"|"error";id?:string};
export type Options = {
  endpoint?:string;
  mode?:"gallery"|"viewer"|"picker";
  start?:string;
  theme?:"light"|"dark"|"system";
  language?:string;
  title?:string;
  onEvent?:(event:GalleryEvent)=>void;
} & ({manifest:string;items?:never}|{items:(Item|string)[];manifest?:never});
export type Gallery = {frame:HTMLIFrameElement; open(id:string):void; close():void; destroy():void};
export declare function mountGallery(container:HTMLElement,options:Options):Gallery;
export declare function openViewer(options:Options):Gallery;
export declare function pickImage(options:Options&{signal?:AbortSignal}):Promise<string|null>;
export declare class MasonGallery extends HTMLElement {instance?:Gallery}
