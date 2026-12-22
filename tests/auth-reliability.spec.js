import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

async function mount(page, { host = 'validapp.lol', capabilities = true, ua = '' } = {}) {
    await page.route(`https://${host}/**`, async route => {
        const path = new URL(route.request().url()).pathname;
        if (['/app/auth-route-recovery.js', '/app/auth-reliability.js', '/app/auth-diagnostics.js', '/app/passkeys.js', '/app/api.js', '/app/installation-id.js', '/app/session-recovery.js', '/app/server-clock.js', '/app/user-message.js', '/app/safety/report-model.js'].includes(path)) return route.fulfill({ contentType: 'text/javascript', body: await readFile(new URL(`../${path.slice(1)}`, import.meta.url), 'utf8') });
        if (path === '/api/v1/client-logs') return route.fulfill({ status: 201, json: {} });
        return route.fulfill({ contentType: 'text/html', body: '<meta name="valid-app-version" content="web-v82"><title>Auth fixture</title>' });
    });
    // Related-origin SecurityErrors probe the RP's document; tests override this to simulate a blocked network.
    await page.route('https://six7.lol/.well-known/webauthn', route => route.fulfill({ contentType: 'application/json', json: { origins: ['https://validapp.lol'] } }));
    await page.goto(`https://${host}/app/?phone=must-not-leak&token=private`);
    await page.evaluate(({ capabilities, ua }) => {
        if (ua) Object.defineProperty(navigator, 'userAgent', { value: ua, configurable: true });
        Object.defineProperty(window, 'PublicKeyCredential', { value: class {
            static async getClientCapabilities() { return { relatedOrigins: capabilities }; }
        }, configurable: true });
        Object.defineProperty(navigator, 'credentials', { value: { create: async () => {}, get: async () => {} }, configurable: true });
    }, { capabilities, ua });
}

test('staging signup opt-in can be cancelled and never silently enables real account creation', async ({ page }) => {
    await mount(page, { host: 'staging.validapp.lol' });
    let calls = 0;
    await page.route('**/preview/signup-enable', route => { calls++; return route.fulfill({ status: 200, json: {} }); });
    page.once('dialog', dialog => dialog.dismiss());
    expect(await page.evaluate(async () => (await import('/app/auth-reliability.js')).enablePreviewSignup())).toBe(false);
    expect(calls).toBe(0);
    page.once('dialog', dialog => { expect(dialog.message()).toContain('real account'); return dialog.accept(); });
    expect(await page.evaluate(async () => (await import('/app/auth-reliability.js')).enablePreviewSignup())).toBe(true);
    expect(calls).toBe(1);
});

test('HTTP signup rejection records a normalized reason and request ID without raw body data', async ({ page }) => {
    await mount(page, { host: 'staging.validapp.lol' });
    const reports = [];
    page.on('request', request => { if (request.url().endsWith('/client-logs')) reports.push(request.postDataJSON()); });
    await page.route('**/api/v1/auth/passkey/signup/complete', route => route.fulfill({ status: 400,
        headers: { 'x-request-id': 'abcdef123456' }, json: { detail: 'Phone number is not verified.', private: '4155550123' } }));
    const result = await page.evaluate(async () => {
        const { ValidAPI } = await import('/app/api.js');
        try { await new ValidAPI().request('/auth/passkey/signup/complete', { method: 'POST', body: '{}' }); }
        catch (error) { return { code: error.code, stage: error.stage, status: error.status }; }
    });
    expect(result).toEqual({ code: 'phone_not_verified', stage: 'signup_complete', status: 400 });
    await expect.poll(() => reports.length).toBe(1);
    expect(reports[0].context.server_request_id).toBe('abcdef123456');
    expect(JSON.stringify(reports)).not.toContain('4155550123');
});

