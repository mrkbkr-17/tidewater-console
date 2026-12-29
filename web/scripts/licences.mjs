// Licence check for the console's npm packages (docs/licences.md).
// Reads every package in package-lock.json, including the ones pulled in by others,
// and fails on a licence that is not on the lists below (AGPL, SSPL, BSL, non-commercial, unclear,
// or shipped copyleft).
import { readFileSync, existsSync } from "node:fs";

// Licences that let the packages be shipped in any product.
const PERMISSIVE = new Set(["MIT", "Apache-2.0", "BSD-2-Clause", "BSD-3-Clause", "0BSD", "ISC", "Zlib", "OFL-1.1",
  "CC0-1.0", "PSF-2.0", "Python-2.0", "PostgreSQL", "BlueOak-1.0.0", "Unlicense"]);
// Weak copyleft, allowed when used unchanged (we never modify these packages).
const WEAK = new Set(["MPL-2.0", "LGPL-2.1", "LGPL-2.1-only", "LGPL-2.1-or-later", "LGPL-3.0", "LGPL-3.0-only",
  "LGPL-3.0-or-later", "EPL-1.0", "EPL-2.0"]);
// Copyleft, allowed only for building or testing, never shipped.
const BUILD_ONLY = new Set(["GPL-2.0", "GPL-2.0-only", "GPL-2.0-or-later", "GPL-3.0", "GPL-3.0-only", "GPL-3.0-or-later"]);

function ok(id, dev) {
  return PERMISSIVE.has(id) || WEAK.has(id) || (dev && BUILD_ONLY.has(id));
}

function allowed(expr, dev) {
  const e = String(expr || "").replace(/[()]/g, "").trim();
  if (!e) return false;
  if (e.includes(" OR ")) return e.split(" OR ").some((p) => allowed(p, dev));
  if (e.includes(" AND ")) return e.split(" AND ").every((p) => allowed(p, dev));
  return ok(e, dev);
}

const lock = JSON.parse(readFileSync("package-lock.json", "utf8"));
const rows = [];
for (const [path, info] of Object.entries(lock.packages)) {
  if (!path) continue;
  const file = `${path}/package.json`;
  let licence = info.license;
  if (!licence && existsSync(file)) {
    const pkg = JSON.parse(readFileSync(file, "utf8"));
    licence = pkg.license || (pkg.licenses || []).map((l) => l.type || l).join(" OR ");
  }
  const name = path.split("node_modules/").pop();
  rows.push({ name, version: info.version, licence: licence || "(none)", dev: Boolean(info.dev), ok: allowed(licence, Boolean(info.dev)) });
}
const bad = rows.filter((r) => !r.ok);
const counts = {};
for (const r of rows) counts[r.licence] = (counts[r.licence] || 0) + 1;
console.log(`${rows.length} packages (${rows.filter((r) => !r.dev).length} shipped in the app, the rest build and test only)`);
for (const [l, n] of Object.entries(counts).sort((a, b) => b[1] - a[1])) console.log(`  ${l}: ${n}`);
if (bad.length) {
  console.log("\nNot allowed without the owner's yes:");
  for (const r of bad) console.log(`  ${r.name}@${r.version}: ${r.licence}${r.dev ? " (build/test only)" : " (SHIPPED)"}`);
  process.exit(1);
}
console.log("All licences allowed.");
