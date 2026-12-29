// Where the shared parts find the console's server.

import type { Me } from "./types";

/** Every address of the server that the shared parts use. */
export interface Addresses {
  /** What every call for data begins with. */
  api: string;
  /** Who is signed in, and how that answer is read. */
  me: string;
  readMe: (answer: unknown) => Me;
  signOut: string;
  /** Shown after a sign-out in another tab. */
  signedOut: string;
  /** Sign in, and come back to this address. */
  signIn: (next: string) => string;
  /** Where to go when the page itself is too long an address to come back to. */
  home: string;
  /** What a tool answers through the server: its pages, its files, a person's sign-in to AWS. */
  tool: (plugin: string) => string;
}

export const at: Addresses = {
  api: "/api/",
  me: "/api/v1/me",
  readMe: (answer) => answer as Me,
  signOut: "/signin/sign-out",
  signedOut: "/signin/signed-out",
  signIn: (next) => "/signin/start?next=" + encodeURIComponent(next),
  home: "/app/",
  tool: (plugin) => `/api/v1/plugins/${encodeURIComponent(plugin)}`,
};