test('signup network diagnostics identify the step without retrying SMS or exposing the phone', async ({ page }) => {
    await mount(page);
    const reports = [];
    page.on('request', request => { if (request.url().endsWith('/client-logs')) reports.push(request.postDataJSON()); });
    let attempts = 0;
    await page.route('**/api/v1/auth/phone/request/web', route => { attempts++; return route.abort('failed'); });
    const result = await page.evaluate(async () => {
        const { ValidAPI } = await import('/app/api.js');
        try { await new ValidAPI().request('/auth/phone/request/web', { method: 'POST', body: JSON.stringify({ phone_number: '4155550123', turnstile_token: 'private-token' }) }); }
        catch (error) { return { status: error.status, code: error.code, stage: error.stage }; }
    });
    expect(result).toEqual({ status: 0, code: 'network_failure', stage: 'phone_request' });
    expect(attempts).toBe(1);
    await expect.poll(() => reports.length).toBe(1);
    expect(reports[0].context.stage).toBe('phone_request');
    expect(JSON.stringify(reports)).not.toMatch(/4155550123|private-token/);
});

test('missing diagnostic browser APIs cannot interrupt authentication recovery', async ({ page }) => {
    await mount(page);
    expect(await page.evaluate(async () => {
        Object.defineProperty(crypto, 'randomUUID', { value: undefined });
        (await import('/app/auth-reliability.js')).reportAuthFailure({ code: 'passkeys_unavailable' });
        return true;
    })).toBe(true);
});

test('cross-domain capability failure is caught before issuing a challenge', async ({ page }) => {
    await mount(page, { capabilities: false });
    const result = await page.evaluate(async () => {
        const { createSignupPasskey } = await import('/app/passkeys.js');
        let calls = 0;
        try { await createSignupPasskey({ getWebSignupChallenge: async () => { calls++; } }, 'private_name'); }
        catch (error) { return { calls, code: error.code }; }
    });
    expect(result).toEqual({ calls: 0, code: 'related_origins_unavailable' });
});

test('a browser without WebAuthn is rejected before requesting a signup challenge', async ({ page }) => {
    await mount(page);
    const result = await page.evaluate(async () => {
        Object.defineProperty(window, 'PublicKeyCredential', { configurable: true, value: undefined });
        const { createSignupPasskey } = await import('/app/passkeys.js');
        let calls = 0;
        try { await createSignupPasskey({ getWebSignupChallenge: async () => { calls++; } }, 'private_name'); }
        catch (error) { return { calls, code: error.code }; }
    });
    expect(result).toEqual({ calls: 0, code: 'passkeys_unavailable' });
});

test('RP-native domains work without related-origin support', async ({ page }) => {
    await mount(page, { host: 'six7.lol', capabilities: false });
    expect(await page.evaluate(async () => { await (await import('/app/auth-reliability.js')).checkPasskeyEnvironment(); return true; })).toBe(true);
});

test('Android embedded browser is detected and Chrome handoff carries no signup secrets', async ({ page }) => {
    await mount(page, { ua: 'Mozilla/5.0 (Linux; Android 13; Pixel Build/test; wv) Chrome/110 Mobile Instagram' });
    const result = await page.evaluate(async () => {
        const { checkPasskeyEnvironment, authBrowserURL } = await import('/app/auth-reliability.js');
        try { await checkPasskeyEnvironment(); }
        catch (error) { return { code: error.code, url: authBrowserURL({ signup: true }) }; }
    });
    expect(result.code).toBe('embedded_browser');
    expect(result.url).toContain('intent://validapp.lol/app/?signup=1');
    expect(result.url).toContain('package=com.android.chrome');
    expect(result.url).not.toMatch(/private|phone|token/);
});

