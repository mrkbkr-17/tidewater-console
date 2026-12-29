// Shape of GET /api/v1/me (tidewater_console/app.py).

/** Who is signed in, what they may see and how this console is set up. Every page asks for it first. */
export interface Me {
  about?: { console: string; set?: string; channel?: string; parts?: Record<string, string>; problem?: string };
  /** The signed-in person (a made-up one in sample mode). */
  person: { id: string; name: string } | null;
  /** Console roles, mapped from the person's directory groups by a setting. */
  roles: string[];
  /** Only for somebody who is no admin: whom their own page names to ask. */
  ask?: string[];
  /** The role that sees every tool, its agent rows and the Now box (setting TIDEWATER_CONSOLE_TEAM_ROLE). */
  team_role: string;
  /** The label on every page; null when none is set. */
  environment: { name: string; is_prod: boolean } | null;
  /** The product name setting (TIDEWATER_CONSOLE_PRODUCT_NAME), shown in the menu and the page title. */
  product?: { name: string };
  /** The sign-in provider ("sample", "identity-center" or "entra"), or "owner" for the owner's own sign-in. */
  identity: string;
  signed_in: boolean;
  /** Sample mode: made-up people and stand-in tools, no cloud. */
  sample: boolean;
  /** Settings > AWS connection is served (setting TIDEWATER_CONSOLE_AWS_DISCONNECT_PAGE; on by default). */
  aws_disconnect_page?: boolean;
  /** Settings > AWS connection has the team's AWS sign-in address (console team, not in sample mode). */
  aws_address?: boolean;
  /** false: on the console team, but setup is somebody else's to run (the owner's), so its state is not asked for. Left out otherwise. */
  runs_setup?: boolean;
  /** The console's settings file is damaged: one plain line naming the file and the key (console team only). */
  settings_problem?: string;
  /** Links under Other screens in the menu (TIDEWATER_CONSOLE_OTHER_SCREENS; empty by default). */
  other_screens?: { label: string; url: string }[];
}
