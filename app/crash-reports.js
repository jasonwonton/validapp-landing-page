// Crash reports: a script error, a promise nobody handled, or one of the app's
// own script or style files that didn't load. A report holds the error's type
// (from the list below), our file with line and column, the screen and the
// browser's family. Never the error's message, a web address or anything a
// person typed or saw. At most five per visit, each kind and place once.
//
// The build puts this at the top of the app's first script (bundle-app.mjs), so
// the app's own code failing to arrive is reported too. The home page and the
// Smartest School pages load it as a small file of its own, deferred, with their
// name in data-page. They have no settings to wait for, and keep no number.
(() => {
    const MAX_REPORTS = 5, MAX_LOOKED_AT = 100, HOLD_MS = 10_000;
    const TYPES = new Set(('Error TypeError ReferenceError RangeError SyntaxError URIError EvalError AggregateError NotAllowedError NotFoundError '
        + 'NotSupportedError InvalidStateError InvalidAccessError InvalidCharacterError HierarchyRequestError QuotaExceededError SecurityError '
        + 'DataCloneError DataError TransactionInactiveError ConstraintError VersionError UnknownError NetworkError TimeoutError EncodingError '
        + 'NotReadableError OperationError OverconstrainedError IngestFailedError').split(' '));
    const SCREENS = new Set(['feed', 'play', 'chats', 'profile', 'signed_out', 'starting']);
    const page = document.currentScript?.dataset.page;
    const release = page || document.currentScript?.src.match(/\/_static\/([0-9a-f]{8,40})\//)?.[1] || 'source';
    const seen = new Set();
    let waiting = [], lookedAt = 0, holding = !page, started = false, dropped = [], getScreen = null;

    /** The file name of one of our own files, or null for anyone else's (an extension's, an in-app browser's). Ad blockers stop public-analytics.js on purpose. */
    function ownFile(address) {
        const url = new URL(address, location.href);
        return url.origin === location.origin && !url.pathname.endsWith('/public-analytics.js') ? url.pathname.match(/^\/(?:app|quiz|assets)\/(?:.*\/)?([\w.-]{1,80}\.(?:js|css))$/)?.[1] || null : null;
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
        // api.js names its errors; the quiz only gives them the answer's status.
        if (error?.name === 'APIError' || error?.status >= 400) return error.status >= 500 ? 'api_5xx' : error.status >= 400 ? 'api_4xx' : 'api_no_answer';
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
        if (page) return made();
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
            // The build writes the release's version over 'web-unknown' in the other pages' copy.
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
        waiting.push({ event, stage, type, place, screen: page || (SCREENS.has(screen) ? screen : 'other'), at: new Date().toISOString() });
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
    // This file is deferred on the other pages, so a stylesheet may have failed before it was listening.
    if (page) addEventListener('load', guarded(() => {
        for (const link of document.querySelectorAll('link[rel="stylesheet"]')) {
            const file = navigator.onLine !== false && ownFile(link.href);
            // One that failed is empty, or refuses to be read as if it were someone else's.
            let rules = 0;
            try { rules = link.sheet.cssRules.length; } catch { /* It failed. */ }
            if (file && !rules) report('web.file_failed', 'file', 'style_not_loaded', file);
        }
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
