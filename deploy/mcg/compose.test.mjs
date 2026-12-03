import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

test("MCG overlay preserves persistent mounts and base secrets while replacing the old build and hotfix mounts", () => {
  const directory = mkdtempSync(join(tmpdir(), "mcg-compose-"));
  try {
    const base = join(directory, "compose.yaml");
    writeFileSync(base, `services:
  paperclip:
    image: old-image
    build: .
    environment:
      DATABASE_URL: postgres://test-only
    volumes:
      - /opt/paperclip/hotfix-upload/service.ts:/app/server/src/storage/service.ts:ro
      - /opt/paperclip/hotfix-upload/service.js:/app/server/dist/storage/service.js:ro
`);
    const image = `ghcr.io/quvahy/mcg-paperclip@sha256:${"1".repeat(64)}`;
    const config = JSON.parse(execFileSync("docker", ["compose", "-p", "mcg-overlay-test", "-f", base,
      "-f", fileURLToPath(new URL("./compose.mcg.yaml", import.meta.url)), "config", "--format", "json"], {
      encoding: "utf8", env: { ...process.env, MCG_PAPERCLIP_IMAGE: image },
    }));
    const app = config.services.paperclip;
    assert.equal(app.image, image);
    assert.equal(app.build, undefined);
    assert.equal(app.environment.DATABASE_URL, "postgres://test-only");
    assert.equal(app.environment.PAPERCLIP_AUTH_DISABLE_SIGN_UP, "false");
    assert.deepEqual(app.volumes.map(volume => volume.target), ["/paperclip", "/shared", "/paperclip/wiki"]);
    assert.equal(app.volumes.find(volume => volume.target === "/shared").bind.propagation, "rslave");
    assert.equal(config.volumes.mcg_wiki.external, true);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
