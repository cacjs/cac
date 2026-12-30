import type { MriOptions } from './mri.ts'
import type { Option } from './option.ts'

const BRACKETS_AND_REST_RE = /[<[].+/
const FILE_NAME_RE = /([^\\/]+)$/

export function removeBrackets(v: string): string {
  return v.replace(BRACKETS_AND_REST_RE, '').trim()
}

export function findAllBrackets(v: string): {
  required: boolean
  value: string
  variadic: boolean
}[] {
  const ANGLED_BRACKET_RE_GLOBAL = /<([^>]+)>/g
  const SQUARE_BRACKET_RE_GLOBAL = /\[([^\]]+)\]/g

  const res = []

  const parse = (match: string[]) => {
    let variadic = false
    let value = match[1]
    if (value.startsWith('...')) {
      value = value.slice(3)
      variadic = true
    }
    return {
      required: match[0].startsWith('<'),
      value,
      variadic,
    }
  }

  let angledMatch
  while ((angledMatch = ANGLED_BRACKET_RE_GLOBAL.exec(v))) {
    res.push(parse(angledMatch))
  }

  let squareMatch
  while ((squareMatch = SQUARE_BRACKET_RE_GLOBAL.exec(v))) {
    res.push(parse(squareMatch))
  }

  return res
}

export function getMriOptions(options: Option[]): MriOptions {
  // `alias` is looked up by user-provided option names inside mri,
  // so it must not inherit from `Object.prototype`
  const result: MriOptions = {
    alias: Object.create(null),
    boolean: [],
    string: [],
  }

  for (const [index, option] of options.entries()) {
    // We do not set default values in mri options
    // Since its type (typeof) will be used to cast parsed arguments.
    // Which mean `--foo foo` will be parsed as `{foo: true}` if we have `{default:{foo: true}}`
    // Set alias
    if (option.names.length > 1) {
      result.alias[option.names[0]] = option.names.slice(1)
    }
    // Set string: an option declared with `type: [String]` must keep
    // its raw text — mri's numeric coercion would otherwise drop
    // leading zeros (e.g. "01234" -> 1234) before the transform runs.
    if (option.config.type?.[0] === String) {
      result.string.push(...option.names)
    }
    // Set boolean
    if (option.isBoolean) {
      if (option.negated) {
        // For negated option
        // We only set it to `boolean` type when there's no string-type option with the same name
        const hasStringTypeOption = options.some((o, i) => {
          return (
            i !== index &&
            o.names.some((name) => option.names.includes(name)) &&
            typeof o.required === 'boolean'
          )
        })
        if (!hasStringTypeOption) {
          result.boolean.push(option.names[0])
        }
      } else {
        result.boolean.push(option.names[0])
      }
    }
  }

  return result
}

export function findLongest(arr: string[]): string {
  return arr.sort((a, b) => b.length - a.length)[0]
}

export function padRight(str: string, length: number): string {
  return str.length >= length ? str : `${str}${' '.repeat(length - str.length)}`
}

export function camelcase(input: string): string {
  return input.replaceAll(/([a-z])-([a-z])/g, (_, p1, p2) => {
    return p1 + p2.toUpperCase()
  })
}

const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

export function setDotProp(
  obj: Record<string, any>,
  keys: string[],
  val: any,
): void {
  // Ignore option names that could reach the prototype chain,
  // otherwise `--__proto__.isAdmin` would pollute `Object.prototype`
  if (keys.some((key) => UNSAFE_KEYS.has(key))) return

  let current = obj

  for (let i = 0; i < keys.length; i++) {
    const key = keys[i]
    const isLastKey = i === keys.length - 1

    if (isLastKey) {
      current[key] = val
      return
    }

    // Inherited members (e.g. `toString`) are shared built-ins,
    // so descending into them would mutate global objects
    if (!Object.hasOwn(current, key) || current[key] == null) {
      const nextKey = keys[i + 1]
      const nextKeyIsArrayIndex = +nextKey > -1
      current[key] = nextKeyIsArrayIndex ? [] : {}
    }

    current = current[key]
  }
}

export function setByType(
  obj: { [k: string]: any },
  transforms: { [k: string]: any },
): void {
  for (const [key, transform] of Object.entries(transforms)) {
    // Only transform options that actually have a value,
    // otherwise an omitted option would become `[undefined]`
    if (transform.shouldTransform && key in obj) {
      obj[key] = [obj[key]].flat()

      if (typeof transform.transformFunction === 'function') {
        obj[key] = obj[key].map(transform.transformFunction)
      }
    }
  }
}

export function getFileName(input: string): string {
  const m = FILE_NAME_RE.exec(input)
  return m ? m[1] : ''
}

export function camelcaseOptionName(name: string): string {
  // Camelcase the option name
  // Don't camelcase anything after the dot `.`
  return name
    .split('.')
    .map((v, i) => {
      return i === 0 ? camelcase(v) : v
    })
    .join('.')
}

export class CACError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CACError'
    if (typeof Error.captureStackTrace !== 'function') {
      this.stack = new Error(message).stack
    }
  }
}
