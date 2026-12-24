/* The homepage: opens the question a link points at, and plays the app's own screens in the phone. */
const openLinked = () => { const d = location.hash && document.getElementById(location.hash.slice(1)); if (d?.tagName === 'DETAILS') { for (let fold = d; fold; fold = fold.parentElement.closest('details')) fold.open = true; d.scrollIntoView(); } };
addEventListener('hashchange', openLinked); openLinked();

const phone = document.querySelector('.vs-phone'), tap = phone.querySelector('.vs-tap'), button = document.querySelector('.vs-pause');
// Screen, how long it stays, and how it arrives: slid in like a new page, or in place.
const SCREENS = [['1-play', 2000, 'slide'], ['2-voted', 1300, 'place'], ['3-compliment', 2800, 'slide'], ['4-hello', 1200, 'slide'], ['5-memento', 1700, 'place'], ['6-chat', 2800, 'place']];
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
let shots = [], at = 0, top = 1, timer = 0, seen = false, paused = still;

function show(i, how) {
  const shot = shots[i]; shot.style.zIndex = ++top; shot.style.visibility = '';
  if (how === 'slide') shot.animate([{ transform: 'translateX(100%)' }, { transform: 'none' }], { duration: 420, easing: 'cubic-bezier(.2,.8,.2,1)' });
  else shot.animate([{ opacity: 0 }, { opacity: 1 }], 160);
}
function wait() {
  clearTimeout(timer); if (paused || !seen || document.hidden || !shots.length) return;
  if (at === 0) tap.animate([{ opacity: 0, transform: 'scale(1.7)' }, { opacity: 1, transform: 'scale(1)', offset: .55 }, { opacity: 1, transform: 'scale(.78)', offset: .8 }, { opacity: 0, transform: 'scale(1.25)' }], { duration: 900, delay: SCREENS[0][1] - 740 });
  timer = setTimeout(() => { at = (at + 1) % SCREENS.length; show(at, SCREENS[at][2]); wait(); }, SCREENS[at][1]);
}
function setPaused(value) { paused = value; button.setAttribute('aria-pressed', String(paused)); if (paused) tap.getAnimations().forEach(a => a.cancel()); wait(); }

async function start() {
  const first = phone.querySelector('img');
  const rest = SCREENS.slice(1).map(([name]) => Object.assign(new Image(624, 1280), { alt: '', src: `/assets/site/demo-${name}.webp` }));
  try { await Promise.all(rest.map(image => image.decode())); } catch { return; } // The first screen is a fine picture on its own.
  rest.forEach(image => { image.style.visibility = 'hidden'; phone.append(image); });
  shots = [first, ...rest]; button.hidden = false; setPaused(paused);
  button.addEventListener('click', () => setPaused(!paused)); document.addEventListener('visibilitychange', wait);
  new IntersectionObserver(([entry]) => { seen = entry.isIntersecting; wait(); }, { threshold: .2 }).observe(phone);
}
// The other screens wait until the page itself has loaded.
if (document.readyState === 'complete') start(); else addEventListener('load', start, { once: true });
