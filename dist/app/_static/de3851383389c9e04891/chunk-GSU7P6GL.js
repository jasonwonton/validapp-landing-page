var c="valid.challenge-bests";function n(){try{let t=JSON.parse(localStorage.getItem(c));return t&&typeof t=="object"?t:{}}catch{return{}}}function a(t,o){let e=n(),r=Math.max(o,Number(e[t])||0);try{localStorage.setItem(c,JSON.stringify({...e,[t]:r}))}catch{}return r}export{n as a,a as b};
//# sourceMappingURL=chunk-GSU7P6GL.js.map
