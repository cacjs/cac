import path from 'node:path'
import process from 'node:process'
import { x } from 'tinyexec'
import { describe, expect, onTestFinished, test, vi } from 'vitest'
import cac from '../src/index.ts'

function example(file: string) {
  return path.relative(
    process.cwd(),
    path.join(import.meta.dirname, '../examples', file),
  )
}

function snapshotOutput({
  title,
  file,
  args,
}: {
  title: string
  file: string
  args?: string[]
}) {
  test(title, async () => {
    const { stdout } = await x('node', [example(file), ...(args || [])])
    expect(stdout).toMatchSnapshot(title)
  })
}

async function getOutput(file: string, args: string[] = []) {
  const { stdout } = await x('node', [example(file), ...(args || [])])
  return stdout
}

snapshotOutput({
  title: 'basic-usage',
  file: 'basic-usage.ts',
  args: ['foo', 'bar', '--type', 'ok', 'command'],
})

snapshotOutput({
  title: 'variadic-arguments',
  file: 'variadic-arguments.ts',
  args: ['--foo', 'build', 'a', 'b', 'c', 'd'],
})

snapshotOutput({
  title: 'ignore-default-value',
  file: 'ignore-default-value.ts',
  args: ['build'],
})

test('negated option', () => {
  const cli = cac()

  cli.option('--foo [foo]', 'Set foo').option('--no-foo', 'Disable foo')

  cli.option('--bar [bar]', 'Set bar').option('--no-bar', 'Disable bar')

  const { options } = cli.parse(['node', 'bin', '--foo', 'foo', '--bar'])
  expect(options).toEqual({
    '--': [],
    foo: 'foo',
    bar: true,
  })
})

test('double dashes', () => {
  const cli = cac()

  const { args, options } = cli.parse([
    'node',
    'bin',
    'foo',
    'bar',
    '--',
    'npm',
    'test',
  ])

  expect(args).toEqual(['foo', 'bar'])
  expect(options['--']).toEqual(['npm', 'test'])
})

test('default value for negated option', () => {
  const cli = cac()

  cli.option('--no-clear-screen', 'no clear screen')
  cli.option('--no-a-b, --no-c-d', 'desc')

  const { options } = cli.parse(`node bin`.split(' '))

  expect(options).toEqual({ '--': [], clearScreen: true, aB: true, cD: true })
})

test('negated option validation', () => {
  const cli = cac()

  cli.option('--config <config>', 'config file')
  cli.option('--no-config', 'no config file')

  const { options } = cli.parse(`node bin --no-config`.split(' '))

  cli.globalCommand.checkOptionValue()
  expect(options.config).toBe(false)
})

test('array types without transformFunction', () => {
  const cli = cac()

  cli
    .option(
      '--externals <external>',
      'Add externals(can be used for multiple times',
      {
        type: [],
      },
    )
    .option('--scale [level]', 'Scaling level')

  const { options: options1 } = cli.parse(
    `node bin --externals.env.prod production --scale`.split(' '),
  )
  expect(options1.externals).toEqual([{ env: { prod: 'production' } }])
  expect(options1.scale).toEqual(true)

  const { options: options2 } = cli.parse(
    `node bin --externals foo --externals bar`.split(' '),
  )
  expect(options2.externals).toEqual(['foo', 'bar'])

  const { options: options3 } = cli.parse(
    `node bin --externals.env foo --externals.env bar`.split(' '),
  )
  expect(options3.externals).toEqual([{ env: ['foo', 'bar'] }])
})

test('array types are left absent when the option is omitted', () => {
  const cli = cac()

  cli
    .option('--type <type>', 'Choose a project type', { default: 'node' })
    .option('--externals <external>', 'Add externals', { type: [] })

  const { options: options1 } = cli.parse(`node bin`.split(' '))
  expect(options1).not.toHaveProperty('externals')

  // An unrelated option must not materialize the omitted array option
  const { options: options2 } = cli.parse(`node bin --type node`.split(' '))
  expect(options2).not.toHaveProperty('externals')

  const { options: options3 } = cli.parse(
    `node bin --type node --externals foo`.split(' '),
  )
  expect(options3.externals).toEqual(['foo'])
})

