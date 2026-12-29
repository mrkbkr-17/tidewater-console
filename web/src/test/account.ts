/** What a screen reader is told for an account number the pages draw (components/ui/account-number.tsx). */
export const said = (number: string) => `AWS account ${[...number.replace(/\D/g, "")].join(" ")}`;
