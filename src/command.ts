import { Option, type OptionConfig } from './option.ts'
import { runtimeInfo } from './runtime.ts'
import {
  CACError,
  findAllBrackets,
  findLongest,
  padRight,
  removeBrackets,
} from './utils.ts'
import type { CAC } from './cac.ts'

interface CommandArg {
  required: boolean
  value: string
  variadic: boolean
}

interface HelpSection {
  title?: string
  body: string
}

interface CommandConfig {
  allowUnknownOptions?: boolean
  ignoreOptionDefaultValue?: boolean
}

type HelpCallback = (sections: HelpSection[]) => void | HelpSection[]

type CommandExample = ((bin: string) => string) | string

export class Command {
  rawName: string
  description: string
  config: CommandConfig
  cli: CAC

  options: Option[]
  aliasNames: string[]
  /* Parsed command name */
  name: string
  args: CommandArg[]
  commandAction?: (...args: any[]) => any
  usageText?: string
  versionNumber?: string
  examples: CommandExample[]
  helpCallback?: HelpCallback
  globalCommand?: GlobalCommand

  constructor(
    rawName: string,
    description: string,
    config: CommandConfig | undefined = {},
    cli: CAC,
  ) {
    this.rawName = rawName
    this.description = description
    this.config = config
    this.cli = cli

    this.options = []
    this.aliasNames = []
    this.name = removeBrackets(rawName)
    this.args = findAllBrackets(rawName)
    this.examples = []
  }

  usage(text: string): this {
    this.usageText = text
    return this
  }

  allowUnknownOptions(): this {
    this.config.allowUnknownOptions = true
    return this
  }

  ignoreOptionDefaultValue(): this {
    this.config.ignoreOptionDefaultValue = true
    return this
  }

  version(version: string, customFlags = '-v, --version'): this {
    this.versionNumber = version
    this.option(customFlags, 'Display version number')
    return this
  }

  example(example: CommandExample): this {
    this.examples.push(example)
    return this
  }

  /**
   * Add a option for this command
   * @param rawName Raw option name(s)
   * @param description Option description
   * @param config Option config
   */
  option(rawName: string, description: string, config?: OptionConfig): this {
    const option = new Option(rawName, description, config)
    this.options.push(option)
    return this
  }

  alias(name: string): this {
    this.aliasNames.push(name)
    return this
  }

  action(callback: (...args: any[]) => any): this {
    this.commandAction = callback
    return this
  }

  /**
   * Check if a command name is matched by this command
   * @param name Command name
   */
  isMatched(name: string): boolean {
    return this.name === name || this.aliasNames.includes(name)
  }

  get isDefaultCommand(): boolean {
    return this.name === '' || this.aliasNames.includes('!')
  }

  get isGlobalCommand(): boolean {
    return this instanceof GlobalCommand
  }

  /**
   * Check if an option is registered in this command
   * @param name Option name
   */
  hasOption(name: string): Option | undefined {
    name = name.split('.', 1)[0]
    return this.options.find((option) => {
      return option.names.includes(name)
    })
  }

  outputHelp(): void {
    const { name, commands } = this.cli
    const {
      versionNumber,
      options: globalOptions,
      helpCallback,
    } = this.cli.globalCommand

    let sections: HelpSection[] = [
      {
        body: `${name}${versionNumber ? `/${versionNumber}` : ''}`,
      },
    ]

    sections.push({
      title: 'Usage',
      body: `  $ ${name} ${this.usageText || this.rawName}`,
    })

    const showCommands =
      (this.isGlobalCommand || this.isDefaultCommand) && commands.length > 0

    if (showCommands) {
      const longestCommandName = findLongest(
        commands.map((command) => command.rawName),
      )
      sections.push(
        {
          title: 'Commands',
          body: commands
            .map((command) => {
              return `  ${padRight(
                command.rawName,
                longestCommandName.length,
              )}  ${command.description}`
            })
            .join('\n'),
        },
        {
          title: `For more info, run any command with the \`--help\` flag`,
          body: commands
            .map(
              (command) =>
                `  $ ${name}${
                  command.name === '' ? '' : ` ${command.name}`
                } --help`,
            )
            .join('\n'),
        },
      )
    }

    let options = this.isGlobalCommand
      ? globalOptions
      : [...this.options, ...(globalOptions || [])]
    if (!this.isGlobalCommand && !this.isDefaultCommand) {
      options = options.filter((option) => option.name !== 'version')
    }
    if (options.length > 0) {
      const longestOptionName = findLongest(
        options.map((option) => option.rawName),
      )
      sections.push({
        title: 'Options',
        body: options
          .map((option) => {
            return `  ${padRight(option.rawName, longestOptionName.length)}  ${
              option.description
            } ${
              option.config.default === undefined
                ? ''
                : `(default: ${option.config.default})`
            }`
          })
          .join('\n'),
      })
    }

    if (this.examples.length > 0) {
      sections.push({
        title: 'Examples',
        body: this.examples
          .map((example) => {
            if (typeof example === 'function') {
              return example(name)
            }
            return example
          })
          .join('\n'),
      })
    }

    if (helpCallback) {
      sections = helpCallback(sections) || sections
    }

    console.info(
      sections
        .map((section) => {
          return section.title
            ? `${section.title}:\n${section.body}`
            : section.body
        })
        .join('\n\n'),
    )
  }

