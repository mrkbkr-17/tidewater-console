import { placeNow, useAwsAccount } from "@/pages/sign-in/state";

// The two AWS accounts of the setup, each asked for once: the one Tidewater manages, and the one that has the AWS sign-in. They are often the same.

/** one: both are the same account. */
export interface Accounts { /** The account Tidewater manages. */ tidewater: string | null; /** The account that has IAM Identity Center. */ main: string | null; one: boolean;
  name: (w: "main" | "tidewater") => string; use: (w: "main" | "tidewater") => string }
/** The two accounts as far as they are known, and what each is called on the pages. As typed in the setup: which tool is connected where is
 *  useAccounts of pages/aws-connection.tsx, and what the server knows once tools are on is that of setup/aws/ToolSteps.tsx. */
export function useAccounts(): Accounts {
  const tidewater = useAwsAccount().data?.number ?? null, main = placeNow().main ?? null, one = !!main && main === tidewater;
  return { tidewater, main, one, name: (w) => (one ? "Your AWS account" : w === "main" ? "Main AWS account" : "Tidewater AWS account"),
    use: (w) => (one ? "Use your AWS account" : w === "main" ? "Use the main AWS account" : "Use the Tidewater AWS account") };
}
