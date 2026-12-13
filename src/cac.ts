import {
  Command,
  GlobalCommand,
  type CommandConfig,
  type CommandExample,
  type HelpCallback,
} from './command.ts'
import { mri } from './mri.ts'
import { getRuntimeProcessArgs } from './runtime.ts'
import {
  camelcaseOptionName,
  getFileName,
  getMriOptions,
  setByType,
  setDotProp,
} from './utils.ts'
import type { OptionConfig } from './option.ts'

interface ParsedArgv {
  args: ReadonlyArray<string>
  options: {
    [k: string]: any
  }
}

const parseGenerations = new WeakMap<CAC, number>()

export class CAC extends EventTarget {
  /** The program name to display in help and version message */
  name: string
  commands: Command[]
  globalCommand: GlobalCommand
  matchedCommand?: Command
  matchedCommandName?: string
  /**
   * Raw CLI arguments
   */
  rawArgs: string[]
  /**
   * Parsed CLI arguments
   */
  args: ParsedArgv['args']
  /**
   * Parsed CLI options, camelCased
   */
  options: ParsedArgv['options']

  showHelpOnExit?: boolean
  showVersionOnExit?: boolean

  /**
   * @param name The program name to display in help and version message
   */
  constructor(name = '') {
    super()
    this.name = name
    this.commands = []
    this.rawArgs = []
    this.args = []
    this.options = {}
    this.globalCommand = new GlobalCommand(this)
    this.globalCommand.usage('<command> [options]')
  }

  /**
   * Add a global usage text.
   *
   * This is not used by sub-commands.
   */
  usage(text: string): this {
    this.globalCommand.usage(text)
    return this
  }

  /**
   * Add a sub-command
   */
  command(
    rawName: string,
    description?: string,
    config?: CommandConfig,
  ): Command {
    const command = new Command(rawName, description || '', config, this)
    command.globalCommand = this.globalCommand
    this.commands.push(command)
    return command
  }

  /**
   * Add a global CLI option.
   *
   * Which is also applied to sub-commands.
   */
  option(rawName: string, description: string, config?: OptionConfig): this {
    this.globalCommand.option(rawName, description, config)
    return this
  }

  /**
   * Show help message when `-h, --help` flags appear.
   *
   */
  help(callback?: HelpCallback): this {
    this.globalCommand.option('-h, --help', 'Display this message')
    this.globalCommand.helpCallback = callback
    this.showHelpOnExit = true
    return this
  }

  /**
   * Show version number when `-v, --version` flags appear.
   *
   */
  version(version: string, customFlags = '-v, --version'): this {
    this.globalCommand.version(version, customFlags)
    this.showVersionOnExit = true
    return this
  }

  /**
   * Add a global example.
   *
   * This example added here will not be used by sub-commands.
   */
  example(example: CommandExample): this {
    this.globalCommand.example(example)
    return this
  }

  /**
   * Output the corresponding help message
   * When a sub-command is matched, output the help message for the command
   * Otherwise output the global one.
   *
   */
  outputHelp(): void {
    if (this.matchedCommand) {
      this.matchedCommand.outputHelp()
    } else {
      this.globalCommand.outputHelp()
    }
  }

  /**
   * Output the version number.
   *
   */
  outputVersion(): void {
    this.globalCommand.outputVersion()
  }

  private setParsedInfo(
    { args, options }: ParsedArgv,
    matchedCommand?: Command,
    matchedCommandName?: string,
  ) {
    this.args = args
    this.options = options
    this.matchedCommand = matchedCommand
    this.matchedCommandName = matchedCommandName || undefined
    return this
  }

  unsetMatchedCommand(): void {
    this.matchedCommand = undefined
    this.matchedCommandName = undefined
  }

