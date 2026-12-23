// Six7Core PlanLinkDeepLinkTarget. Contact invitations use the verified
// account's number and never go through the share-token resolver.
export function isPlanToken(token) {
    return typeof token === "string" && /^(?:pl\.[A-Za-z0-9_-]{22}|pi\.[A-Za-z0-9_-]{16,64})$/.test(token);
}

export function planTokenFromURL(href) {
    let url;
    try { url = new URL(href); } catch { return null; }
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password ||
        !["validapp.lol", "www.validapp.lol"].includes(url.host)) return null;
    const token = /^\/(?:hangout|h)\/([^/]+)\/?$/.exec(url.pathname)?.[1];
    return isPlanToken(token) ? token : null;
}
