import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { licenceTexts } from "../../licence-texts";

it("has the text of the libraries, the fonts and what the build tools leave in the pages", () => {
  const all = licenceTexts();
  for (const name of ["react", "recharts", "@fontsource/geist-sans", "@fontsource-variable/newsreader", "react-remove-scroll-bar", "tailwindcss"]) {
    expect(all).toMatch(new RegExp(`^${name} \\d`, "m"));
  }
  expect(all).toContain("SIL OPEN FONT LICENSE");
  expect(all).toContain("Permission is hereby granted, free of charge");
  expect(all).not.toMatch(/^vitest \d/m);   // for the tests only, so not in the pages
});

it("stops the build for a package without a text", () => {
  const web = mkdtempSync(join(tmpdir(), "licences-"));
  try {
    mkdirSync(join(web, "node_modules/lamp"), { recursive: true });
    writeFileSync(join(web, "package-lock.json"), JSON.stringify({ packages: { "": {}, "node_modules/lamp": { version: "1.0.0", license: "MIT" } } }));
    expect(() => licenceTexts(web)).toThrow("node_modules/lamp has no licence text");
    writeFileSync(join(web, "node_modules/lamp/LICENSE"), "The lamp's text");
    expect(licenceTexts(web)).toContain("lamp 1.0.0 (MIT)\n\nThe lamp's text");
  } finally { rmSync(web, { recursive: true }); }
});
