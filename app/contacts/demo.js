// Contacts on the web, in the localhost demo only. ?webcontacts= picks the state:
//   web          somebody who has only used the web: switch on, picks sorted (the main path)
//   iphone       switch off, two people picked here before; the rest of the account stays hidden
//                (an iPhone account, or a web one from before the switch)
//   iphone-on    the same account with the switch on: everybody
//   none | all   nobody, or everybody, picked is on Valid
//   slow         the answer takes five seconds
//   fail         the first upload fails; Try again works
//   limit        the server's daily limit
//   old          today's server: no switch, and it says nothing about who is on Valid
//   nopicker | otherbrowser | samsung   browsers without a picker (app.js)
// Demo people only, and numbers that belong to nobody (555-01xx).

import { demoError } from "../feature-request.js";

const SCHOOL = "Westview High School";
const person = (last, name, user = null, extra = {}) => ({ phone: `41555501${last}`, name, user, extra });
const PEOPLE = [
    person("20", "Lena Ortiz", "person-lena", { school_name: "Northfield High School", profile_picture_url: "../assets/app/pencil-clipboard.webp", recommendation_strength: 4 }),
    person("21", "Ava Patel", "classmate-3", { school_name: SCHOOL, profile_picture_url: "../assets/app/pencil-clipboard.webp", recommendation_strength: 2, vote_count: 39 }),
    person("22", "Noah Williams", "classmate-2", { school_name: SCHOOL, profile_picture_url: "../assets/app/lock.webp", recommendation_strength: 7, vote_count: 44 }),
    person("23", "Zara Novak", null, { recommendation_strength: 3, vote_count: 5, invite_suggested: true }),
    person("24", "Theo Lindqvist"),
    person("25", "Mila Fontaine", null, { recommendation_strength: 1 }),
];
// Picked and uploaded, but never in the server's list: what it does with somebody who blocked the viewer.
const LEFT_OUT = "4155550126";
const FIRST = ["Alex", "Bea", "Cam", "Dee", "Eden", "Finn", "Gia", "Hugo", "Indie", "Jules", "Koa", "Lux"];
const LAST = ["Demo", "Sample", "Tester", "Example", "Fixture"];

const picked = (list) => list.map(({ name, phone }) => ({ name: [name], tel: [phone] }));
// Like the server's hash, it can't be read as the number: tests look for numbers that got out.
const hashOf = (phone) => String(phone).replace(/\D/g, "").slice(-10).replace(/\d/g, (digit) => `a${digit}`).padStart(64, "0");
const clone = (value) => structuredClone(value);
let settings = null;

/** What the person chose in the picker. `__demoContactCounts` gives them mutuals and votes, by name. */
export function pick(mode) {
    // `__demoContactPickerError` ("AbortError", "SecurityError") stands in for a picker that fails.
    if (window.__demoContactPickerError) throw Object.assign(new Error("Contact picker failed"), { name: window.__demoContactPickerError });
    if (window.__demoPickedContacts) return window.__demoPickedContacts;
    if (!mode) return [{ name: ["Riley Demo"], tel: ["4155550111"] }, { name: ["Casey Demo"], tel: ["4155550112"] }];
    return picked(mode === "none" ? PEOPLE.slice(3) : mode === "all" ? PEOPLE.slice(0, 3) : PEOPLE);
}

export function install(api, mode) {
    const web = !mode.startsWith("iphone");
    let failures = mode === "fail" ? 2 : 0;
    const row = ({ phone, name, user, extra }, fromBrowser) => ({
        phone_number: hashOf(phone), name, is_six7_user: Boolean(user), user_id: user, profile_picture_url: null, school_name: null,
        recommendation_strength: 0, vote_count: 0, weekly_vote_count: 0, invite_suggested: false, visibility_boosts: [], ...extra, fromBrowser,
    });
    let rows = web ? [] : [
        row(PEOPLE[2], true), row(PEOPLE[3], true), row(PEOPLE[0], false), row(PEOPLE[1], false),
        ...LAST.flatMap((last, group) => FIRST.map((first, index) => row(person(String(30 + index), `${first} ${last}`), false)).map((item, index) => ({ ...item, phone_number: `demo${group}-${index}`.padStart(64, "0") }))),
    ];
    let enabled = mode !== "iphone";
    const visible = () => (mode === "old" ? [] : rows.filter((item) => (enabled || item.fromBrowser) && item.phone_number !== hashOf(LEFT_OUT)));
    if (mode !== "old") settings = {
        read: () => ({ web_contacts_enabled: enabled, contact_count: rows.length, picked_contact_count: rows.filter((item) => item.fromBrowser).length }),
        write(value) {
            enabled = value;
            // Nothing leaves the account: it only forgets who was picked here.
            if (!value) rows = rows.map((item) => ({ ...item, fromBrowser: false }));
            return this.read();
        },
    };
    // `__demoContactsReadError` stands in for a connection that drops before the list is read.
    api.getContacts = async (_userId, { limit = 250, offset = 0 } = {}) => {
        if (window.__demoContactsReadError) throw demoError(0, "Offline");
        return clone(visible().slice(offset, offset + limit).map(({ fromBrowser, ...item }) => item));
    };
    api.addContacts = async (_userId, contacts) => {
        // `__demoContactsUpload` holds an upload open, for tests.
        await window.__demoContactsUpload?.(contacts);
        if (mode === "slow") await new Promise((resolve) => setTimeout(resolve, 5000));
        if (mode === "limit") throw demoError(429, { code: "contacts_rate_limited", message: "Too many contacts uploaded today. Try again tomorrow." });
        if (failures-- > 0) throw demoError(503, "Unavailable");
        return contacts.map(({ phone_number: phone, name }) => {
            const known = PEOPLE.find((item) => hashOf(item.phone) === hashOf(phone)) || person("", name, null, window.__demoContactCounts?.[name]);
            const hash = hashOf(phone);
            const saved = rows.find((item) => item.phone_number === hash);
            if (saved) saved.fromBrowser = true;
            else rows.unshift({ ...row({ ...known, phone }, true), name: known.user ? known.name : name });
            return { phone_number: phone, hashed_phone_number: hash, name, is_six7_user: false };
        });
    };
}

export function createDemo() {
    return {
        async request(path, { method = "GET", body } = {}) {
            if (!settings || !/\/contact-settings$/.test(path)) throw demoError(404, "Not Found");
            if (window.__demoContactSettingsError && method === "PUT") throw demoError(503, "Unavailable");
            return method === "PUT" ? settings.write(JSON.parse(body).web_contacts_enabled) : settings.read();
        },
    };
}