  /**
   * Parse argv
   */
  parse(
    argv?: string[],
    {
      run = true,
    }: {
      /** Whether to run the action for matched command */
      run?: boolean | undefined
    } = {},
  ): ParsedArgv {
    const generation = (parseGenerations.get(this) ?? 0) + 1
    parseGenerations.set(this, generation)
    this.rawArgs = []
    this.args = []
    this.options = {}
    this.unsetMatchedCommand()

    if (!argv) {
      const runtimeProcessArgs = getRuntimeProcessArgs()
      if (!runtimeProcessArgs) {
        throw new Error(
          'No argv provided and runtime process argv is not available.',
        )
      }
      argv = runtimeProcessArgs
    }

    const resolvedArgv = argv
    this.rawArgs = resolvedArgv
    if (!this.name) {
      this.name = resolvedArgv[1] ? getFileName(resolvedArgv[1]) : 'cli'
    }

    const parseArgs = (command?: Command): ParsedArgv | undefined => {
      const parsed = this.mri(resolvedArgv.slice(2), command)
      return parseGenerations.get(this) === generation ? parsed : undefined
    }

    let shouldParse = true

    // Search sub-commands
    for (const command of this.commands) {
      const parsed = parseArgs(command)
      if (!parsed) {
        return { args: this.args, options: this.options }
      }

      const commandName = parsed.args[0]
      if (command.isMatched(commandName)) {
        shouldParse = false
        const parsedInfo = {
          ...parsed,
          args: parsed.args.slice(1),
        }
        this.setParsedInfo(parsedInfo, command, commandName)
        this.dispatchEvent(
          new CustomEvent(`command:${commandName}`, { detail: command }),
        )
        if (parseGenerations.get(this) !== generation) {
          return { args: this.args, options: this.options }
        }
      }
    }

    if (shouldParse) {
      // Search the default command
      for (const command of this.commands) {
        if (command.isDefaultCommand) {
          shouldParse = false
          const parsed = parseArgs(command)
          if (!parsed) {
            return { args: this.args, options: this.options }
          }
          this.setParsedInfo(parsed, command)
          this.dispatchEvent(new CustomEvent('command:!', { detail: command }))
          if (parseGenerations.get(this) !== generation) {
            return { args: this.args, options: this.options }
          }
        }
      }
    }

    if (shouldParse) {
      const parsed = parseArgs()
      if (!parsed) {
        return { args: this.args, options: this.options }
      }
      this.setParsedInfo(parsed)
    }

    if (this.options.help && this.showHelpOnExit) {
      this.outputHelp()
      if (parseGenerations.get(this) !== generation) {
        return { args: this.args, options: this.options }
      }
      run = false
      this.unsetMatchedCommand()
    }

    if (
      this.options.version &&
      this.showVersionOnExit &&
      this.matchedCommandName == null
    ) {
      this.outputVersion()
      run = false
      this.unsetMatchedCommand()
    }

    const parsedArgv = { args: this.args, options: this.options }

    if (run) {
      this.runMatchedCommand()
    }

    if (
      parseGenerations.get(this) === generation &&
      !this.matchedCommand &&
      this.args[0]
    ) {
      this.dispatchEvent(new CustomEvent('command:*', { detail: this.args[0] }))
    }

    return parsedArgv
  }

  private mri(
    argv: string[],
    /** Matched command */ command?: Command,
  ): ParsedArgv {
    // All added options
    const cliOptions = [
      ...this.globalCommand.options,
      ...(command ? command.options : []),
    ]
    const mriOptions = getMriOptions(cliOptions)

    // Extract everything after `--` since mri doesn't support it
    let argsAfterDoubleDashes: string[] = []
    const doubleDashesIndex = argv.indexOf('--')
    if (doubleDashesIndex !== -1) {
      argsAfterDoubleDashes = argv.slice(doubleDashesIndex + 1)
      argv = argv.slice(0, doubleDashesIndex)
    }

    let parsed: Record<string, any> = mri(argv, mriOptions)
    parsed = Object.keys(parsed).reduce(
      (res, name) => {
        return {
          ...res,
          [camelcaseOptionName(name)]: parsed[name],
        }
      },
      { _: [] },
    )

    const args = parsed._

    const options: { [k: string]: any } = {
      '--': argsAfterDoubleDashes,
    }

    // Set option default value
    const ignoreDefault =
      command && command.config.ignoreOptionDefaultValue
        ? command.config.ignoreOptionDefaultValue
        : this.globalCommand.config.ignoreOptionDefaultValue

    const transforms = Object.create(null)

    for (const cliOption of cliOptions) {
      if (!ignoreDefault && cliOption.config.default !== undefined) {
        for (const name of cliOption.names) {
          options[name] = cliOption.config.default
        }
      }

      // If options type is defined
      if (
        Array.isArray(cliOption.config.type) &&
        transforms[cliOption.name] === undefined
      ) {
        transforms[cliOption.name] = Object.create(null)

        transforms[cliOption.name].shouldTransform = true
        transforms[cliOption.name].transformFunction = cliOption.config.type[0]
      }
    }

    // Set option values (support dot-nested property name)
    for (const [key, value] of Object.entries(parsed)) {
      if (key !== '_') {
        const keys = key.split('.')
        setDotProp(options, keys, value)
        setByType(options, transforms)
      }
    }

    return {
      args,
      options,
    }
  }

  runMatchedCommand(): any {
    const { args, options, matchedCommand: command } = this

    if (!command || !command.commandAction) return

    command.checkUnknownOptions()

    command.checkOptionValue()

    command.checkRequiredArgs()

    command.checkUnusedArgs()

    const actionArgs: any[] = []
    command.args.forEach((arg, index) => {
      if (arg.variadic) {
        actionArgs.push(args.slice(index))
      } else {
        actionArgs.push(args[index])
      }
    })
    actionArgs.push(options)
    return command.commandAction.apply(this, actionArgs)
  }
}
