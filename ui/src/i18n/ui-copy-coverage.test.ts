import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import en from "./catalogs/en-ui.json";
import ru from "./catalogs/ru-ui.json";

function sources(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return ["i18n", "fixtures", "__tests__"].includes(entry.name) ? [] : sources(path);
    return /\.tsx?$/.test(path) && !/\.(test|spec|stories)\./.test(path) ? [path] : [];
  });
}

describe("UI copy coverage", () => {
  const files = sources(fileURLToPath(new URL("..", import.meta.url)));
  it("registers every statically localized message in both catalogs", () => {
    const missing: string[] = [];
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      for (const match of source.matchAll(/\btUI\(\s*("(?:[^"\\]|\\.)*")/g)) {
        const key = JSON.parse(match[1]) as string;
        if (!Object.hasOwn(en, key) || !Object.hasOwn(ru, key)) missing.push(`${file}: ${key}`);
      }
    }
    expect(missing).toEqual([]);
  });
  it("keeps JSX identifiers and styling independent of translation", () => {
    const violations = files.filter(file => /\b(?:id|key|value|role|type|variant|size|className)=\{tUI\(/.test(readFileSync(file, "utf8")));
    expect(violations).toEqual([]);
  });
});
