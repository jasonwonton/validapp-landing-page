async function o(e,s,t){let r;try{r=await e.getClassmatesWithMetadata(s,"",null,{signal:t})}catch(a){if(a?.status===400)return[];throw a}if(t.aborted)return[];if(!Array.isArray(r?.classmates))throw new Error("Roster unavailable");return r.classmates}export{o as a};
//# sourceMappingURL=chunk-VAK3NWPH.js.map
