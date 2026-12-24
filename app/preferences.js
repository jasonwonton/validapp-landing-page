// Crash reports: a script error, a promise nobody handled, or one of the app's
// own script or style files that didn't load. First in the first script, so the
// app's code failing to arrive is reported too. A report holds the error's type
// (from the list below), our file with line and column, the screen and the
// browser's family. Never the error's message, a web address or anything a
// person typed or saw. At most five per visit, each kind and place once.
(() => {
    const MAX_REPORTS = 5, MAX_LOOKED_AT = 100, HOLD_MS = 10_000;
    const TYPES = new Set(('Error TypeError ReferenceError RangeError SyntaxError URIError EvalError AggregateError NotAllowedError NotFoundError '
        + 'NotSupportedError InvalidStateError InvalidAccessError InvalidCharacterError HierarchyRequestError QuotaExceededError SecurityError '
        + 'DataCloneError DataError TransactionInactiveError ConstraintError VersionError UnknownError NetworkError TimeoutError EncodingError '
        + 'NotReadableError OperationError OverconstrainedError IngestFailedError').split(' '));
    const SCREENS = new Set(['feed', 'play', 'chats', 'profile', 'signed_out', 'starting']);
    const release = document.currentScript?.src.match(/\/_static\/([0-9a-f]{8,40})\//)?.[1] || 'source';
    const seen = new Set();
    let waiting = [], lookedAt = 0, holding = true, started = false, dropped = [], getScreen = null;

    /** The file name of one of the app's own files, or null for anyone else's (an extension's, an in-app browser's). */
    function ownFile(address) {
        const url = new URL(address, location.href);
        return url.origin === location.origin && url.pathname.startsWith('/app/') ? url.pathname.match(/\/([\w.-]{1,80}\.(?:js|css))$/)?.[1] || null : null;
    }
    /** Where our own code was, "file.js:line:column"; null when only other people's code was running, '' when nothing says. */
    function ownPlace(error) {
        const stack = typeof error?.stack === 'string' ? error.stack.slice(0, 6000) : '';
        // Chrome puts the message above the frames; only the frames are read.
        const frames = stack.split('\n').filter(line => /^\s*at |@/.test(line)).flatMap(line => [...line.matchAll(/((?:[a-z-]+):\/\/[^\s()]+?):(\d+):(\d+)/g)]);
        for (const [, address, line, column] of frames) {
            const file = ownFile(address);
            if (file) return `${file}:${line}:${column}`;
        }
        return frames.length ? null : '';
    }
    function typeOf(error) {
        // The message is only compared here, never sent: a screen's code, or an answer, that didn't arrive.
        if (/dynamically imported module|importing a module script failed/i.test(error?.message || '')) return 'code_not_loaded';
        if (error?.name === 'TypeError' && /^(failed to fetch|load failed|networkerror when|the network connection was lost)/i.test(error.message)) return 'request_failed';
        if (error?.name === 'APIError') return error.status >= 500 ? 'api_5xx' : error.status >= 400 ? 'api_4xx' : 'api_no_answer';
        if (TYPES.has(error?.name)) return error.name;
        return error instanceof Error ? 'other' : 'not_an_error';
    }
    function browser() {
        const ua = navigator.userAgent;
        if (/SamsungBrowser/.test(ua)) return 'samsung';
        if (/Firefox|FxiOS/.test(ua)) return 'firefox';
        if (/Edg(e|A|iOS)?\//.test(ua)) return 'edge';
        if (/Chrome|CriOS/.test(ua)) return 'chrome';
        return /Safari/.test(ua) ? 'safari' : /iPhone|iPad/.test(ua) ? 'ios_in_app' : 'other';
    }
    // The random number performance.js already keeps for this browser: it says how many browsers saw an error, not whose.
    function browserNumber() {
        const key = 'valid:pwa:performance-instance';
        const made = () => [...crypto.getRandomValues(new Uint8Array(32))].map(value => value.toString(16).padStart(2, '0')).join('');
        try {
            const kept = localStorage.getItem(key);
            if (/^[a-f0-9]{64}$/.test(kept || '')) return kept;
            const number = made();
            localStorage.setItem(key, number);
            return number;
        } catch { return made(); }
    }
    const off = event => dropped.some(name => name === event || (name.endsWith('*') && event.startsWith(name.slice(0, -1))));

    function send() {
        const reports = waiting;
        waiting = [];
        for (const { event, stage, type, place, screen, at } of reports) {
            if (off(event)) continue;
            const version = document.querySelector('meta[name="valid-app-version"]')?.content || 'web-unknown';
            fetch('/api/v1/client-logs', {
                method: 'POST', keepalive: true, credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    id: crypto.randomUUID(), event, severity: 'error', message: 'Web app error.', occurred_at: at, breadcrumbs: [],
                    context: {
                        app_version: version, build_number: version.match(/\d+/)?.[0] || '0', bundle_id: `web.${release}`, client_instance_id: browserNumber(),
                        distribution_channel: 'web_pwa', environment: location.hostname === 'validapp.lol' ? 'production' : 'staging',
                        flow: 'web_errors', stage, error_code: type, underlying_error_code: place, route: screen, device_model: browser(),
                    },
                }),
            }).catch(() => null);
        }
    }
    function letGo() { holding = false; send(); }
    function report(event, stage, type, place) {
        const key = `${event} ${type} ${place}`;
        if (seen.has(key) || seen.size >= MAX_REPORTS) return;
        seen.add(key);
        const screen = getScreen ? getScreen() : 'starting';
        waiting.push({ event, stage, type, place, screen: SCREENS.has(screen) ? screen : 'other', at: new Date().toISOString() });
        if (!holding) return send();
        // The app says whether reports are switched off once it has its settings; without the app, they go after ten seconds.
        if (started) return;
        started = true;
        setTimeout(letGo, HOLD_MS);
        addEventListener('pagehide', letGo);
    }
    // Nothing here may cause an error of its own, or keep working through a loop of them.
    const guarded = look => event => {
        if (seen.size >= MAX_REPORTS || ++lookedAt > MAX_LOOKED_AT) return;
        try { look(event); } catch { /* The visit matters more than its report. */ }
    };
    if (!['validapp.lol', 'staging.validapp.lol'].includes(location.hostname)) return;
    addEventListener('error', guarded(event => {
        const element = event.target;
        if (element instanceof HTMLScriptElement || (element instanceof HTMLLinkElement && element.relList.contains('stylesheet'))) {
            const file = navigator.onLine !== false && ownFile(element.src || element.href);
            if (file) report('web.file_failed', 'file', element instanceof HTMLScriptElement ? 'script_not_loaded' : 'style_not_loaded', file);
        } else if (event instanceof ErrorEvent) {
            const file = event.filename && ownFile(event.filename);
            if (file) report('web.script_error', 'script', event.error ? typeOf(event.error) : 'other', `${file}:${event.lineno}:${event.colno}`);
        }
    }), true);
    addEventListener('unhandledrejection', guarded(event => {
        const type = typeOf(event.reason);
        // Chrome and Firefox name the file that didn't arrive; Safari only says where it was asked for.
        const missing = type === 'code_not_loaded' && event.reason.message.match(/https?:\/\/[^\s'"]+/)?.[0];
        const place = (missing && ownFile(missing)) || ownPlace(event.reason);
        // Stopped on purpose, no connection, or code that isn't ours.
        if (event.reason?.name === 'AbortError' || place === null || (navigator.onLine === false && /^(code_not_loaded|request_failed|api_no_answer)$/.test(type))) return;
        report('web.promise_failed', 'promise', type, place || 'unknown');
    }));
    window.ValidCrashReports = {
        /** app.js: which screen is open. */
        screen(get) { getScreen = get; },
        /** app.js: the server's settings, which can switch these reports off. */
        settings(config) {
            dropped = config?.enable_client_diagnostics === false ? ['*'] : Array.isArray(config?.client_diagnostics_dropped_events) ? config.client_diagnostics_dropped_events.map(String) : [];
            letGo();
        },
    };
})();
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
            const button = event.target.closest?.('button');
            // One light tick per real tap. Handlers that call a stronger kind run first
            // (target before document), so the throttle drops this duplicate.
            // Gesture surfaces and asynchronous sends give feedback on the actual outcome.
            if (!event.isTrusted || !button || ['testHaptics', 'hapticsToggle'].includes(button.id)) return;
            if (button.dataset.haptic !== 'manual') haptic(button.dataset.haptic === 'selection' ? 'selection' : 'light');
        });
    }, { once: true });
    window.ValidPreferences = Object.freeze({ haptic, showHapticControl(show) { showSwitchControl = show; renderHaptics(); }, hapticsSupported: supported, HAPTIC_KINDS: Object.freeze(Object.keys(KINDS)) });
})();
