import assert from "node:assert/strict";
import test from "node:test";
import { linkifyChatText } from "../../app/chat/models.js";
import { chatTarget, renderLinkCard } from "../../app/chat/valid-link.js";

const site = "https://validapp.lol";
const uuid = "ffeeddcc-bbaa-4099-8877-665544332211";
const compact = Buffer.from(uuid.replaceAll("-", ""), "hex").toString("base64url");

test("short and descriptive post and profile links accept canonical compact and full IDs", () => {
    for (const id of [uuid.toUpperCase(), compact]) {
        for (const path of ["v", "post"]) {
            assert.deepEqual(chatTarget(`http://WWW.ValidApp.lol/${path}/${id}/?s=Abc123_-xy`),
                { kind: "post", value: uuid, shareToken: "Abc123_-xy" });
            assert.deepEqual(chatTarget(`${site}/${path}/${id}?s=short`), { kind: "post", value: uuid });
        }
        for (const path of ["u", "profile"]) {
            assert.deepEqual(chatTarget(`${site}/${path}/${id}?s=Abc123_-xy`), { kind: "profile", value: uuid });
        }
    }
    // A permissive decoder accepts nonzero padding bits as the same UUID.
    for (const id of [compact.slice(0, -1) + "R", compact + "==", compact.slice(1), uuid.replaceAll("-", ""), "not-an-id"]) {
        assert.equal(chatTarget(`${site}/v/${id}`), null);
        assert.equal(chatTarget(`${site}/profile/${id}`), null);
    }
});

test("poll and TBH use the path token only, never another destination from the query", () => {
    for (const [path, kind] of [["p", "poll"], ["poll", "poll"], ["t", "tbh"], ["tbh", "tbh"]]) {
        assert.deepEqual(chatTarget(`${site}/${path}/Ab_12-CD?post=${uuid}&s=unrelated`), { kind, value: "Ab_12-CD" });
        assert.equal(chatTarget(`${site}/${path}/short`), null);
        assert.equal(chatTarget(`${site}/${path}/${"x".repeat(65)}`), null);
    }
});

test("Ask keeps its own attribution and Add uses a normalized username and QR origin", () => {
    assert.deepEqual(chatTarget(site + "/a/AbC.dE_f?s=Ab12-_"), { kind: "ask", value: "AbC.dE_f", shareToken: "Ab12-_" });
    assert.deepEqual(chatTarget(site + "/ask/a.b.c?s=bad!"), { kind: "ask", value: "a.b.c" });
    assert.deepEqual(chatTarget(site + "/add/Maya.Chen?s=qr"), { kind: "add", value: "maya.chen", qr: true });
    assert.deepEqual(chatTarget("https://www.validapp.lol/add/Ab_C"), { kind: "add", value: "ab_c", qr: false });
    for (const path of ["/add/ab", "/add/@maya", "/add/a..b", "/ask/ab..c", "/a/xyz%2Fabc"]) {
        assert.equal(chatTarget(site + path), null);
    }
    assert.equal(chatTarget("https://www.validapp.lol/ask/AbC"), null);
});

test("leave unrelated destinations, unsafe authorities and other feature handlers alone", () => {
    for (const origin of ["https://validapp.lol.example.org", "https://evil@validapp.lol", "https://validapp.lol:123",
        "https://api.six7.lol", "https://validapp.lol.", "https://stage.validapp.lol", "ftp://validapp.lol", ""]) {
        assert.equal(chatTarget(origin + "/p/ABCDEFGH"), null);
    }
    for (const path of ["/P/ABCDEFGH", "/p//ABCDEFGH", "/p/ABCDEFGH/more", "/app/?poll=ABCDEFGH",
        "/f/123456789abc", "/filter/123456789abc", "/h/pl." + compact, "/hangout/pi." + compact,
        "/invite/ABCDEFGH", "/m/mi.ABCDEFGH", "/quiz/?c=ABCDEFGH"]) {
        assert.equal(chatTarget(site + path), null);
    }
});

test("Smartest School opens only canonical quiz links and one valid challenge code", () => {
    assert.deepEqual(chatTarget(site + "/quiz"), { kind: "quiz", value: null });
    assert.deepEqual(chatTarget(site + "/quiz/?c=" + uuid + "&post=" + uuid), { kind: "quiz", value: uuid });
    assert.deepEqual(chatTarget(site + "/quiz/c/" + uuid), { kind: "quiz", value: uuid });
    for (const href of [site + "/quiz/c/", site + "/quiz/c/" + compact, site + "/quiz/c/" + uuid + "/more",
        "https://www.validapp.lol/quiz/", "http://validapp.lol/quiz/", site + "/quiz/?c=",
        site + "/quiz/?c=" + uuid + "&c=" + uuid, site + "/quiz/open", site + "/quiz/?c=" + compact]) {
        assert.equal(chatTarget(href), null);
    }
});

test("a race opens only by its own id", () => {
    assert.deepEqual(chatTarget(site + "/race/" + uuid + "?post=" + uuid), { kind: "race", value: uuid });
    assert.deepEqual(chatTarget(site + "/race/" + uuid.toUpperCase() + "/"), { kind: "race", value: uuid });
    for (const href of [site + "/race", site + "/race/", site + "/race/" + compact, site + "/race/mine", site + "/race/" + uuid + "/more", "https://evil.example/race/" + uuid]) {
        assert.equal(chatTarget(href), null, href);
    }
});

test("a race link may name its game; one that names none is Late Bell's, and a name that can't be a game opens no race", () => {
    const link = site + "/race/" + uuid, longest = "a".repeat(60);
    assert.deepEqual(chatTarget(link + "?game=hall-dash&s=x"), { kind: "race", value: uuid, game: "hall-dash" });
    assert.deepEqual(chatTarget(link + "?game=" + longest), { kind: "race", value: uuid, game: longest });
    assert.deepEqual(chatTarget(link + "?game=late-bell"), chatTarget(link));
    for (const game of ["", "Hall-Dash", "-dash", "hall_dash", "hall dash", "../late-bell", "late-bell/live", "%0Ahall", "studio-abc", longest + "a", "hall-dash&game=late-bell"]) {
        assert.equal(chatTarget(link + "?game=" + game), null, game);
    }
});

test("bare quiz links require a valid card and never match inside another host or email", () => {
    for (const text of ["evil.validapp.lol/quiz", "mail@validapp.lol/quiz", "x-validapp.lol/quiz", "validapp.lol/quiz/extra", "validapp.lol/quiz?c=bad"]) {
        assert.equal(linkifyChatText(text, renderLinkCard), text);
    }
    assert.match(linkifyChatText("Play validapp.lol/quiz", renderLinkCard), /class="chat-valid-card"/);
    assert.doesNotMatch(renderLinkCard(site + "/quiz/"), /data-link-card/);
    assert.match(renderLinkCard(site + "/quiz/c/" + uuid), new RegExp(`class="chat-link-card link" data-link-card="quiz" data-link-value="${uuid}"`));
});