  outputVersion(): void {
    const { name } = this.cli
    const { versionNumber } = this.cli.globalCommand
    if (versionNumber) {
      console.info(`${name}/${versionNumber} ${runtimeInfo}`)
    }
  }

  checkRequiredArgs(): void {
    const minimalArgsCount = this.args.filter((arg) => arg.required).length

    if (this.cli.args.length < minimalArgsCount) {
      throw new CACError(
        `missing required args for command \`${this.rawName}\``,
      )
    }
  }

  /**
   * Check if the parsed options contain any unknown options
   *
   * Exit and output error when true
   */
  checkUnknownOptions(): void {
    const { options, globalCommand } = this.cli

    if (!this.config.allowUnknownOptions) {
      for (const name of Object.keys(options)) {
        if (
          name !== '--' &&
          !this.hasOption(name) &&
          !globalCommand.hasOption(name)
        ) {
          const knownNames = [
            ...this.options,
            ...globalCommand.options,
          ].flatMap((option) => option.names)
          const suggestion = findSimilarName(name, knownNames)
          throw new CACError(
            `Unknown option \`${formatOptionName(name)}\`${
              suggestion
                ? `, did you mean \`${formatOptionName(suggestion)}\`?`
                : ''
            }`,
          )
        }
      }
    }
  }

  /**
   * Check if the required string-type options exist
   */
  checkOptionValue(): void {
    const { options: parsedOptions, globalCommand } = this.cli
    const options = [...globalCommand.options, ...this.options]
    for (const option of options) {
      const value = parsedOptions[option.name.split('.', 1)[0]]
      // Check required option value
      if (option.required) {
        const hasNegated = options.some(
          (o) => o.negated && o.names.includes(option.name),
        )
        if (value === true || (value === false && !hasNegated)) {
          throw new CACError(`option \`${option.rawName}\` value is missing`)
        }
      }
    }
  }

  /**
   * Check if the number of args is more than expected
   */
  checkUnusedArgs(): void {
    const hasVariadicArg = this.args.some((arg) => arg.variadic)
    const maximumArgsCount = hasVariadicArg ? Infinity : this.args.length

    if (maximumArgsCount < this.cli.args.length) {
      const argsString = this.cli.args
        .slice(maximumArgsCount)
        .map((arg) => `\`${arg}\``)
        .join(', ')
      throw new CACError(`Unused args: ${argsString}`)
    }
  }
}

function formatOptionName(name: string): string {
  return name.length > 1 ? `--${name}` : `-${name}`
}

/**
 * Find the known option name closest to an unknown one, so a typo like
 * `--confg` can suggest `--config`. Returns nothing when no name is
 * close enough for the suggestion to be useful.
 */
function findSimilarName(
  name: string,
  knownNames: string[],
): string | undefined {
  let best: string | undefined
  let bestDistance = Infinity
  for (const knownName of knownNames) {
    const distance = editDistance(name, knownName)
    if (distance < bestDistance) {
      best = knownName
      bestDistance = distance
    }
  }
  if (!best) return undefined
  const maxDistance = best.length >= 4 ? 2 : 1
  return bestDistance <= maxDistance ? best : undefined
}

function editDistance(a: string, b: string): number {
  const distances = Array.from({ length: a.length + 1 }, (_, i) => i)
  for (let j = 1; j <= b.length; j++) {
    let previous = distances[0]
    distances[0] = j
    for (let i = 1; i <= a.length; i++) {
      const current = distances[i]
      distances[i] = Math.min(
        distances[i] + 1,
        distances[i - 1] + 1,
        previous + (a[i - 1] === b[j - 1] ? 0 : 1),
      )
      previous = current
    }
  }
  return distances[a.length]
}

export class GlobalCommand extends Command {
  constructor(cli: CAC) {
    super('@@global@@', '', {}, cli)
  }
}

export type { CommandConfig, CommandExample, HelpCallback }
