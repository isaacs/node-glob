import { escape as minimatchEscape, unescape } from 'minimatch'
import type { Path } from 'path-scurry'
import type {
  GlobOptions,
  GlobOptionsWithFileTypesFalse,
  GlobOptionsWithFileTypesTrue,
  GlobOptionsWithFileTypesUnset,
} from './glob.js'
import { Glob } from './glob.js'
import { hasMagic } from './has-magic.js'
import { bare, ownOptions } from './options.js'

export { unescape } from 'minimatch'

/**
 * Escape all magic characters in a glob pattern, so that it will
 * only ever match literal strings.
 *
 * Braces are escaped as well, because glob expands `{a,b}` brace
 * sets by default, so an unescaped `{a,b}` would match `a` and `b`
 * rather than the literal string. They are left alone only when
 * `nobrace` is set (so they are not magic) or when
 * `magicalBraces: false` is passed explicitly.
 */
export const escape = (pattern: string, options: GlobOptions = {}) => {
  options = ownOptions(options)
  return minimatchEscape(
    pattern,
    bare({
      windowsPathsNoEscape: options.windowsPathsNoEscape,
      allowWindowsEscape: options.allowWindowsEscape,
      magicalBraces: options.magicalBraces ?? !options.nobrace,
    }),
  )
}
export type { Form } from 'minimatch'
export type {
  FSOption,
  Path,
  WalkOptions,
  WalkOptionsWithFileTypesTrue,
  WalkOptionsWithFileTypesUnset,
} from 'path-scurry'
export { Glob } from './glob.js'
export type {
  GlobOptions,
  GlobOptionsWithFileTypesFalse,
  GlobOptionsWithFileTypesTrue,
  GlobOptionsWithFileTypesUnset,
} from './glob.js'
export { hasMagic } from './has-magic.js'
export { Ignore } from './ignore.js'
export type { IgnoreLike } from './ignore.js'

/**
 * Synchronous form of {@link glob}
 */
export function globSync(
  pattern: string | string[],
  options: GlobOptionsWithFileTypesFalse,
): string[]
export function globSync(
  pattern: string | string[],
  options: GlobOptionsWithFileTypesTrue,
): Path[]
export function globSync(
  pattern: string | string[],
  options?: GlobOptionsWithFileTypesUnset | undefined,
): string[]
export function globSync(
  pattern: string | string[],
  options: GlobOptions,
): Path[] | string[]
export function globSync(
  pattern: string | string[],
  options: GlobOptions = {},
) {
  return new Glob(pattern, options).walkSync()
}

/**
 * Perform an asynchronous glob search for the pattern(s) specified. Returns
 * [Path](https://isaacs.github.io/path-scurry/classes/PathBase) objects if the
 * {@link GlobOptions.withFileTypes | withFileTypes} option is set to `true`.
 * See {@link GlobOptions} for full option descriptions.
 */
async function glob_(
  pattern: string | string[],
  options?: GlobOptionsWithFileTypesUnset | undefined,
): Promise<string[]>
async function glob_(
  pattern: string | string[],
  options: GlobOptionsWithFileTypesTrue,
): Promise<Path[]>
async function glob_(
  pattern: string | string[],
  options: GlobOptionsWithFileTypesFalse,
): Promise<string[]>
async function glob_(
  pattern: string | string[],
  options: GlobOptions,
): Promise<Path[] | string[]>
async function glob_(
  pattern: string | string[],
  options: GlobOptions = {},
) {
  return new Glob(pattern, options).walk()
}

/**
 * Return a sync iterator for walking glob pattern matches.
 */
export function globIterateSync(
  pattern: string | string[],
  options?: GlobOptionsWithFileTypesUnset | undefined,
): IterableIterator<string>
export function globIterateSync(
  pattern: string | string[],
  options: GlobOptionsWithFileTypesTrue,
): IterableIterator<Path>
export function globIterateSync(
  pattern: string | string[],
  options: GlobOptionsWithFileTypesFalse,
): IterableIterator<string>
export function globIterateSync(
  pattern: string | string[],
  options: GlobOptions,
): IterableIterator<Path> | IterableIterator<string>
export function globIterateSync(
  pattern: string | string[],
  options: GlobOptions = {},
) {
  return new Glob(pattern, options).iterateSync()
}

/**
 * Return an async iterator for walking glob pattern matches.
 */
export function globIterate(
  pattern: string | string[],
  options?: GlobOptionsWithFileTypesUnset | undefined,
): AsyncIterableIterator<string>
export function globIterate(
  pattern: string | string[],
  options: GlobOptionsWithFileTypesTrue,
): AsyncIterableIterator<Path>
export function globIterate(
  pattern: string | string[],
  options: GlobOptionsWithFileTypesFalse,
): AsyncIterableIterator<string>
export function globIterate(
  pattern: string | string[],
  options: GlobOptions,
): AsyncIterableIterator<Path> | AsyncIterableIterator<string>
export function globIterate(
  pattern: string | string[],
  options: GlobOptions = {},
) {
  return new Glob(pattern, options).iterate()
}

// aliases: glob.sync.iterate() glob.iterate.sync() glob.sync() etc
export const iterateSync = globIterateSync
export const iterate = Object.assign(globIterate, {
  sync: globIterateSync,
})
export const sync = Object.assign(globSync, {
  iterate: globIterateSync,
})

export const glob = Object.assign(glob_, {
  glob: glob_,
  globSync,
  sync,
  globIterate,
  iterate,
  globIterateSync,
  iterateSync,
  Glob,
  hasMagic,
  escape,
  unescape,
})
glob.glob = glob
