// Server announcement banner, matching iOS BannerNotificationView: icon by
// type, one-line title, two-line message, a chevron when it links somewhere,
// ✕ only when dismissible, springing down from the top. Loaded on demand.
import { uiIcon } from "./ui-icons-more.js";
const DISMISSED_KEY = "valid:dismissed-banners";
const ICONS = { info: "megaphone", warning: "warning-filled", error: "close-circle-filled", success: "checkmark-circle-filled" };

function dismissedIds() {
    try {
        const ids = JSON.parse(localStorage.getItem(DISMISSED_KEY) || "[]");
        return Array.isArray(ids) ? ids.map(String) : [];
    } catch (_) {
        return [];
    }
}

export function bannerWasDismissed(banner) {
    return dismissedIds().includes(String(banner?.id));
}

function rememberDismissal(banner) {
    try {
        localStorage.setItem(DISMISSED_KEY, JSON.stringify([...dismissedIds().filter((id) => id !== String(banner.id)), String(banner.id)].slice(-50)));
    } catch (_) {
        // Hidden for this session only when storage is unavailable.
    }
}

function safeActionURL(value) {
    try {
        const url = new URL(value);
        return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
    } catch (_) {
        return null;
    }
}

export function hideBanner() {
    document.querySelector(".app-banner")?.remove();
}

export function showBanner(banner) {
    const current = document.querySelector(".app-banner");
    if (!banner || bannerWasDismissed(banner) || banner.min_app_version) return hideBanner();
    if (current?.dataset.bannerId === String(banner.id)) return;
    current?.remove();
    const type = Object.hasOwn(ICONS, String(banner.banner_type).toLowerCase()) ? String(banner.banner_type).toLowerCase() : "info";
    const hasAction = Boolean(banner.action_url);
    const dismissible = banner.dismissible !== false;
    const root = document.createElement("aside");
    root.className = "app-banner";
    root.dataset.bannerId = String(banner.id);
    root.dataset.bannerType = type;
    root.setAttribute("role", "status");
    root.setAttribute("aria-label", "Announcement");
    const body = document.createElement(hasAction ? "button" : "div");
    body.className = "app-banner-body";
    if (hasAction) body.type = "button";
    body.innerHTML = `${uiIcon(ICONS[type], "app-banner-icon")}<span class="app-banner-copy"><strong></strong><small></small><span class="visually-hidden"></span></span>${hasAction ? `<span class="app-banner-chevron" aria-hidden="true">${uiIcon("next")}</span>` : ""}`;
    body.querySelector("strong").textContent = String(banner.title || "");
    body.querySelector("small").textContent = String(banner.message || "");
    if (hasAction) body.querySelector(".visually-hidden").textContent = `, ${banner.action_text || "Open link"}`;
    root.append(body);

    const dismiss = () => {
        rememberDismissal(banner);
        root.classList.add("leaving");
        setTimeout(() => root.remove(), matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 300);
    };
    if (hasAction) {
        body.addEventListener("click", () => {
            const url = safeActionURL(banner.action_url);
            if (url) window.open(url, "_blank", "noopener");
            // Like iOS, following (or failing to follow) the link dismisses it.
            dismiss();
        });
    }
    if (dismissible) {
        const close = document.createElement("button");
        close.type = "button";
        close.className = "app-banner-close";
        close.setAttribute("aria-label", "Dismiss");
        close.innerHTML = uiIcon("close-circle-filled");
        close.addEventListener("click", dismiss);
        root.append(close);
    }
    document.body.append(root);
}
