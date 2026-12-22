import { clearRuntimeStyles, setRuntimeStyles } from "../runtime-style.js";

// Six7Shared.AppThemePalette sRGB tokens. Light then dark, in the order
// accent, own bubble, link. All the button fills take black ink.
const presets = {
    valid: "ffb15e 003f42 007aff ffb15e 0a6166 73b5ff",
    orange: "ff772d 8c3700 993d00 ff772d 803100 ffa47a",
    red: "f4514f a30018 b2001b f65351 940014 ffa098",
    pink: "f986b8 8f255b 992f63 f986b8 861a53 ff99c3",
    purple: "bb8aef 693996 7241a0 bb8aef 612f8d d1a8ff",
    indigo: "8995f4 4449a1 4c52ab 8995f4 3d4097 adb8ff",
    blue: "65a7fa 0c54a0 195daa 65a7fa 004b96 91c1ff",
    sky: "68ccf5 005e7b 006787 68ccf5 005570 68ccf5",
    mint: "5fe4d0 006459 006d61 5fe4d0 005a50 50d7c3",
    green: "5fd37f 00672c 007131 5fd37f 005e28 66da85",
    gold: "f7cd3a 685300 725b00 f7cd3a 5e4b00 e3b916",
    graphite: "bec5cc 50565c 595e64 bec5cc 484e54 b8bec5",
};
// Native custom hue sampled every 15 degrees, interpolated between stops.
const hues = [
    "ff8fb4 922452 9c2e5a ff8fb4 88194a ff9bba",
    "ff939c 962339 a02d41 ff939c 8c1832 ff9ea6",
    "ff9686 97271b a13124 ff9686 8d1c11 ffa191",
    "ff996a 8c3700 993d00 ff996a 803100 ffa47a",
    "fc9e47 7f4400 8a4b00 fc9e47 733e00 ffa658",
    "efa831 744c00 7e5400 efa831 694500 f5ae39",
    "ddb227 695200 735a00 ddb227 5f4a00 e3b831",
    "c6bc33 5e5800 676000 c6bc33 554f00 ccc23b",
    "abc54b 4e5d00 566600 abc54b 465400 b2cb52",
    "8ccc66 316400 376e00 8ccc66 2c5b00 92d36c",
    "67d283 00672c 007131 67d283 005e28 6ed889",
    "37d59f 006548 006f4f 37d59f 005c41 41dca5",
    "00d4bb 006457 006d5f 00d4bb 005a4f 00dbc1",
    "00d1d2 006262 006c6c 00d1d2 005959 00d8d9",
    "00cee7 00616d 006a77 00cee7 005763 00d5ef",
    "00cafe 005f79 006884 00cafe 00566e 3fcfff",
    "64c1ff 005b88 006495 64c1ff 00537c 76c7ff",
    "85baff 0053a5 0e5caf 85baff 004b96 91c1ff",
    "9cb4ff 364ba7 3e54b1 9cb4ff 2f429d a4bbff",
    "b0adff 5043a3 584cad b0adff 483a9a b6b4ff",
    "c4a3ff 643b9a 6c44a4 c4a3ff 5b3291 c9acff",
    "db98f9 73348d 7c3d96 db98f9 6b2b84 e29fff",
    "ec92e5 802d7c 8a3785 ec92e5 772473 f398eb",
    "fa8ecd 8b2868 943171 fa8ecd 811e5f ff96d3",
];
const fonts = ["valid", "neutral", "rounded", "serif", "mono"];
const fontKey = "valid:app-font";
const root = document.documentElement;
const title = id => id[0].toUpperCase() + id.slice(1);
const tile = (type, id, preview) => `<button type="button" data-app-${type}="${id}" aria-label="${title(id)} ${type}" aria-pressed="false">${preview}<span>${title(id)}</span></button>`;

function custom(hue) {
    const index = Math.floor(hue / 15);
    return hues[index].split(" ").map((hex, i) => {
        const to = hues[(index + 1) % hues.length].split(" ")[i];
        return hex.replace(/../g, (pair, at) => Math.round(
            parseInt(pair, 16) * (1 - (hue % 15) / 15) + parseInt(to.slice(at, at + 2), 16) * (hue % 15) / 15
        ).toString(16).padStart(2, "0"));
    });
}

function readColor(choice) {
    if (choice?.v !== 1) return null;
    if (typeof choice.preset === "string" && Object.hasOwn(presets, choice.preset) && choice.preset !== "valid") return { v: 1, preset: choice.preset };
    if (Number.isFinite(choice.hue) && choice.hue >= 0 && choice.hue < 360) return { v: 1, hue: choice.hue };
    return null;
}

let cleanup;
export function reset() {
    cleanup?.();
    cleanup = null;
}

