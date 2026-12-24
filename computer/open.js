// Where a phone's own camera lands from the code on a computer: how to scan it
// in Valid. This page doesn't use what follows the #.
history.replaceState(null, "", location.pathname);

if (window.top === window) {
    const phone = navigator.userAgent;
    const apple = /iPhone|iPad|iPod/.test(phone) || (/Macintosh/.test(phone) && navigator.maxTouchPoints > 1);
    if (/Android/i.test(phone)) location.replace("/app/?manage=computer&signin=1");
    else if (!apple) location.replace("/app/?signin=1");
    else addEventListener("DOMContentLoaded", () => { document.querySelector("main").hidden = false; });
}
