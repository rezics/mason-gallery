import {createElement,useEffect,useRef} from "react";
import {mountGallery} from "./mason-gallery.js";

export function MasonGallery({options, ...props}){
  const ref=useRef(null);
  useEffect(()=>{
    const view=mountGallery(ref.current,options);
    return ()=>view.destroy();
  },[options]);
  return createElement("div",{...props,ref});
}
