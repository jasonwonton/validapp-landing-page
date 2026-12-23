// Two release rules no other check covers, against the branch a change merges
// into: node scripts/check-release-files.mjs <base commit>   (default HEAD^1)
//
// 1. app/index.html and app/service-worker.js carry the same web-vNNN. With two
//    different ones an installed app pairs an old shell with new scripts.
// 2. Every file the base has under dist/app/_static is still there, unchanged.
//    An open page loads the rest of its release from that folder, days later.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const cwd = fileURLToPath(new URL("../", import.meta.url));
const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8", maxBuffer: 1 << 28 });

/** The web-v number in each file; null when it isn't written as expected. */
export function versions(indexHTML, serviceWorker) {
    return {
        page: indexHTML.match(/name="valid-app-version" content="web-v(\d+)"/)?.[1] ?? null,
        worker: serviceWorker.match(/CACHE_NAME = `\$\{CACHE_PREFIX\}v(\d+)`/)?.[1] ?? null,
    };
}

/** Release files of `before` that `after` lost or changed. Both are `git ls-tree -r` listings. */
export function lostFiles(before, after) {
    const parse = (listing) => new Map(listing.split("\n").filter(Boolean).map((line) => {
        const [entry, file] = line.split("\t");
        return [file, entry.split(" ")[2]];
    }));
    const kept = parse(after);
    return [...parse(before)].filter(([file, hash]) => kept.get(file) !== hash).map(([file]) => file);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const base = process.argv[2] || "HEAD^1";
    const problems = [];
    const { page, worker } = versions(git("show", "HEAD:app/index.html"), git("show", "HEAD:app/service-worker.js"));
    if (!page || page !== worker) problems.push(`app/index.html says web-v${page}, app/service-worker.js says v${worker}. Raise both together.`);
    const listing = (commit) => git("ls-tree", "-r", commit, "--", "dist/app/_static");
    const lost = lostFiles(listing(base), listing("HEAD"));
    if (lost.length) {
        const folders = [...new Set(lost.map((file) => file.split("/").slice(0, 4).join("/")))];
        problems.push(`${lost.length} published release files were removed or changed, in:\n  ${folders.join("\n  ")}\nPut them back, for example: git checkout origin/main -- ${folders[0]}`);
    }
    if (problems.length) {
        console.error(problems.join("\n\n"));
        process.exit(1);
    }
    console.log(`web-v${page}: versions match, and every published release file is still there.`);
}
