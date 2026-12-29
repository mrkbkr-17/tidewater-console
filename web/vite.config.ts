/// <reference types="vitest/config" />
import { readFileSync } from "node:fs";
import { fileURLToPath, URL } from "node:url";
import { defineConfig, type Plugin, type UserConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import { shipLicenceTexts } from "./licence-texts";

/** The app's style sheet goes where index.html says, after the words shown while it loads: in the head, a slow sheet keeps
 *  the page blank. */
const stylesAfterWords: Plugin = {
  name: "styles-after-words",
  transformIndexHtml: {
    order: "post",
    handler(html) {
      const sheets: string[] = [];
      const rest = html.replace(/[ \t]*<link rel="stylesheet" crossorigin[^>]*>\n?/g, (tag) => { sheets.push(tag.trim()); return ""; });
      return rest.replace("<!-- app styles -->", () => sheets.join("\n    "));
    },
  },
};

/** The name of the tool Ledger stands in the server's list of tools alone; the pages get it from there when they are built (src/lib/ledger.ts). */
const TOOLS = JSON.parse(readFileSync(new URL("../tidewater_console/catalog.json", import.meta.url), "utf8")).tools as { id: string; ids?: string[]; name: string; page?: { name: string } }[];
const LEDGER_NAME = TOOLS.find((t) => t.id === "ledger")!.name;
// The program Tidewater installs for each tool, by each id and by the shorter name its pages use (src/lib/tool-program.ts).
const PROGRAMS = Object.fromEntries(TOOLS.flatMap((t) => [t.id, ...(t.ids ?? []), ...(t.page ? [t.page.name] : [])].map((key) => [key, t.name])));
/** Texts put into the pages' code while they are built. */
const define = { __LEDGER_NAME__: JSON.stringify(LEDGER_NAME), __TOOL_PROGRAMS__: JSON.stringify(PROGRAMS) };

/** Where the pages find the shared code. */
const resolve: UserConfig["resolve"] = { alias: {
    "@": fileURLToPath(new URL("./src", import.meta.url)),
    // The sign-in pages' words, one file for the server's own sign-in page and these.
    "@page-words": fileURLToPath(new URL("../tidewater_console/signin/page-words.json", import.meta.url)),
    // The pop-ups' scroll lock (inside Radix) writes its style through this package: ours makes a sheet from the script instead,
    // so the console's rule against styles written into a page does not hold it back (src/lib/style-singleton.ts).
    "react-style-singleton": fileURLToPath(new URL("./src/lib/style-singleton.ts", import.meta.url)),
  } };

// Built into dist/ and served by the console server at /app/ (one server, one origin).
export default defineConfig({
  base: "/app/",
  define,
  plugins: [react(), stylesAfterWords, shipLicenceTexts],
  resolve,
  build: { outDir: "dist", assetsDir: "assets", sourcemap: false,
    // A page's own code names what it needs itself; no list of preloads goes ahead of it. Chromium remembers a preload that failed, and
    // the page would not open again without a reload once the console is back (lib/page-code.ts).
    // The price: one more round trip the first time a page is opened. The start page keeps its own.
    modulePreload: { resolveDependencies: (_, deps, { hostType }) => (hostType === "html" ? deps : deps.filter((d) => d.endsWith(".css"))) } },
  server: {
    // Development only: the API and sign-in come from a console server running beside it (python -m tidewater_console).
    proxy: { "/api": "http://127.0.0.1:21090", "/signin": "http://127.0.0.1:21090", "/v1": "http://127.0.0.1:21090" },
  },
  test: {
    environment: "happy-dom",
    // The browser tests in e2e/ are Playwright's (scripts/web-e2e.sh), not vitest's.
    include: ["src/**/*.test.{ts,tsx}"],
    setupFiles: ["./src/test/setup.ts"],
    css: false,
    // Line coverage of the settings pages and the calls they make, and of
    // Home, its Needs you feed, the Now box and the dashboard parts, and Services:
    // npm run test:cov, run by scripts/check.sh, fails under 95%.
    coverage: {
      provider: "v8",
      include: ["src/pages/PluginSettings.tsx", "src/pages/Tags.tsx", "src/pages/Naming.tsx", "src/pages/Appearance.tsx",
        "src/components/ui/theme-switch.tsx", "src/lib/api.ts",
        "src/pages/Home.tsx", "src/components/blocks/home-layout.tsx", "src/components/blocks/status-box.tsx",
        "src/components/blocks/tool-catalog.tsx", "src/components/blocks/dashboard.tsx", "src/components/blocks/board.tsx",
        "src/components/blocks/charts.tsx", "src/components/blocks/tiles.tsx",
        // Charts over time and the Health KPI cards.
        "src/components/blocks/charts-over-time.tsx", "src/lib/charts-shape.ts", "src/components/blocks/timeline.tsx",
        "src/components/blocks/header-pills.tsx", "src/components/blocks/plugin-kit.tsx", "src/lib/plugins.ts",
        // Operate > Services: the tools' states, Now lines and agents.
        "src/pages/Services.tsx",
        // The menu from the plug-ins' manifests: entries, tabs, agent rows, Ctrl K, the frame, a tool's page.
        "src/shell/**", "src/pages/Plugin.tsx",
        // The form parts: fields, choices, searchable lists, key and value rows.
        "src/components/blocks/form-kit.tsx",
        // Plug-in page rendering: the page cleaner, chat, work-queue parts, list search, Peek, the page header and the
        // agent page.
        "src/lib/page-shape.ts", "src/components/blocks/chat.tsx", "src/components/blocks/queue-parts.tsx",
        "src/components/blocks/list-search.tsx", "src/components/blocks/peek.tsx", "src/components/blocks/page-head.tsx",
        "src/pages/Agent.tsx",
        // Error pages and plain failure messages: Not here, the page boundary, the chat send.
        "src/App.tsx",
        // Drawing numbers of any size and count: extents, shares, thinning.
        "src/lib/scale.ts",
        // The place, picks and list length each visit is brought back with.
        "src/lib/places.ts",
        // The first run: the step shell, a step's page, the AWS sign-in screens and the help text (docs/tool-steps.md).
        "src/pages/first-run/**",
        // Settings > Sign-in: the authenticator app and Identity Center, step by step.
        "src/pages/sign-in/**",
        // Pages of many tools read together, and long cards folded.
        "src/lib/together.ts", "src/components/blocks/fold.tsx"],
      reporter: ["text"],
      thresholds: { lines: 95 },
    },
  },
});
