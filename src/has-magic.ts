import { Minimatch } from 'minimatch'
import { type GlobOptions, nocaseMagicOnly } from './glob.js'
import { bare, ownOptions } from './options.js'

/**
 * Return true if the patterns provided contain any magic glob characters,
 * given the options provided.
 *
 * Brace expansion is not considered "magic" unless the `magicalBraces` option
 * is set, as brace expansion just turns one string into an array of strings.
 * So a pattern like `'x{a,b}y'` would return `false`, because `'xay'` and
 * `'xby'` both do not contain any magic glob characters, and it's treated the
 * same as if you had called it on `['xay', 'xby']`. When `magicalBraces:true`
 * is in the options, brace expansion _is_ treated as a pattern having magic.
 */
export const hasMagic = (
  pattern: string | string[],
  options: GlobOptions = {},
): boolean => {
  options = ownOptions(options)
  const matchOptions = bare(options, {
    nocase: options.nocase ?? options.scurry?.nocase,
    nocaseMagicOnly: nocaseMagicOnly(options.platform),
    nocomment: true,
    nonegate: true,
  })
  for (const p of Array.isArray(pattern) ? pattern : [pattern]) {
    if (new Minimatch(p, matchOptions).hasMagic()) return true
  }
  return false
}
