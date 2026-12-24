function o({reason:i,category:r,photoId:e}={}){let t=new URLSearchParams,n=String(i||"").trim();return n&&t.set("reason",n),r&&t.set("category",r),e&&t.set("photo_id",e),t}function s({reason:i,category:r,photoId:e}={}){let t={reason:String(i||"").trim().slice(0,500)};return r&&(t.category=r),e&&(t.photo_id=e),t}export{o as a,s as b};
//# sourceMappingURL=chunk-W33HYGHF.js.map
