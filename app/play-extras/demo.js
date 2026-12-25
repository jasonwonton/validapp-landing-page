// Localhost demo answers for play-extras (never loaded in production).
export function createDemo(api) {
    return {
        async request(path) {
            if (!path.endsWith("/contacts/votes-waiting")) throw Object.assign(new Error("Not found"), { status: 404 });
            // `__demoVotesWaiting` answers instead, for tests.
            if (window.__demoVotesWaiting) return window.__demoVotesWaiting();
            const waiting = (await api.getAllContacts(api.user.id)).filter((contact) => !contact.is_six7_user);
            return { votes_waiting: waiting.slice(-2).map((contact, index) => ({ phone_number: contact.hashed_phone_number || contact.phone_number, voters: index ? 3 : 1 })) };
        },
    };
}
