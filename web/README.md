# The console's web app

React, TypeScript, Tailwind, built with Vite into `dist/` and served by the console server at `/app/`.

    npm ci
    npm test          # vitest, no server needed
    npm run build     # tsc, then vite build into dist/
    npm run licences  # every dependency's licence against the allowed list
    npm run dev       # with python -m tidewater_console running beside it

Layout: `src/shell` (menu, top bar, command menu, user card), `src/pages` (Home, Services, a plug-in's tab),
`src/components/blocks/plugin-kit.tsx` (the four page kinds and plan, confirm, apply), `src/lib/plugins.ts`
(the loader's data). Everything a page shows beyond Home and Services comes from a plug-in.
