import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ProjectRoot = fileURLToPath(new URL('../', import.meta.url))
const TemporaryRoot = await mkdtemp(join(tmpdir(), 'tinyshield-package-'))
const PackDirectory = join(TemporaryRoot, 'pack')
const ConsumerDirectory = join(TemporaryRoot, 'consumer')

try {
  await Promise.all([
    mkdir(PackDirectory, { recursive: true }),
    mkdir(ConsumerDirectory, { recursive: true })
  ])

  execFileSync('pnpm', ['pack', '--pack-destination', PackDirectory], {
    cwd: ProjectRoot,
    stdio: 'inherit'
  })

  const TarballName = (await readdir(PackDirectory)).find(Name => Name.endsWith('.tgz'))
  if (!TarballName) throw new Error('pnpm pack did not produce a package tarball')

  await writeFile(join(ConsumerDirectory, 'package.json'), JSON.stringify({ private: true, type: 'module' }))
  execFileSync('npm', [
    'install',
    '--ignore-scripts',
    '--omit=optional',
    '--no-audit',
    '--no-fund',
    join(PackDirectory, TarballName)
  ], {
    cwd: ConsumerDirectory,
    stdio: 'inherit'
  })

  const InstalledPackagePath = join(ConsumerDirectory, 'node_modules/@filteringdev/tinyshield-lib/package.json')
  const InstalledPackage = JSON.parse(await readFile(InstalledPackagePath, 'utf8'))
  const RuntimeDependencies = Object.keys(InstalledPackage.dependencies ?? {})
  if (RuntimeDependencies.length > 0) {
    throw new Error(`Published package has runtime dependencies: ${RuntimeDependencies.join(', ')}`)
  }

  const DependencyTree = execFileSync('npm', ['ls', '--all', '--json'], {
    cwd: ConsumerDirectory,
    encoding: 'utf8'
  })
  if (DependencyTree.includes('"tldts"')) {
    throw new Error('Published package installed tldts in the consumer dependency tree')
  }

  execFileSync(process.execPath, [
    '--input-type=module',
    '--eval',
    `
      import '@filteringdev/tinyshield-lib'
      import { CreateDomainViews } from '@filteringdev/tinyshield-lib/references'
      const Views = CreateDomainViews(new Set(['alice.github.io', 'bob.github.io', 'example.com', 'example.org']))
      const Actual = [...Views.get('Normal')]
      const Expected = ['alice.github.io', 'bob.github.io', 'example.tld']
      if (JSON.stringify(Actual) !== JSON.stringify(Expected)) {
        throw new Error('Packed references entry produced unexpected domain views: ' + JSON.stringify(Actual))
      }
    `
  ], {
    cwd: ConsumerDirectory,
    stdio: 'inherit'
  })
} finally {
  await rm(TemporaryRoot, { recursive: true, force: true })
}
