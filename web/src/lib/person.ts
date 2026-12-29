/** A word a person can be called by: letters, with a hyphen, an apostrophe or a dot in it. Not an email address, a sign-in name with a digit, or an ID. */
const CALLED = /^\p{L}[\p{L}\p{M}'’-]*\.?$/u;

/**
 * The first name of who is signed in, for a greeting; nothing when AWS sent no real name. The console server then gives the sign-in name, the
 * email address or the ID in its place (signin/providers.py), and nobody is greeted by one of those.
 */
export function firstName(name?: string): string | undefined {
  const words = (name ?? "").trim().split(/\s+/);
  return words.every((w) => !/[@\d]/.test(w)) && CALLED.test(words[0]) ? words[0] : undefined;
}
