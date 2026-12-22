export const validId = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(value);

export function ensureStyles() {
    if (document.querySelector('link[data-repeat-pick-styles]')) return;
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = new URL('./styles.css', import.meta.url).href;
    link.dataset.repeatPickStyles = '';
    document.head.append(link);
}
