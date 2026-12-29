// Words of the first setup that no other part has. The names of its steps are in setup/path.ts.
export const O = {
  /** On Home, when only the console was set up. */
  none: "No tools yet",
  start: "No tools yet. Choose a tool to start.",
  choose: "Choose a tool",
};

/** The first setup's last part. */
export const E = {
  /** Settings, People, before the account is known. */ first: "You set it up after you’ve chosen your AWS account.",
  tools: "Your tools are on",
  waits: (names: string, many: boolean) => `${names} ${many ? "aren’t" : "isn’t"} connected to AWS yet`, none1: "Your tools aren’t connected to AWS yet",
  finish: (many: boolean) => `${many ? "They are" : "It is"} installed. Home shows “Finish setup”.`,
  manages: "Tidewater manages this AWS account:",
  none: ["No tools yet", "Add one from Home when you want.", "Nothing has changed in AWS."],
  on: ["People sign in with AWS", (name: string) => `You are ${name}, Admin in every tool.`, "The admin account stays as your way back in."],
  later: ["Sign-in with AWS isn’t set up yet", "Home shows how to finish it. Until then you sign in with the admin account."],
  mail: ["One thing left: confirm the email address", (to: string) => `AWS sent an email to ${to}. Open the link in it within 12 hours. AWS sends no budget warnings until then. Home reminds you.`],
  /** The optional card on the last page. */
  budget: { title: "Get an email before AWS costs more than you want", optional: "optional", text: "Set a monthly budget. It’s free and takes about 5 minutes. You can also do it later in Settings, Budget." },
  home: {
    tools: (names: string, many = false) => `${names} ${many ? "are" : "is"} installed, but not connected to AWS.`,
    signin: ["Sign-in with AWS isn’t set up yet", "You chose it during the setup. It takes 10 to 20 minutes. Until then you sign in with the admin account.", "Set it up"],
    drop: ["Keep the admin account only", "Sign-in stays with the admin account. Change it in Settings, Sign-in."],
    admin: ["You’re signed in with the admin account", "What you make here gets the owner “admin”, not your name. Sign in with AWS to work as yourself.", "Sign in with AWS"],
    mail: ["Confirm the email address for your budget warnings", (to: string) => `AWS sent an email to ${to}. Open the link in it within 12 hours. AWS sends no warnings until then.`, "Show me how", "I’ve confirmed it"],
  },
} as const;