test('challenge transport retries once, but HTTP rejection and offline never loop', async ({ page }) => {
    await mount(page);
    const result = await page.evaluate(async () => {
        const { requestAuthChallenge } = await import('/app/auth-reliability.js');
        let calls = 0;
        const success = await requestAuthChallenge(async () => { if (++calls === 1) throw { status: 0 }; return 'challenge'; }, 'signup_challenge');
        let rejected = 0, offline = 0;
        try { await requestAuthChallenge(async () => { rejected++; throw { status: 429 }; }, 'signup_challenge'); } catch (_) {}
        Object.defineProperty(navigator, 'onLine', { value: false });
        try { await requestAuthChallenge(async () => { offline++; throw { status: 0 }; }, 'signup_challenge'); } catch (_) {}
        return { calls, success, rejected, offline };
    });
    expect(result).toEqual({ calls: 2, success: 'challenge', rejected: 1, offline: 1 });
});

test('lost signup response restores only the matching session and never repeats the write', async ({ page }) => {
    await mount(page);
    const result = await page.evaluate(async () => {
        const { completeSignupSafely } = await import('/app/auth-reliability.js');
        const outcomes = [];
        for (const session of [{ user: { id: 'new-user' } }, { user: { id: 'other-user' } }, null]) {
            let writes = 0, reads = 0;
            try {
                const restored = await completeSignupSafely({ completeWebSignup: async () => { writes++; throw { status: 0 }; }, restoreSession: async () => { reads++; return session; } }, { userId: 'new-user' });
                outcomes.push({ writes, reads, userId: restored.user.id });
            } catch (error) { outcomes.push({ writes, reads, code: error.code }); }
        }
        return outcomes;
    });
    expect(result).toEqual([{ writes: 1, reads: 1, userId: 'new-user' }, { writes: 1, reads: 1, code: 'signup_result_unknown' }, { writes: 1, reads: 1, code: 'signup_result_unknown' }]);
});

test('browser SecurityError is actionable without changing RP or verification requirements', async ({ page }) => {
    await mount(page);
    const result = await page.evaluate(async () => {
        const { createSignupPasskey } = await import('/app/passkeys.js');
        let requested;
        navigator.credentials.create = async options => { requested = options.publicKey; throw new DOMException('sensitive browser error', 'SecurityError'); };
        try { await createSignupPasskey({ getWebSignupChallenge: async () => ({ challenge: 'AQID', rpId: 'six7.lol', rpName: 'Six7', userId: 'new-user', userName: 'private_name' }) }, 'private_name'); }
        catch (error) { return { code: error.code, message: error.message, rp: requested.rp.id, uv: requested.authenticatorSelection.userVerification }; }
    });
    expect(result.code).toBe('passkey_security');
    expect(result.message).toContain('updated Chrome or Safari');
    expect(result.message).not.toContain('not enabled');
    expect(result.rp).toBe('six7.lol'); expect(result.uv).toBe('required');
});

test('SecurityError on a network that blocks six7.lol says so, skips the retry and reports it', async ({ page }) => {
    await mount(page);
    await page.route('https://six7.lol/.well-known/webauthn', route => route.abort('blockedbyclient'));
    const reports = [];
    page.on('request', request => { if (request.url().endsWith('/client-logs')) reports.push(request.postDataJSON()); });
    const result = await page.evaluate(async () => {
        const { signInWithPasskey } = await import('/app/passkeys.js');
        const { reportAuthFailure } = await import('/app/auth-reliability.js');
        let ceremonies = 0;
        navigator.credentials.get = async () => { ceremonies++; throw new DOMException('domain check failed', 'SecurityError'); };
        try { await signInWithPasskey({ getPasskeyChallenge: async () => ({ challenge: 'AQID', rpId: 'six7.lol' }) }); }
        catch (error) { reportAuthFailure(error); return { ceremonies, code: error.code, context: error.passkeyContext, message: error.message }; }
    });
    expect(result).toMatchObject({ ceremonies: 1, code: 'passkey_security', context: 'webauthn.related_origin_unreachable' });
    expect(result.message).toContain('blocking six7.lol');
    await expect.poll(() => reports.length).toBe(1);
    expect(reports[0].context).toMatchObject({ error_code: 'passkey_security', stage: 'credential_get', underlying_error_code: 'webauthn.related_origin_unreachable' });
});

