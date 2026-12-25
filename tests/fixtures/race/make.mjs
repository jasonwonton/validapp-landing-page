// Saved runs for the race game's tests, from the game's own computer runners:
//   node tests/fixtures/race/make.mjs <the game's `games` folder>
// Run it again when a map's version changes: the game only races runs of the version it has.
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const from = name => import(pathToFileURL(path.join(path.resolve(process.argv[2]), 'src/race', name)));
const [{ botShelf }, { written }, { compile, PLANS }] = await Promise.all([from('bot.ts'), from('mates.ts').catch(() => from('letters.ts')), from('track.ts')]);
const maps = Object.fromEntries(PLANS.map(plan => {
    const shelf = botShelf(compile(plan)), near = seconds => shelf.reduce((best, run) => Math.abs(run.finished - seconds * 60) < Math.abs(best.finished - seconds * 60) ? run : best);
    return [plan.id, { version: plan.version, runs: [26, 27.5, 29, 30, 31.5, 33].map(seconds => { const run = near(seconds); return { steps: run.finished, taps: written(run.inputs), inputs: run.inputs }; }) }];
}));
await writeFile(new URL('runs.json', import.meta.url), `${JSON.stringify(maps)}\n`);
console.log(Object.entries(maps).map(([id, { version, runs }]) => `map ${id} v${version}: ${runs.map(run => (run.steps / 60).toFixed(1)).join(' ')}`).join('\n'));
