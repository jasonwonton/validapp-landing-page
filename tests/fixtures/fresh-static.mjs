import { execFile } from "node:child_process";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const repositoryRoot = fileURLToPath(new URL("../../", import.meta.url));

// The static package `npm run build` makes from this checkout's sources (the
// release bundle), written to a new temporary directory the caller owns and
// removes. Update tests exercise the code under test rather than whatever dist/
// was last committed. The tracked dist/ is never read or written.
export async function freshStaticRoot() {
    const root = await mkdtemp(path.join(tmpdir(), "valid-fresh-static-"));
    const env = { ...process.env, VALID_BUILD_OUTPUT: root, VALID_BUILD_SKIP_GENERATORS: "1" };
    delete env.VALID_BUILD_EXPOSE_TEST_MODULES;
    await promisify(execFile)(process.execPath, [path.join(repositoryRoot, "scripts/build-static.mjs")], { cwd: repositoryRoot, env, maxBuffer: 16 * 1024 * 1024 });
    return root;
}
