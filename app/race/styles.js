let loaded;
export const ensureRaceStyles = () => loaded ||= new Promise((resolve) => {
    const link = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: new URL('./styles.css', import.meta.url).href });
    link.onload = link.onerror = resolve;
    document.head.append(link);
});
