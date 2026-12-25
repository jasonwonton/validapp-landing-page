// Ask who is signed in while the app's scripts still download: api.js
// (restoreSession) uses this answer once, and asks again itself if it failed.
// Never while a sign-out waits to finish (auth-guard.js), in demo mode or in a
// parent's view.
(() => {
    try {
        if (location.pathname !== '/app/' || new URLSearchParams(location.search).has('demo') || typeof AbortSignal.timeout !== 'function') return;
        if (localStorage.getItem('valid:signing-out') || document.cookie.split(/; */).includes('valid_signing_out=1') || sessionStorage['valid:parent']) return;
        const version = document.querySelector('meta[name="valid-app-version"]')?.content;
        const answer = fetch('/api/v1/auth/session', {
            credentials: 'include', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(7000),
            headers: { Accept: 'application/json', ...(version ? { 'X-Client-Version': version } : {}) },
        });
        answer.catch(() => null);
        window.ValidEarlySession = { answer, at: performance.now() };
        // Another tab signs out meanwhile: this answer may name the account that just left.
        addEventListener('storage', event => { if (event.key === 'valid:signing-out') window.ValidEarlySession = null; });
    } catch { /* The app asks for itself. */ }
})();
// Run before styles paint. These two bounded device preferences contain no account data.
(() => {
    const themeKey = 'valid:appearance', hapticsKey = 'valid:haptics';
    const system = matchMedia('(prefers-color-scheme: dark)');
    const read = key => { try { return localStorage.getItem(key); } catch { return null; } };
    const save = (key, value) => { try { localStorage.setItem(key, value); } catch { /* Session-only when storage is unavailable. */ } };
    let theme = ['light', 'dark'].includes(read(themeKey)) ? read(themeKey) : 'system';
    let haptics = read(hapticsKey) !== 'off', lastPulse = -Infinity, iosSwitch = null, pendingTick, showSwitchControl = false;
    // Android Chrome: navigator.vibrate. iPhone Safari (17.4+) has no vibrate,
    // but toggling a native <input type="checkbox" switch> during a user gesture
    // plays the system selection haptic, so a hidden switch stands in for it.
    const vibrates = () => /Android/i.test(navigator.userAgent) && typeof navigator.vibrate === 'function';
    const appleTouch = () => /iPhone|iPad|iPod/i.test(navigator.userAgent) || (/Macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
    const switchHaptics = () => !vibrates() && appleTouch() && typeof HTMLInputElement !== 'undefined' && 'switch' in HTMLInputElement.prototype;
    const supported = () => vibrates() || switchHaptics();
    // Android patterns stay short (perceptible, never buzzy); iOS toggles are 1–2 system ticks.
    const KINDS = {
        selection: { pattern: 15, toggles: [0] },
        light: { pattern: 15, toggles: [0] },
        medium: { pattern: 22, toggles: [0] },
        heavy: { pattern: 25, toggles: [0, 45] },
        success: { pattern: [16, 60, 24], toggles: [0, 90] },
        warning: { pattern: [24, 80, 24], toggles: [0, 120] },
        error: { pattern: [30, 50, 30], toggles: [0, 60] },
    };
    function toggleSwitch() {
        if (!iosSwitch?.isConnected) {
            iosSwitch = document.createElement('label');
            iosSwitch.hidden = true;
            iosSwitch.setAttribute('aria-hidden', 'true');
            const input = document.createElement('input');
            input.type = 'checkbox';
            input.tabIndex = -1;
            input.setAttribute('switch', '');
            iosSwitch.append(input);
            // The simulated clicks must never reach app listeners (outside-click menus, the tap haptic below).
            for (const type of ['click', 'input', 'change']) iosSwitch.addEventListener(type, event => event.stopPropagation());
            (document.head || document.documentElement).append(iosSwitch);
        }
        iosSwitch.click();
    }
    function haptic(kind = 'light') {
        if (!haptics || !supported() || document.hidden || navigator.userActivation?.hasBeenActive === false) return false;
        const now = performance.now();
        if (now - lastPulse < 80) return false;
        clearTimeout(pendingTick);
        lastPulse = now;
        const preset = typeof kind === 'string' ? (KINDS[kind] || KINDS.light) : { pattern: kind, toggles: [0] };
        if (!vibrates()) {
            try {
                toggleSwitch();
                if (preset.toggles[1]) pendingTick = setTimeout(() => {
                    if (haptics && !document.hidden) toggleSwitch();
                }, preset.toggles[1]);
                return true;
            } catch { return false; }
        }
        const bounded = (Array.isArray(preset.pattern) ? preset.pattern.slice(0, 3) : [preset.pattern]).map(value => Math.min(40, Math.max(0, Number(value) || 0)));
        try { return navigator.vibrate(bounded); } catch { return false; }
    }
    function applyTheme() {
        const resolved = theme === 'system' ? (system.matches ? 'dark' : 'light') : theme;
        document.documentElement.dataset.theme = resolved;
        document.documentElement.dataset.appearance = theme;
        document.querySelectorAll('meta[name="theme-color"]').forEach(meta => {
            meta.removeAttribute('media');
            meta.content = resolved === 'dark' ? '#07181a' : '#ccf7f4';
        });
        document.querySelectorAll('button[data-appearance]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.appearance === theme)));
        const hint = document.getElementById('appearanceHint');
        if (hint) hint.textContent = theme === 'system' ? 'Matches your device and changes automatically.' : 'This choice stays on until you change it.';
    }
    function renderHaptics() {
        const visible = vibrates() || (showSwitchControl && switchHaptics());
        for (const id of ['hapticsToggle', 'testHaptics', 'hapticsStatus']) document.getElementById(id).hidden = !visible;
        document.getElementById('hapticsStatus').textContent = '';
        const toggle = document.getElementById('hapticsToggle');
        toggle.disabled = !supported();
        toggle.setAttribute('aria-checked', String(supported() && haptics));
        document.getElementById('hapticsHint').textContent = switchHaptics()
            ? 'Light taps when supported. Your device settings may silence them.'
            : supported()
            ? 'Short tap feedback on this device. Phone settings may suppress vibration.'
            : 'Vibration is unavailable in this browser. Visual feedback stays enabled.';
        const test = document.getElementById('testHaptics');
        test.textContent = switchHaptics() ? 'Test haptics' : 'Test vibration';
        test.disabled = !supported() || !haptics;
    }
    applyTheme();
    system.addEventListener('change', applyTheme);
    window.addEventListener('storage', event => {
        if (event.key === themeKey || event.key === null) { theme = ['light', 'dark'].includes(read(themeKey)) ? read(themeKey) : 'system'; applyTheme(); }
        if (event.key === hapticsKey || event.key === null) { haptics = read(hapticsKey) !== 'off'; if (document.getElementById('hapticsToggle')) renderHaptics(); }
    });
    document.addEventListener('DOMContentLoaded', () => {
        applyTheme(); renderHaptics();
        document.querySelectorAll('button[data-appearance]').forEach(button => button.addEventListener('click', () => {
            theme = button.dataset.appearance; save(themeKey, theme); applyTheme();
        }));
        document.getElementById('hapticsToggle').addEventListener('click', () => {
            haptics = !haptics; save(hapticsKey, haptics ? 'on' : 'off'); renderHaptics();
            if (!haptics) { clearTimeout(pendingTick); try { navigator.vibrate?.(0); } catch {} }
        });
        document.getElementById('testHaptics').addEventListener('click', () => {
            lastPulse = -Infinity;
            const accepted = haptic('success');
            document.getElementById('hapticsStatus').textContent = accepted && switchHaptics()
                ? 'Tap requested. If you felt nothing, check System Haptics in Settings.'
                : accepted
                ? 'Vibration requested. If you felt nothing, check your phone’s vibration settings.'
                : 'This browser did not accept the vibration request.';
        });
        document.addEventListener('click', event => {
            const button = event.target.closest?.('button, [data-haptic]');
            // One light tick per real tap. Handlers that call a stronger kind run first
            // (target before document), so the throttle drops this duplicate.
            // Gesture surfaces and asynchronous sends give feedback on the actual outcome.
            // `data-haptic` names another kind (a stronger one, or none), and gives a link or row its tick.
            if (!event.isTrusted || !button || ['testHaptics', 'hapticsToggle'].includes(button.id)) return;
            if (button.dataset.haptic !== 'manual') haptic(button.dataset.haptic);
        });
    }, { once: true });
    window.ValidPreferences = Object.freeze({ haptic, showHapticControl(show) { showSwitchControl = show; renderHaptics(); }, hapticsSupported: supported, HAPTIC_KINDS: Object.freeze(Object.keys(KINDS)) });
})();
