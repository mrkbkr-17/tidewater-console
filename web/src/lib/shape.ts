// The first look at an answer whose form nobody promised: whether it is an object at all, before a page reads its parts.

/** An object of which nothing more is known yet. */
export type Obj = Record<string, unknown>;

/** Whether this is an object with parts: no list and not null. */
export const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
/** The object, or an empty one, so that its parts can be asked for either way. */
export const obj = (v: unknown): Obj => (isObj(v) ? v : {});

/** Words out of an answer; "" for anything else. `trim`: without the spaces around them. `max`: cut there, after the trim. */
export const textIn = (v: unknown, { trim, max }: { trim: boolean; max?: number }): string => (typeof v === "string" ? (trim ? v.trim() : v).slice(0, max) : "");
/** Words of a tool for one of its screens: as sent, cut at 1,000 letters where the part names no other length. */
export const sentIn = (v: unknown, max = 1000): string => textIn(v, { trim: false, max });
/** Words that say something, without the spaces around them; undefined for anything else, so that a part can be left out. */
export const wordIn = (v: unknown): string | undefined => textIn(v, { trim: true }) || undefined;
/** The items of a list, at most `max` of them; none for anything else. */
export const listIn = (v: unknown, max?: number): unknown[] => (Array.isArray(v) ? v.slice(0, max) : []);
/** The words of a list; what is empty or no words is left out. */
export const textsIn = (v: unknown, rules: { trim: boolean; max?: number }): string[] => listIn(v).map((x) => textIn(x, rules)).filter(Boolean);
/** The objects of a list, at most `max` of them; anything else in it is left out first and does not count. */
export const objsIn = (v: unknown, max?: number): Obj[] => (Array.isArray(v) ? v.filter(isObj).slice(0, max) : []);
/** What `make` reads out of the first `max` items; one it can't read (null) is left out. An item that is no object comes to it as an empty one. */
export const eachIn = <T,>(v: unknown, make: (item: Obj) => T | null | undefined, max?: number): T[] =>
  listIn(v, max).map((x) => make(obj(x))).filter((x): x is T => x !== null && x !== undefined);
