// One isolated, synthetic two-yes fixture per demo session. The existing
// Noah conversation lets Playwright exercise the normal room navigation.
export function createRepeatPickDemo() {
    let prompt = { match_id: 'demo-mutual', expires_at: new Date(Date.now() + 86_400_000).toISOString(), state: 'open' };
    return (path, options = {}) => {
        if (options.method === 'POST' && prompt?.state === 'open' && path.includes('/demo-mutual/answer?')) {
            prompt = JSON.parse(options.body).answer === 'yes' ? {
                ...prompt, state: 'matched', chat_id: 'chat-noah',
                partner: { user_id: 'classmate-2', first_name: 'Noah', display_name: 'Noah Williams' },
            } : null;
        }
        return { prompt };
    };
}