export function start(api, owner) {
    reset();
    const controller = new AbortController();
    const { signal } = controller;
    const current = () => !signal.aborted && api.user?.id === owner;
    const block = document.createElement("div");
    block.className = "app-look";
    block.innerHTML = `<h3><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a9 9 0 1 0 0 18c3 0 4-2 2-4s0-4 2-4h2c6 0 3-10-6-10Z"/><g fill="currentColor" stroke="none"><circle cx="7" cy="13" r="1.5"/><circle cx="9" cy="8" r="1.5"/><circle cx="15" cy="8" r="1.5"/></g></svg>App color</h3>
        <div class="color-options" role="group" aria-label="App color">${[...Object.keys(presets),"custom"].map(id => tile("color", id, '<i aria-hidden="true"></i>')).join("")}</div>
        <label hidden>Hue<input type="range" min="0" max="359" value="200"></label>
        <p>Buttons, links and your chat bubbles.</p>
        <p role="status" hidden></p>
        <h3><span aria-hidden="true">Aa</span>Font</h3>
        <div class="font-options" role="group" aria-label="Font">${fonts.map(id => tile("font", id, '<b aria-hidden="true">Aa</b>')).join("")}</div>
        <p>Text on photos and videos stays the same.</p>`;
    document.getElementById("appearanceHint").after(block);
    const slider = block.querySelector("input");
    const status = block.querySelector("[role=status]");
    const swatches = block.querySelectorAll("[data-app-color]");
    for (const button of swatches) {
        const tokens = presets[button.dataset.appColor];
        if (tokens) setRuntimeStyles(button.querySelector("i"), { background: "#" + tokens.slice(0, 6) });
    }

    function font(name) {
        root.dataset.appFont = fonts.includes(name) ? name : "valid";
        for (const item of block.querySelectorAll("[data-app-font]")) {
            item.setAttribute("aria-pressed", String(item.dataset.appFont === root.dataset.appFont));
        }
    }
    function loadFont() {
        try { font(localStorage.getItem(fontKey)); } catch { font("valid"); }
    }
    loadFont();
    window.ValidPreferences?.showHapticControl?.(true);
    window.addEventListener("storage", event => {
        if (!event.key || event.key === fontKey) loadFont();
    }, { signal });

    let selected = null;
    let changed = false;
    let pending;
    let saving = false;
    const keys = ["--peach", "--app-bubble", "--app-link"];
    function render(choice) {
        selected = choice;
        const dark = root.dataset.theme === "dark";
        const id = choice ? choice.preset || "custom" : "valid";
        for (const button of swatches) button.setAttribute("aria-pressed", String(button.dataset.appColor === id));
        slider.parentElement.hidden = id !== "custom";
        if (!choice) return clearRuntimeStyles(root, ...keys);
        if (id === "custom") slider.value = choice.hue;
        const colors = id === "custom" ? custom(choice.hue) : presets[id].split(" ");
        setRuntimeStyles(root, Object.fromEntries(keys.map((key, i) => [key, "#" + colors[(dark ? 3 : 0) + i]])));
    }
    const observer = new MutationObserver(() => render(selected));
    observer.observe(root, { attributes: true, attributeFilter: ["data-theme"] });
    render(null);
    // Serialize PUTs so the last tap wins even on a slow connection.
    async function save(choice) {
        changed = true;
        pending = choice;
        render(choice);
        if (saving) return;
        saving = true;
        while (current() && pending !== undefined) {
            const value = pending;
            pending = undefined;
            status.hidden = true;
            try {
                await api.saveAppTheme(owner, value);
            } catch {
                if (current() && pending === undefined) {
                    status.textContent = "Couldn’t sync this color. Tap it to try again.";
                    status.hidden = false;
                }
            }
        }
        saving = false;
    }
    block.addEventListener("click", event => {
        const button = event.target.closest("button");
        if (!button || !current()) return;
        const {appFont, appColor} = button.dataset;
        if (appFont) {
            font(appFont);
            try { localStorage.setItem(fontKey, appFont); } catch { /* Private browsing */ }
        } else if (appColor) {
            void save(appColor === "valid" ? null : appColor === "custom" ? {v: 1, hue: Number(slider.value)} : {v: 1, preset: appColor});
        }
    }, {signal});
    slider.addEventListener("input", () => {
        changed = true;
        render({v: 1, hue: Number(slider.value)});
    }, {signal});
    slider.addEventListener("change", () => void save(selected), {signal});
    cleanup = () => {
        controller.abort();
        window.ValidPreferences?.showHapticControl?.(false);
        observer.disconnect();
        clearRuntimeStyles(root, ...keys);
        delete root.dataset.appFont;
        block.remove();
    };
    void api.getAppTheme(owner).then(data => {
        if (current() && !changed) render(readColor(data?.app_theme));
    }).catch(() => { /* Older servers keep Valid's colors. */ });
}
