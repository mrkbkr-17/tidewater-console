import { Said } from "@/pages/sign-in/parts";

/** On the page that says a tool is connected, which is seen once: the stack of an early try of the same tool can go. Nothing here deletes it. */
export const OldStack = ({ stack, name }: { stack?: string; name: string }) => (stack ? (
  <Said tone="warn" title="Delete the old stack in AWS">
    An early version of {name} was on this computer. If you connected it, its stack <span className="font-mono">{stack}</span> is still in AWS, and nothing uses it now.
    Open CloudFormation in AWS, in the region you chose then, choose that stack, then choose the Delete button.
  </Said>
) : null);
