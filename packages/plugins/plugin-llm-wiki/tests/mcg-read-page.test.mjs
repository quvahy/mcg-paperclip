import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { test } from "node:test";

const require = createRequire(new URL("../package.json", import.meta.url));
const { build } = require("esbuild");

test("Wiki resolves the three MCG-297 variants inside the current space", async () => {
  const dir = await mkdtemp(fileURLToPath(new URL("../.wiki-read-test-", import.meta.url)));
  try {
    const outfile = join(dir, "core.mjs");
    await build({ entryPoints: [fileURLToPath(new URL("../src/wiki/core.ts", import.meta.url))], outfile,
      bundle: true, platform: "node", format: "esm" });
    const { readScopedWikiToolPage, registerWikiTools } = await import(pathToFileURL(outfile));
    const filename = "70_Прайс_и_стоимость.md";
    const canonical = "wiki/Правила расчета/" + filename;
    const scope = { companyId: "company", wikiId: "main", space: { slug: "mcg", pathPrefix: "spaces/mcg" } };
    let entries = [{ kind: "file", name: filename, path: "spaces/mcg/" + canonical }];
    let truncated = false;
    let lists = 0;
    const ctx = { localFolders: {
      async readText(companyId, _key, path) {
        assert.equal(companyId, scope.companyId);
        assert(path.startsWith("spaces/mcg/wiki/"));
        if (path === "spaces/mcg/" + canonical) return "price rules";
        throw new Error("ENOENT: not found");
      },
      async list(companyId, _key, options) {
        assert.equal(companyId, scope.companyId);
        assert.equal(options.relativePath, "spaces/mcg/wiki");
        assert.equal(options.recursive, true);
        lists++;
        return { entries, truncated };
      },
    } };
    const read = (input) => readScopedWikiToolPage(ctx, { ...scope, ...input });
    assert.equal((await read({ path: canonical })).data.path, canonical);
    assert.equal(lists, 0);
    for (const input of [{ misplacedFilename: filename }, { path: filename }, { path: "wiki/" + filename }]) {
      const result = await read(input);
      assert.equal(result.content, "price rules");
      assert.equal(result.data.path, canonical);
    }
    assert.equal((await read({})).data.status, "input_required");
    assert.equal((await read({ path: "wiki/other/missing.md" })).data.status, "not_found");
    await assert.rejects(read({ path: "wiki/../AGENTS.md" }), /Invalid wiki path/);
    entries = [...entries, { kind: "file", name: filename, path: "spaces/mcg/wiki/" + filename }];
    assert.equal((await read({ path: filename })).data.status, "path_required");
    entries = entries.slice(0, 1);
    truncated = true;
    assert.equal((await read({ path: filename })).data.status, "path_required");

    const handlers = new Map();
    const companyId = "verified-company";
    const runContext = { companyId };
    const registeredCtx = {
      manifest: {},
      tools: { register: (name, _descriptor, fn) => handlers.set(name, fn) },
      db: {
        namespace: "wiki",
        async execute(_sql, args) { assert.equal(args[1], companyId); },
        async query(_sql, args) { assert.equal(args[0], companyId); return []; },
      },
      localFolders: {
        async readText(actualCompany, _key, path) {
          assert.equal(actualCompany, companyId);
          assert.equal(path, canonical);
          return "price rules";
        },
      },
    };
    await registerWikiTools(registeredCtx);
    const readTool = handlers.get("wiki_read_page");
    assert.equal((await readTool({ path: canonical }, runContext)).data.companyId, companyId);
    assert.equal((await readTool({ path: canonical, companyId: "untrusted" }, runContext)).data.companyId, companyId);
    const originalSearch = process.env.MEILISEARCH_URL;
    delete process.env.MEILISEARCH_URL;
    try {
      const search = handlers.get("wiki_search");
      assert.equal((await search({ query: "Прайс" }, runContext)).data.companyId, companyId);
      assert.equal((await search({ query: "Прайс", companyId: "untrusted" }, runContext)).data.companyId, companyId);
    } finally {
      if (originalSearch !== undefined) process.env.MEILISEARCH_URL = originalSearch;
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