test('array types with transformFunction', () => {
  const cli = cac()

  cli
    .command('build [entry]', 'Build your app')
    .option('--config <configFlie>', 'Use config file for building', {
      type: [String],
    })
    .option('--scale [level]', 'Scaling level')

  const { options } = cli.parse(
    `node bin build app.js --config config.js --scale`.split(' '),
  )
  expect(options.config).toEqual(['config.js'])
  expect(options.scale).toEqual(true)
})

test('throw on unknown options', () => {
  const cli = cac()

  cli
    .command('build [entry]', 'Build your app')
    .option('--foo-bar', 'foo bar')
    .option('--aB', 'ab')
    .action(() => {})

  expect(() => {
    cli.parse(`node bin build app.js --fooBar --a-b --xx`.split(' '))
  }).toThrowError('Unknown option `--xx`')
})

test('throw on unused args', () => {
  const cli = cac()

  cli.command('build [entry]', 'Build your app').action(() => {})

  expect(() => {
    cli.parse(`node bin build app.js foo bar`.split(' '))
  }).toThrowError('Unused args: `foo`, `bar`')
})

describe('--version in help message', () => {
  test('sub command', async () => {
    const output = await getOutput('help.ts', ['lint', '--help'])
    expect(output).not.toContain(`--version`)
  })

  test('default command', async () => {
    const output = await getOutput('help.ts', ['--help'])
    expect(output).toContain(`--version`)
  })
})

describe('default commands', () => {
  test('simple: empty call', async () => {
    const output = await getOutput('default-command.ts', [])
    expect(output).toContain('Did something!')
  })

  test('simple: name alias call', async () => {
    const output = await getOutput('default-command.ts', ['something'])
    expect(output).toContain('Did something!')
  })

  // See https://github.com/cacjs/cac/issues/151
  test('inverted: empty call', async () => {
    const output = await getOutput('default-command-inverted.ts', [])
    expect(output).toContain('Did something!')
  })

  test('inverted: name alias call', async () => {
    const output = await getOutput('default-command-inverted.ts', ['something'])
    expect(output).toContain('Did something!')
  })
})

test('ignore prototype polluting option names', () => {
  const cli = cac()

  const { options } = cli.parse(
    `node bin --__proto__.isAdmin --constructor.prototype.isAdmin --a.__proto__.isAdmin --a.constructor.prototype.isAdmin --constructor foo --prototype bar`.split(
      ' ',
    ),
  )

  expect(Object.prototype).not.toHaveProperty('isAdmin')
  expect(({} as any).isAdmin).toBeUndefined()
  expect(options).toEqual({ '--': [] })
})

test('ignore inherited members while parsing options', () => {
  // `--__proto__=x` used to swap the prototype of mri's result, so `--0=x`
  // read `Object.prototype` from it and `--0.0.polluted` wrote onto it.
  // The value conflict left behind still throws, same as `--a=1 --a.b=2`
  expect(() =>
    cac().parse(`node bin --__proto__=x --0=x --0.0.polluted=yes`.split(' ')),
  ).toThrow(TypeError)
  expect(({} as any).polluted).toBeUndefined()
  expect(([] as any).polluted).toBeUndefined()

  const { options } = cac().parse(
    `node bin --toString=x --valueOf.polluted=yes --a.hasOwnProperty.polluted=yes`.split(
      ' ',
    ),
  )

  expect((Object.prototype.valueOf as any).polluted).toBeUndefined()
  expect((Object.prototype.hasOwnProperty as any).polluted).toBeUndefined()
  expect(options).toEqual({
    '--': [],
    toString: 'x',
    valueOf: { polluted: 'yes' },
    a: { hasOwnProperty: { polluted: 'yes' } },
  })
})

test('dot-nested option names', () => {
  const cli = cac()

  const { options } = cli.parse(
    `node bin --foo.bar baz --list.0 a --list.1 b`.split(' '),
  )

  expect(options).toEqual({
    '--': [],
    foo: { bar: 'baz' },
    list: ['a', 'b'],
  })
})

