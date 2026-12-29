declare const __LEDGER_NAME__: string;

/** The tool that shows what AWS costs: the id it is plugged in under, and its name, which stands in tidewater_console/catalog.json alone
 *  (vite.config.ts puts it here). Comments and file names in this app still call it Costs, as its contract does (costs-1). */
export const LEDGER = "ledger", LEDGER_NAME = __LEDGER_NAME__;