test('SecurityError with six7.lol reachable keeps the browser guidance', async ({ page }) => {
    await mount(page);
    const result = await page.evaluate(async () => {
        const { passkeySecurityFailure } = await import('/app/auth-reliability.js');
        const error = await passkeySecurityFailure('six7.lol', 'credential_create');
        return { context: error.passkeyContext, message: error.message };
    });
    expect(result.context).toBe('webauthn.related_origin_supported');
    expect(result.message).toContain('updated Chrome or Safari');
});

test('diagnostics are capped, deduplicated and omit personal and credential data', async ({ page }) => {
    await mount(page);
    const reports = [];
    page.on('request', request => { if (request.url().endsWith('/client-logs')) reports.push(request.postDataJSON()); });
    await page.evaluate(async () => {
        const { reportAuthFailure } = await import('/app/auth-reliability.js');
        for (const code of ['offline', 'offline', 'passkey_security', 'signup_result_unknown', 'extra_error']) {
            reportAuthFailure({ code, stage: 'signup_complete', message: 'private_name phone=1234567890 credential=secret', status: 0 });
        }
    });
    await expect.poll(() => reports.length).toBe(3);
    expect(JSON.stringify(reports)).not.toMatch(/private_name|1234567890|credential=secret|must-not-leak/);
    for (const report of reports) expect(report.context.client_instance_id).toMatch(/^[a-f0-9]{64}$/);
    expect(new Set(reports.map(report => report.context.client_instance_id)).size).toBe(1);
});

test('browser challenge reaches alternate API after primary network failure', async ({ page }) => {
    await mount(page);
    const attempted=[];
    await page.route('**/api/v1/auth/passkey/authenticate/challenge', async route => {
        const host=new URL(route.request().url()).host;attempted.push(host);
        if(host==='validapp.lol') return route.abort('failed');
        return route.fulfill({status:200,headers:{'Access-Control-Allow-Origin':'https://validapp.lol'},json:{challenge:'AQID',rpId:'six7.lol'}});
    });
    const result=await page.evaluate(async()=>{const {ValidAPI}=await import('/app/api.js');return new ValidAPI().getPasskeyChallenge();});
    expect(result.rpId).toBe('six7.lol');
    expect(attempted).toEqual(['validapp.lol','api.validappcdn.com']);
});


test('sign-in recovers browser setup once with a fresh challenge and one verification', async ({ page }) => {
    await mount(page);
    const result = await page.evaluate(async () => {
        const { signInWithPasskey } = await import('/app/passkeys.js');
        let challenges = 0, ceremonies = 0, verifications = 0;
        navigator.credentials.get = async () => {
            if (++ceremonies === 1) throw new DOMException('domain check failed', 'SecurityError');
            return { rawId: new Uint8Array([1]).buffer, response: {
                authenticatorData: new Uint8Array([2]).buffer, signature: new Uint8Array([3]).buffer,
                clientDataJSON: new Uint8Array([4]).buffer, userHandle: null,
            } };
        };
        const session = await signInWithPasskey({
            getPasskeyChallenge: async () => { challenges++; return { challenge: 'AQID', rpId: 'six7.lol' }; },
            authenticatePasskey: async () => { verifications++; return { user: { id: 'user' } }; },
        });
        return { challenges, ceremonies, verifications, user: session.user.id };
    });
    expect(result).toEqual({ challenges: 2, ceremonies: 2, verifications: 1, user: 'user' });
});

const ANDROID_CHROME = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const signupChallenge = { getWebSignupChallenge: async () => ({ challenge: 'AQID', rpId: 'six7.lol', rpName: 'Six7', userId: 'new-user', userName: 'private_name' }) };

