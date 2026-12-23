// Loaded with the first contacts screen or card, so neither joins the startup shell.

function ensure(href, key) {
    const existing = document.querySelector(`link[data-${key}]`);
    if (existing) return existing.sheet ? Promise.resolve() : new Promise((resolve) => existing.addEventListener("load", resolve, { once: true }));
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = href;
    link.setAttribute(`data-${key}`, "");
    const loaded = new Promise((resolve) => {
        link.addEventListener("load", resolve, { once: true });
        link.addEventListener("error", resolve, { once: true });
    });
    document.head.append(link);
    return loaded;
}

export const ensureContactsStylesheet = () => ensure(new URL("./styles.css", import.meta.url).href, "contacts-styles");

/** The Add pill's own look; friends/index.js finds this link and doesn't add another. */
export const ensureFriendsStylesheet = () => ensure(new URL("../friends/styles.css", import.meta.url).href, "friends-styles");