// https://github.com/cacjs/cac/issues/158
// `process.argv` used to be captured when the module was imported. Runners
// such as vite-node load cac first (their own CLI uses it) and only then
// rewrite `process.argv` for the script, so a later `parse()` saw the stale
// array and treated the script file as a positional argument.
test('reads process.argv when called, not when imported', () => {
  const original = process.argv
  process.argv = ['node', 'cli.js', 'hello']

  const cli = cac('cli')
  cli.command('hello')
  const parsed = cli.parse(undefined, { run: false })
  expect(cli.rawArgs).toEqual(['node', 'cli.js', 'hello'])
  expect(cli.matchedCommandName).toBe('hello')
  expect(parsed.args).toEqual([])

  onTestFinished(() => {
    process.argv = original
  })
})

describe('reset parse state across repeated parse() calls', () => {
  test('unmatched command does not reuse previous matched command', () => {
    const cli = cac('cli')
    const buildAction = vi.fn()
    const unknownCommands: string[] = []

    cli.command('build [entry]', 'Build').action(buildAction)
    cli.addEventListener('command:*', (event) => {
      unknownCommands.push((event as CustomEvent<string>).detail)
    })

    cli.parse(['node', 'bin', 'build', 'app.ts'])
    expect(buildAction).toHaveBeenCalledTimes(1)
    expect(cli.matchedCommandName).toBe('build')

    const parsedUnknown = cli.parse(['node', 'bin', 'unknown'])
    expect(buildAction).toHaveBeenCalledTimes(1)
    expect(cli.matchedCommand).toBeUndefined()
    expect(cli.matchedCommandName).toBeUndefined()
    expect(parsedUnknown.args).toEqual(['unknown'])
    expect(unknownCommands).toEqual(['unknown'])

    const parsedEmpty = cli.parse(['node', 'bin'])
    expect(buildAction).toHaveBeenCalledTimes(1)
    expect(cli.matchedCommand).toBeUndefined()
    expect(cli.matchedCommandName).toBeUndefined()
    expect(parsedEmpty.args).toEqual([])
  })

  test('default command and --version clear previous subcommand name', () => {
    const cli = cac('cli')
    const buildAction = vi.fn()
    const defaultAction = vi.fn()
    const defaultEventNames: (string | undefined)[] = []
    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {})
    onTestFinished(() => infoSpy.mockRestore())

    cli.version('1.2.3')
    cli.command('build', 'Build').action(buildAction)
    const defaultCommand = cli
      .command('[...files]', 'Default')
      .action(defaultAction)
    cli.addEventListener('command:!', () => {
      defaultEventNames.push(cli.matchedCommandName)
    })

    cli.parse(['node', 'bin', 'build'])
    expect(buildAction).toHaveBeenCalledTimes(1)
    expect(cli.matchedCommandName).toBe('build')

    cli.parse(['node', 'bin', 'file.ts'])
    expect(defaultAction).toHaveBeenCalledTimes(1)
    expect(cli.matchedCommand).toBe(defaultCommand)
    expect(cli.matchedCommandName).toBeUndefined()
    expect(defaultEventNames).toEqual([undefined])

    cli.parse(['node', 'bin', 'build'])
    cli.parse(['node', 'bin', '--version'])
    expect(defaultAction).toHaveBeenCalledTimes(1)
    expect(infoSpy).toHaveBeenCalledTimes(1)
    expect(infoSpy.mock.calls[0][0]).toContain('cli/1.2.3')

    cli.parse(['node', 'bin', '', '--version'])
    expect(defaultAction).toHaveBeenCalledTimes(1)
    expect(infoSpy).toHaveBeenCalledTimes(2)
  })

  test('--version outputs version after a prior subcommand without a default command', () => {
    const cli = cac('cli')
    const buildAction = vi.fn()
    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {})
    onTestFinished(() => infoSpy.mockRestore())

    cli.version('2.0.0')
    cli.command('build', 'Build').action(buildAction)

    cli.parse(['node', 'bin', 'build'])
    expect(buildAction).toHaveBeenCalledTimes(1)

    cli.parse(['node', 'bin', '--version'])
    expect(buildAction).toHaveBeenCalledTimes(1)
    expect(infoSpy).toHaveBeenCalledTimes(1)
    expect(infoSpy.mock.calls[0][0]).toContain('cli/2.0.0')
  })

  test('--help outputs global help after a prior subcommand parse', () => {
    const cli = cac('cli')
    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {})
    onTestFinished(() => infoSpy.mockRestore())

    cli.help()
    cli
      .command('build', 'Build project')
      .option('--only-build', 'Build-only option')

    cli.parse(['node', 'bin', 'build'], { run: false })
    expect(cli.matchedCommandName).toBe('build')

    cli.parse(['node', 'bin', '--help'])
    expect(infoSpy).toHaveBeenCalledTimes(1)
    expect(infoSpy.mock.calls[0][0]).toContain('Commands:')
    expect(infoSpy.mock.calls[0][0]).not.toContain('--only-build')
  })

  test('failed parse does not leave previous parse state behind', () => {
    const cli = cac('cli')
    const buildAction = vi.fn()

    cli
      .command('build [entry]', 'Build')
      .option('--foo <val>', 'Foo option')
      .action(buildAction)

    cli.parse(['node', 'bin', 'build', 'app.ts', '--foo', 'bar'], {
      run: false,
    })
    expect(cli.matchedCommandName).toBe('build')

    expect(() => cli.parse(['node', 'bin', '--a=1', '--a.b=2'])).toThrow(
      TypeError,
    )
    expect(cli.matchedCommand).toBeUndefined()
    expect(cli.matchedCommandName).toBeUndefined()
    expect(cli.args).toEqual([])
    expect(cli.options).toEqual({})

    cli.runMatchedCommand()
    expect(buildAction).not.toHaveBeenCalled()
  })

  test('missing runtime argv clears previous parse state before throwing', () => {
    const cli = cac('cli')
    const buildAction = vi.fn()

    cli.command('build [entry]', 'Build').action(buildAction)
    cli.parse(['node', 'bin', 'build', 'app.ts'], { run: false })
    expect(cli.matchedCommandName).toBe('build')

    const original = process.argv
    try {
      process.argv = undefined as any
      expect(() => cli.parse()).toThrow(
        'No argv provided and runtime process argv is not available.',
      )
    } finally {
      process.argv = original
    }

    expect(cli.rawArgs).toEqual([])
    expect(cli.args).toEqual([])
    expect(cli.options).toEqual({})
    expect(cli.matchedCommand).toBeUndefined()
    expect(cli.matchedCommandName).toBeUndefined()

    cli.runMatchedCommand()
    expect(buildAction).not.toHaveBeenCalled()
  })

  test('re-entrant parse() does not duplicate wildcard events, help/version, or actions', () => {
    // 1. command:<name> listener -> unmatched inner parse
    const cli1 = cac('cli')
    const wildcards1: string[] = []
    cli1.command('build')
    cli1.addEventListener('command:build', () => {
      cli1.parse(['node', 'bin', 'oops'], { run: false })
    })
    cli1.addEventListener('command:*', (event) => {
      wildcards1.push((event as CustomEvent<string>).detail)
    })
    cli1.parse(['node', 'bin', 'build'], { run: false })
    expect(wildcards1).toEqual(['oops'])
    expect(cli1.matchedCommand).toBeUndefined()

    // 2. command:<name> listener -> matched inner parse with run: true, --help, --version
    const cli2 = cac('cli')
    const buildAction = vi.fn()
    const deployAction = vi.fn()
    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {})
    onTestFinished(() => infoSpy.mockRestore())

    cli2.help().version('1.0.0')
    cli2.command('build').action(buildAction)
    cli2.command('deploy').action(deployAction)
    cli2.addEventListener('command:build', () => {
      cli2.parse(['node', 'bin', 'deploy'])
    })
    cli2.parse(['node', 'bin', 'build'])
    expect(buildAction).not.toHaveBeenCalled()
    expect(deployAction).toHaveBeenCalledTimes(1)

    const cli3 = cac('cli')
    cli3.help().version('1.0.0')
    cli3.command('build')
    cli3.addEventListener('command:build', () => {
      cli3.parse(['node', 'bin', '--help'])
    })
    cli3.parse(['node', 'bin', 'build'])
    expect(infoSpy).toHaveBeenCalledTimes(1)

    const cli4 = cac('cli')
    cli4.version('1.0.0')
    cli4.command('build')
    cli4.addEventListener('command:build', () => {
      cli4.parse(['node', 'bin', '--version'])
    })
    cli4.parse(['node', 'bin', 'build'])
    expect(infoSpy).toHaveBeenCalledTimes(2)

    // 3. command:! (default command) listener -> inner parse with run: true
    const cli5 = cac('cli')
    const defaultAction5 = vi.fn()
    const deployAction5 = vi.fn()
    cli5.command('deploy').action(deployAction5)
    cli5.command('[...files]').action(defaultAction5)
    cli5.addEventListener('command:!', () => {
      cli5.parse(['node', 'bin', 'deploy'])
    })
    cli5.parse(['node', 'bin', 'file.ts'])
    expect(defaultAction5).not.toHaveBeenCalled()
    expect(deployAction5).toHaveBeenCalledTimes(1)

    // 4. commandAction -> unmatched inner parse
    const cli6 = cac('cli')
    const wildcards6: string[] = []
    cli6.command('build').action(() => {
      cli6.parse(['node', 'bin', 'oops'], { run: false })
    })
    cli6.addEventListener('command:*', (event) => {
      wildcards6.push((event as CustomEvent<string>).detail)
    })
    cli6.parse(['node', 'bin', 'build'])
    expect(wildcards6).toEqual(['oops'])

    // 5. helpCallback -> inner parse matching a command must not be unset by outer --help
    const cli7 = cac('cli')
    const deployCmd = cli7.command('deploy')
    cli7.help(() => {
      cli7.parse(['node', 'bin', 'deploy'], { run: false })
    })
    cli7.parse(['node', 'bin', '--help'])
    expect(cli7.matchedCommand).toBe(deployCmd)
  })

  test('re-entrant parse() inside option type converter stops outer parse immediately', () => {
    // 1. Subcommand loop mri() -> inner parse with run: false (0 action calls)
    const cli1 = cac('cli')
    let calls1 = 0
    cli1.command('build')
    cli1
      .command('other')
      .option('--x <v>', '', {
        type: [
          (v: string) => {
            cli1.parse(['node', 'bin', 'other'], { run: false })
            return v
          },
        ],
      })
      .action(() => {
        calls1++
      })
    cli1.parse(['node', 'bin', 'build', '--x', '1'])
    expect(calls1).toBe(0)
    expect(cli1.matchedCommandName).toBe('other')

    // 2. Subcommand loop mri() -> inner parse with run: true (1 action call, not 2)
    const cli2 = cac('cli')
    let calls2 = 0
    cli2.command('build')
    cli2
      .command('other')
      .option('--x <v>', '', {
        type: [
          (v: string) => {
            cli2.parse(['node', 'bin', 'other'], { run: true })
            return v
          },
        ],
      })
      .action(() => {
        calls2++
      })
    cli2.parse(['node', 'bin', 'build', '--x', '1'])
    expect(calls2).toBe(1)

    // 3. Default command loop mri() -> inner parse triggered on default pass
    const cli3 = cac('cli')
    let calls3 = 0
    let defaultCalls3 = 0
    let convertCount3 = 0
    cli3.command('other').action(() => {
      calls3++
    })
    cli3
      .command('[...files]')
      .option('--x <v>', '', {
        type: [
          (v: string) => {
            if (++convertCount3 === 2) {
              cli3.parse(['node', 'bin', 'other'], { run: false })
            }
            return v
          },
        ],
      })
      .action(() => {
        defaultCalls3++
      })
    cli3.parse(['node', 'bin', 'file.ts', '--x', '1'])
    expect(calls3).toBe(0)
    expect(defaultCalls3).toBe(0)
    expect(cli3.matchedCommandName).toBe('other')

    // 4. Fallback mri() (no matching command) -> inner parse must not be overwritten or duplicate command:*
    const cli4 = cac('cli')
    const wildcards4: string[] = []
    let converted4 = false
    cli4.option('--x <v>', '', {
      type: [
        (v: string) => {
          if (!converted4) {
            converted4 = true
            cli4.parse(['node', 'bin', 'oops'], { run: false })
          }
          return v
        },
      ],
    })
    cli4.addEventListener('command:*', (event) => {
      wildcards4.push((event as CustomEvent<string>).detail)
    })
    cli4.parse(['node', 'bin', 'outer', '--x', '1'], { run: false })
    expect(wildcards4).toEqual(['oops'])
    expect(cli4.args).toEqual(['oops'])
  })
})