test('a passkey sheet that ends without a passkey reports its name, how long it was up and the tap activation', async ({ page }) => {
    await mount(page, { ua: ANDROID_CHROME });
    const reports = [];
    page.on('request', request => { if (request.url().endsWith('/client-logs')) reports.push(request.postDataJSON()); });
    const result = await page.evaluate(async (api) => {
        const { createSignupPasskey } = await import('/app/passkeys.js');
        const { reportAuthFailure } = await import('/app/auth-reliability.js');
        navigator.credentials.create = () => new Promise((_resolve, reject) => setTimeout(() => reject(new DOMException('The operation either timed out or was not allowed.', 'NotAllowedError')), 150));
        try { await createSignupPasskey({ getWebSignupChallenge: async () => api }, 'private_name'); }
        catch (error) { reportAuthFailure(error); return { code: error.code, message: error.message }; }
    }, { challenge: 'AQID', rpId: 'six7.lol', rpName: 'Six7', userId: 'new-user', userName: 'private_name' });
    expect(result).toEqual({ code: 'passkey_not_completed', message: 'Passkey setup was canceled or timed out. Try again when you’re ready.' });
    await expect.poll(() => reports.length).toBe(1);
    const context = reports[0].context;
    expect(context).toMatchObject({
        stage: 'credential_create', error_code: 'passkey_not_completed', underlying_error_code: 'dom.NotAllowedError',
        display_mode: 'browser', system_version: 'chrome-131',
    });
    // page.evaluate runs as a user gesture in Chromium, so either value is real here.
    expect(context.diagnostic_type).toMatch(/^activation_(active|lost)$/);
    expect(Number(context.ms_since_appear)).toBeGreaterThanOrEqual(140);
    expect(JSON.stringify(reports)).not.toContain('private_name');
});

test('any other passkey failure is reported as that step, and the person sees the same words', async ({ page }) => {
    await mount(page, { ua: ANDROID_CHROME });
    const reports = [];
    page.on('request', request => { if (request.url().endsWith('/client-logs')) reports.push(request.postDataJSON()); });
    const result = await page.evaluate(async () => {
        const { signInWithPasskey } = await import('/app/passkeys.js');
        const { reportAuthFailure } = await import('/app/auth-reliability.js');
        navigator.credentials.get = async () => { throw new DOMException('An unknown error occurred while talking to the credential manager.', 'NotReadableError'); };
        try { await signInWithPasskey({ getPasskeyChallenge: async () => ({ challenge: 'AQID', rpId: 'six7.lol' }) }); }
        catch (error) { reportAuthFailure(error); return { dom: error instanceof DOMException, name: error.name, message: error.message }; }
    });
    expect(result).toEqual({ dom: true, name: 'NotReadableError', message: 'An unknown error occurred while talking to the credential manager.' });
    await expect.poll(() => reports.length).toBe(1);
    expect(reports[0].context).toMatchObject({ stage: 'credential_get', error_code: 'passkey_failed', underlying_error_code: 'dom.NotReadableError' });
});

test('browser version buckets carry only a major version', async ({ page }) => {
    await mount(page);
    const buckets = await page.evaluate(async () => {
        const { browserVersionBucket } = await import('/app/auth-reliability.js');
        return [
            'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.6778.81 Mobile Safari/537.36',
            'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Safari/605.1.15',
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0',
            'curl/8',
        ].map(browserVersionBucket);
    });
    expect(buckets).toEqual(['chrome-131', 'ios-18', 'safari-17', 'firefox-133', 'other']);
});

