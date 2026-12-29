import { CopyButton, CopySaid, useCopy } from "@/components/ui/copy-box";
import { AccountNumber } from "@/components/ui/account-number";
import { W as AWS } from "../aws-connection";

/** The account most of the connected tools work in, the first of them when as many work in another; "" while none is connected. One Tidewater is one
 *  AWS account; only an old connection can be to another, and that tool's card says so. */
export function mainAccount(accounts: ReadonlyMap<string, string>): string {
  const count = new Map<string, number>();
  for (const a of accounts.values()) count.set(a, (count.get(a) ?? 0) + 1);
  return [...count].reduce((best, one) => (one[1] > best[1] ? one : best), ["", 0] as [string, number])[0];
}

/** The AWS account, once on Home: under the page's title, with a button that copies the twelve digits. */
export function HomeAccount({ number }: { number: string }) {
  const { went, at, copy } = useCopy(number);
  return (
    <div data-testid="home-account">
      <div className="mt-1 flex flex-wrap items-center gap-x-2 text-muted">
        {AWS.account}<span ref={at}><AccountNumber number={number} /></span>
        <CopyButton name={AWS.account} went={went} copy={copy} className="ms-1" />
      </div>
      <CopySaid went={went} label={AWS.account} />
    </div>
  );
}
