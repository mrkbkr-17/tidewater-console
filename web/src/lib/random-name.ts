/** A name nobody can guess, in letters a to f and digits, two for each byte. The server checks the length of some: 16 bytes for one press,
 *  12 for a window of the browser, 8 for a window that is opened. */
export const randomName = (bytes = 16): string => Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (b) => b.toString(16).padStart(2, "0")).join("");