// One sign-in against a fake API that records each challenge fetch:
// true = an early (quiet) fetch, false = the tap's own.
async function signInScript(page, { answers = [], advanceMs = 0, clear = false } = {}) {
    return page.evaluate(async ({ answers, advanceMs, clear }) => {
        const realNow = Date.now.bind(Date);
        let offset = 0;
        Date.now = () => realNow() + offset;
        const { prefetchSignInChallenge, clearEarlyChallenge, signInWithPasskey } = await import('/app/passkeys.js');
        navigator.credentials.get = async () => ({ rawId: new Uint8Array([1]).buffer, response: {
            authenticatorData: new Uint8Array([2]).buffer, signature: new Uint8Array([3]).buffer, clientDataJSON: new Uint8Array([4]).buffer, userHandle: null } });
        const calls = [];
        const api = {
            getPasskeyChallenge: async (options) => {
                const answer = answers[calls.length] || 'ok';
                calls.push(options?.quietDiagnostics === true);
                if (answer === '429') throw Object.assign(new Error('Too many requests.'), { status: 429 });
                if (answer === 'network') throw Object.assign(new Error('Could not reach Valid.'), { status: 0 });
                return { challenge: 'AQID', rpId: 'six7.lol' };
            },
            authenticatePasskey: async () => ({ user: { id: '11111111-1111-1111-1111-111111111111' } }),
        };
        prefetchSignInChallenge(api);
        prefetchSignInChallenge(api);
        await new Promise((resolve) => setTimeout(resolve, 20));
        offset += advanceMs;
        if (clear) clearEarlyChallenge();
        const signedIn = await signInWithPasskey(api).then((session) => Boolean(session?.user?.id), () => false);
        return { calls, signedIn };
    }, { answers, advanceMs, clear });
}

test('an early sign-in challenge is used by the tap once', async ({ page }) => {
    await mount(page, { ua: ANDROID_CHROME });
    // Two opens of the sheet share one early fetch; the tap uses it.
    expect(await signInScript(page)).toEqual({ calls: [true], signedIn: true });
});

for (const refusal of ['429', 'network']) test(`an early sign-in challenge refused (${refusal}) is fetched again at the tap, unreported`, async ({ page }) => {
    await mount(page, { ua: ANDROID_CHROME });
    const reports = [];
    page.on('request', request => { if (request.url().endsWith('/client-logs')) reports.push(request.postDataJSON()); });
    expect(await signInScript(page, { answers: [refusal, 'ok'] })).toEqual({ calls: [true, false], signedIn: true });
    await page.waitForTimeout(200);
    expect(reports).toHaveLength(0);
});

test('an early sign-in challenge older than 3.5 minutes is not used', async ({ page }) => {
    await mount(page, { ua: ANDROID_CHROME });
    expect(await signInScript(page, { advanceMs: 211 * 1000 })).toEqual({ calls: [true, false], signedIn: true });
});

test('a cleared early sign-in challenge is not used', async ({ page }) => {
    await mount(page, { ua: ANDROID_CHROME });
    expect(await signInScript(page, { clear: true })).toEqual({ calls: [true, false], signedIn: true });
});

test('two tabs each use their own early sign-in challenge', async ({ page, context }) => {
    await mount(page, { ua: ANDROID_CHROME });
    const other = await context.newPage();
    await mount(other, { ua: ANDROID_CHROME });
    const [first, second] = await Promise.all([signInScript(page), signInScript(other)]);
    expect(first).toEqual({ calls: [true], signedIn: true });
    expect(second).toEqual({ calls: [true], signedIn: true });
});

test('an early challenge fetch that fails is not reported; the same fetch at a tap is', async ({ page }) => {
    await mount(page, { ua: ANDROID_CHROME });
    await page.route('**/api/v1/auth/passkey/authenticate/challenge', route => route.fulfill({ status: 404, json: { detail: 'Not Found' } }));
    const reports = [];
    page.on('request', request => { if (request.url().endsWith('/client-logs')) reports.push(request.postDataJSON()); });
    const statuses = await page.evaluate(async () => {
        const { ValidAPI } = await import('/app/api.js');
        const quiet = await new ValidAPI().getPasskeyChallenge({ quietDiagnostics: true }).then(() => 'ok', (error) => error.status);
        await new Promise((resolve) => setTimeout(resolve, 200));
        const loud = await new ValidAPI().getPasskeyChallenge().then(() => 'ok', (error) => error.status);
        return [quiet, loud];
    });
    expect(statuses).toEqual([404, 404]);
    await expect.poll(() => reports.length).toBe(1);
    expect(reports[0].context).toMatchObject({ stage: 'signin_challenge' });
});
