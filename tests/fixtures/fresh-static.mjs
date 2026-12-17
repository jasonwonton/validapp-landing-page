import { cp, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { versionStaticAssets } from "../../scripts/version-static-assets.mjs";

const repositoryRoot = fileURLToPath(new URL("../../", import.meta.url));

// The static package (what `npm run build` puts in dist/) made from this
// checkout's sources, so update tests exercise the code under test rather
// than whatever dist/ was last committed. Only the steps those tests need:
// the copied app, assets and headers, and the hashed release directory.
export async function freshStaticRoot() {
    const root = await mkdtemp(path.join(tmpdir(), "valid-fresh-static-"));
    for (const directory of [".well-known", "app", "assets"]) {
        await cp(path.join(repositoryRoot, directory), path.join(root, directory), {
            recursive: true,
            filter: (source) => path.basename(source) !== "local-config.js",
        });
    }
    await cp(path.join(repositoryRoot, "_headers"), path.join(root, "_headers"));
    await writeFile(path.join(root, "app", "local-config.js"), "// Production uses the same-origin /api/v1 proxy.\n");
    await versionStaticAssets(root);
    return root;
}
