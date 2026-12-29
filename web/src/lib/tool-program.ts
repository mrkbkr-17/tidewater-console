declare const __TOOL_PROGRAMS__: Record<string, string>;

// "Amazon S3" is AWS's own service. The program on this computer that works with it is "Tidewater for Amazon S3", and a sentence about that
// program (installed, removed, started, missing) says so. The names stand in tidewater_console/catalog.json alone (vite.shared.ts puts them
// here); the server's own sentences take them from there too (catalog.py, program).

/** The program's name for a tool's id or its shorter name. One that isn't in the list, or has no other name (Ledger), stays as it is. */
export const programName = (tool: string): string => (Object.hasOwn(__TOOL_PROGRAMS__, tool) ? __TOOL_PROGRAMS__[tool] : tool);

/** The program's name in full, for a sentence that names it alone: Ledger is "Tidewater Ledger". */
export const fullName = (tool: string): string => programName(tool).replace(/^(?!Tidewater )/, "Tidewater ");

/** The same for a tool that is plugged in or registered: its id is in the list, its own name may be any. */
export const programOf = (tool: { id: string; name?: string; section?: { label: string } }): string =>
  (Object.hasOwn(__TOOL_PROGRAMS__, tool.id) ? programName(tool.id) : tool.section?.label || tool.name || tool.id);
