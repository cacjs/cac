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

describe('unknown command events', () => {
  test.each([
    { command: 'lint <file>', args: ['lint', 'app.ts', '--help'] },
    { command: '[file]', args: ['app.ts', '--version'] },
  ])('does not report a positional argument for $args', ({ command, args }) => {
    const cli = cac().help().version('1.0.0')
    const action = vi.fn()
    const unknown = vi.fn()
    cli.command(command).action(action)
    cli.addEventListener('command:*', unknown)

    cli.parse(['node', 'bin', ...args])

    expect(unknown).not.toHaveBeenCalled()
    expect(action).not.toHaveBeenCalled()
    expect(cli.matchedCommand).toBeUndefined()
  })

  test('still reports an unknown command with --help', () => {
    const cli = cac().help()
    const unknown = vi.fn()
    cli.command('lint <file>')
    cli.addEventListener('command:*', unknown)

    cli.parse(['node', 'bin', 'typo', '--help'])

    expect(unknown).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ detail: 'typo' }),
    )
  })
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
