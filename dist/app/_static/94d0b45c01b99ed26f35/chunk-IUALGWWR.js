import{d as s}from"./chunk-WNNXV5PG.js";async function l(r,e,t){let o=await r.getClassmatesStatus(e);if(t.aborted||o?.is_unlocked!==!0)return[];let{classmates:a,headers:n}=await r.getClassmatesWithMetadata(e,"",null,{signal:t});if(t.aborted||!s(n).isUnlocked)return[];if(!Array.isArray(a))throw new Error("Roster unavailable");return a}export{l as a};
//# sourceMappingURL=chunk-IUALGWWR.js.map
