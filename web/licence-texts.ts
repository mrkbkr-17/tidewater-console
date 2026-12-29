import { existsSync, readdirSync, readFileSync } from "node:fs";
import type { Plugin } from "vite";

// The licences of the packages and fonts in the built pages ask for their texts to go along. This writes them into one file beside the pages.

const WEB = import.meta.dirname;
/** Build tools that leave something of their own in the pages: Tailwind's base styles, Vite's loader. */
const BUILD_TOOLS_IN_THE_PAGES = ["node_modules/tailwindcss", "node_modules/vite"];
/** A package that comes without its text, and one of the same project and author that has it. */
const TEXT_IS_IN: Record<string, string> = { "node_modules/react-remove-scroll-bar": "node_modules/react-remove-scroll" };
const VITE_BUNDLES = "# Licenses of bundled dependencies";   // from here on: what Vite itself is built from, not in the pages
const IS_TEXT = /^(licen[cs]e|copying|notice)/i;

interface Locked { version?: string; license?: string; dev?: boolean }

function textOf(folder: string): string {
  const names = existsSync(folder) ? readdirSync(folder).filter((name) => IS_TEXT.test(name)).sort() : [];
  return names.map((name) => readFileSync(`${folder}/${name}`, "utf8").split(VITE_BUNDLES)[0].trim()).join("\n\n");
}

/** Every package in the pages with its licence text. Throws when one has none, so no build goes out without it. */
export function licenceTexts(web = WEB): string {
  const packages = JSON.parse(readFileSync(`${web}/package-lock.json`, "utf8")).packages as Record<string, Locked>;
  const parts = Object.entries(packages).filter(([path, info]) => path && (!info.dev || BUILD_TOOLS_IN_THE_PAGES.includes(path))).map(([path, info]) => {
    const text = textOf(`${web}/${path}`) || (TEXT_IS_IN[path] ? textOf(`${web}/${TEXT_IS_IN[path]}`) : "");
    if (!text) throw new Error(`${path} has no licence text: add where it is to web/licence-texts.ts`);
    return `${path.split("node_modules/").pop()} ${info.version} (${info.license})\n\n${text}`;
  });
  return ["The packages and fonts in these pages, each with its licence.", ...parts].join(`\n\n${"-".repeat(80)}\n\n`) + "\n";
}

/** Puts licences.txt beside the built pages, as the licences of the packages in them ask. */
export const shipLicenceTexts: Plugin = {
  name: "ship-licence-texts",
  apply: "build",
  generateBundle() { this.emitFile({ type: "asset", fileName: "licences.txt", source: licenceTexts() }); },
};
