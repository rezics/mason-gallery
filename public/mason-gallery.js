// Mason Gallery's v1 frame client. No framework or global CSS required.
const channel = "mason-gallery/v1";

export function mountGallery(container, options = {}) {
  const { endpoint, manifest, items, mode="gallery", start, language, theme, onEvent } = options;
  const url=new URL(endpoint ?? new URL("/embed/",import.meta.url),document.baseURI);
  if(!["http:","https:"].includes(url.protocol)||location.origin==="null")throw new Error("Use HTTP(S) origins");
  if(Boolean(items)===Boolean(manifest))throw new Error("Supply either items or manifest");
  const absolute = path=>new URL(path,document.baseURI).href;
  const config={mode, start, language, theme, manifest:manifest?absolute(manifest):undefined,
    items:items?.map((item,index)=>{
      if(typeof item==="string")return {id:String(index),src:absolute(item)};
      return {...item,src:absolute(item.src),thumb:item.thumb?absolute(item.thumb):undefined};
    })};
  url.searchParams.set("parent",location.origin);
  const frame=document.createElement("iframe");
  frame.title=options.title??"Mason Gallery";
  frame.allow="fullscreen";
  frame.referrerPolicy="no-referrer";
  frame.style.cssText="width:100%;height:100%;display:block;border:0";
  let disposed=false;
  let ready=false;
  const pending=[];
  const post=data=>frame.contentWindow?.postMessage({channel,...data},url.origin);
  const send=data=>{if(!disposed){if(ready)post(data);else pending.push(data)}};
  function receive(event){
    if(disposed||event.origin!==url.origin||event.source!==frame.contentWindow||event.data?.channel!==channel)return;
    const {type,id}=event.data;
    if(!["ready","loaded","change","pick","close","error"].includes(type))return;
    if(["change","pick","close"].includes(type)&&typeof id!=="string")return;
    if(type==="ready"){post({type:"init",config});return;}
    if(type==="loaded"){ready=true;pending.splice(0).forEach(post);}
    onEvent?.({type,id});
  }
  window.addEventListener("message",receive);
  frame.src=url.href;
  container.append(frame);
  return {frame,open:id=>send({type:"open",id:String(id)}),close:()=>send({type:"close"}),
    destroy(){disposed=true;window.removeEventListener("message",receive);frame.remove();pending.length=0;}};
}

function overlay(options){
  const previous=document.activeElement;
  const dialog=document.createElement("dialog");
  dialog.style.cssText="margin:0;border:0;padding:0;width:100vw;height:100dvh;max-width:none;max-height:none;background:transparent";
  const instance=mountGallery(dialog,{...options,onEvent(event){
    if(event.type==="close"||event.type==="pick")destroy();
    options.onEvent?.(event);
  }});
  function destroy(){
    if(!dialog.isConnected)return;
    instance.destroy();dialog.close();dialog.remove();previous?.focus?.({preventScroll:true});
  }
  dialog.addEventListener("cancel",()=>{destroy();options.onEvent?.({type:"close"});});
  document.body.append(dialog);dialog.showModal();
  return {...instance,destroy};
}

export function openViewer(options){
  return overlay({...options,mode:"viewer"});
}
export function pickImage(options){
  return new Promise((resolve,reject)=>{
    const cancel=()=>{view.destroy();resolve(null);};
    const view=overlay({...options,mode:"picker",onEvent(event){
      if(["pick","close","error"].includes(event.type)) options.signal?.removeEventListener("abort",cancel);
      if(event.type==="pick")resolve(event.id);
      if(event.type==="close")resolve(null);
      if(event.type==="error"){view.destroy();reject(new Error("Gallery unavailable"));}
      options.onEvent?.(event);
    }});
    if(options.signal?.aborted)cancel();
    else options.signal?.addEventListener("abort",cancel,{once:true});
  });
}

export class MasonGallery extends HTMLElement {
  static observedAttributes=["manifest","endpoint","theme","mode","start","language"];
  connectedCallback(){this.render();}
  disconnectedCallback(){this.instance?.destroy();}
  attributeChangedCallback(){if(this.isConnected)this.render();}
  render(){
    this.instance?.destroy();
    if(!this.hasAttribute("manifest"))return;
    const values=Object.fromEntries(MasonGallery.observedAttributes.filter(name=>this.hasAttribute(name)).map(name=>[name,this.getAttribute(name)]));
    this.instance=mountGallery(this,{...values,onEvent:detail=>this.dispatchEvent(new CustomEvent("mason-"+detail.type,{detail}))});
  }
}
if(!customElements.get("mason-gallery"))customElements.define("mason-gallery",MasonGallery);
