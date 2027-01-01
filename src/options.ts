// Read options so that a property that other code added to
// Object.prototype is never used as an option.

import type { GlobOptions } from './glob.js'

// Every option name. The type makes a missing name a compile error.
const optionNames: Record<keyof GlobOptions, true> = {
  absolute: true,
  allowWindowsEscape: true,
  braceExpandMax: true,
  cwd: true,
  dot: true,
  dotRelative: true,
  follow: true,
  fs: true,
  ignore: true,
  includeChildMatches: true,
  magicalBraces: true,
  mark: true,
  matchBase: true,
  maxDepth: true,
  nobrace: true,
  nocase: true,
  nodir: true,
  noext: true,
  noglobstar: true,
  normalize: true,
  platform: true,
  posix: true,
  realpath: true,
  root: true,
  scurry: true,
  signal: true,
  stat: true,
  windowsPathsNoEscape: true,
  withFileTypes: true,
}
const names = Object.keys(optionNames)

/**
 * Copy the own enumerable properties of the objects to an object
 * that has no prototype.
 *
 * The copy is made as a plain object, and then its prototype is
 * removed. V8 keeps that object in fast mode. An object from
 * `Object.create(null)` or `{ __proto__: null }` is in dictionary
 * mode, which makes each read of an option in the walk slower.
 */
export const bare = <A extends object, B extends object = object>(
  a: A,
  b?: B,
): A & B => Object.setPrototypeOf({ ...a, ...b }, null)

/**
 * A copy of the options that has no prototype. It has the own
 * properties of the object, and each option that the object gets from
 * a class, or from a prototype that the caller made. It has nothing
 * from the end of the prototype chain, which is `Object.prototype`.
 */
export const ownOptions = <T extends object>(opts: T): T => {
  const from = opts as Record<string, unknown>
  const own = bare(from)
  // own properties that are not enumerable
  for (const k of Object.getOwnPropertyNames(opts)) {
    if (!(k in own)) own[k] = from[k]
  }
  // The end of the chain has no prototype, and it is not read.
  for (
    let o: object | null = Object.getPrototypeOf(opts),
      next: object | null;
    o && (next = Object.getPrototypeOf(o));
    o = next
  ) {
    for (const k of names) {
      if (!(k in own) && Object.hasOwn(o, k)) own[k] = from[k]
    }
  }
  return own as T
}
