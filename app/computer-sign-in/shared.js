// What the computer's screens (laptop.js) and the phone's (scanner.js) share.

export const icon = (paths, className = "computer-icon") => `<svg class="${className}" viewBox="0 0 24 24" aria-hidden="true">${paths}</svg>`;
export const ICONS = {
    phone: '<rect x="6.5" y="2.5" width="11" height="19" rx="2.6"/><path d="M10.6 18.6h2.8"/>',
    laptop: '<rect x="4.5" y="4.5" width="15" height="10.5" rx="1.8"/><path d="M2.5 18.5h19"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
    cross: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    camera: '<path d="M4 8.5h3.2L9 6h6l1.8 2.5H20a1.5 1.5 0 0 1 1.5 1.5v8a1.5 1.5 0 0 1-1.5 1.5H4A1.5 1.5 0 0 1 2.5 18v-8A1.5 1.5 0 0 1 4 8.5Z"/><circle cx="12" cy="13.6" r="3.4"/>',
};
export const roundIcon = (name, tone = "") => `<span class="computer-round ${tone}" aria-hidden="true">${icon(ICONS[name])}</span>`;

/** This signed-in phone can scan a computer's code: the server says so, and the browser reads codes. */
export const canScan = (api) => api.config?.computer_sign_in_enabled === true && api.config.computer_sign_in_from_web === true && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) && "BarcodeDetector" in window;

/** The server's name for a refusal ({detail: {code, message}}), or "". */
export const refusal = (error) => String(error?.detail?.code || "");

export function post(api, step, body = {}, options = {}) {
    return api.request(`/auth/computer-sign-in/${step}`, { method: "POST", body: JSON.stringify(body), ...options });
}

export function loadStyles() {
    const existing = document.querySelector("link[data-computer-styles]");
    if (existing) return existing.sheet ? Promise.resolve() : new Promise((resolve) => existing.addEventListener("load", resolve, { once: true }));
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = new URL("./styles.css", import.meta.url).href;
    link.dataset.computerStyles = "";
    const loaded = new Promise((resolve) => {
        link.addEventListener("load", resolve, { once: true });
        link.addEventListener("error", resolve, { once: true });
    });
    document.head.append(link);
    return loaded;
}
