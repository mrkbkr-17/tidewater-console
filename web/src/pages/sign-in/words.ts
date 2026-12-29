import P from "@page-words";

// The words of the sign-in pages are in tidewater_console/signin/page-words.json, which the server's own sign-in page reads too.
// Only the authenticator app's card, older than those pages, has its words here.
export { P };

/** Fills in {name}. AWS's own ${user:groups} stays as it is. */
export const fill = (text: string, values: Record<string, string | number>) => text.replace(/\{(\w+)\}/g, (all, k: string) => String(values[k] ?? all));

/** The words of the authenticator app's card. */
export const S = {
  app: {
    title: "Authenticator app",
    on: "On",
    off: "Off",
    onLine: "Signing in with the admin account also asks for the 6 digits your app shows.",
    offLine: "With this on, someone who learns the admin password still can’t get in.",
    ownerOnly: "Only the admin account can turn this on. Sign in with it first.",
    lost: "Lost the phone? Run this on the computer Tidewater is installed on. It shows a code for setting a new password, and turns the app off.",
    lostCommand: "sudo tidewater-console setup-code",
    start: "Turn it on",
    scan: "On your phone, open an authenticator app, such as Google Authenticator or 1Password. Add an account and scan this. Keep it to yourself.",
    qr: "QR code for your authenticator app",
    cantScan: "Can’t scan it?",
    keyLead: "In the app, choose to enter a setup key. In Google Authenticator that’s + and then “Enter a setup key”. Type this key without the spaces, and keep “Time based”.",
    keySigns: "It has only the letters A to Z and the digits 2 to 7. So a round sign is always the letter O, and a straight one is the letter I.",
    keyName: "Key for the app",
    open: "On your phone now? Open it in your app",
    digits: "The 6 digits your app shows",
    confirm: "Turn it on",
    cancel: "Cancel",
    saved: "The authenticator app is on",
  },
} as const;
