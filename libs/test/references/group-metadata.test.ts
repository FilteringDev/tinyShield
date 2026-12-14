import { createHash } from 'node:crypto'
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { CreateDomainViews } from '@filteringdev/tinyshield-lib/references'
import { GroupedBuild } from '../../../builder/source/build-grouped.js'
import { StandardBuild } from '../../../builder/source/build.js'

class TestGroupedBuild extends GroupedBuild {
  constructor(Root: string, Domains: Set<string>) {
    super({ Minify: false, BuildType: 'development', SubscriptionUrl: 'https://example.com/tinyShield.user.js' })
    this.ProjectRoot = Root
    this.FetchedDomains = CreateDomainViews(Domains)
  }
}

class TestStandardBuild extends StandardBuild {
  constructor(Root: string, Domains: Set<string>) {
    super({ Minify: false, BuildType: 'development', SubscriptionUrl: 'https://example.com/tinyShield.user.js', Version: '1' })
    this.ProjectRoot = Root
    this.FetchedDomains = CreateDomainViews(Domains)
  }
}

test('group metadata maps only canonical .tld domains', async () => {
  const Root = await mkdtemp(join(tmpdir(), 'tinyshield-group-'))
  try {
    const Directory = join(Root, 'dist/grouped/e')
    await mkdir(Directory, { recursive: true })
    const Content = 'grouped userscript'
    await writeFile(join(Directory, 'tinyShield-example.tld.user.js'), Content)
    const Builder = new TestGroupedBuild(Root, new Set(['example.*', 'example.com', 'example.net']))
    await Builder.MakeGroupMetadata()
    const Metadata: unknown = JSON.parse(await readFile(join(Root, 'dist/grouped/metadata.json'), 'utf8'))
    expect(Metadata).toEqual({
      DomainMapping: { 'example.tld': 'example.tld' },
      FileMapping: {
        'example.tld': {
          SHA386: createHash('sha384').update(Content).digest('hex').toUpperCase(),
          FileName: 'tinyShield-example.tld.user.js'
        }
      }
    })
  } finally {
    await rm(Root, { recursive: true, force: true })
  }
})

test('group metadata isolates private registrable domains', async () => {
  const Root = await mkdtemp(join(tmpdir(), 'tinyshield-private-group-'))
  try {
    const AliceDirectory = join(Root, 'dist/grouped/a')
    const BobDirectory = join(Root, 'dist/grouped/b')
    await Promise.all([
      mkdir(AliceDirectory, { recursive: true }),
      mkdir(BobDirectory, { recursive: true })
    ])
    await Promise.all([
      writeFile(join(AliceDirectory, 'tinyShield-alice.github.io.user.js'), 'alice'),
      writeFile(join(BobDirectory, 'tinyShield-bob.github.io.user.js'), 'bob')
    ])

    const Builder = new TestGroupedBuild(Root, new Set(['alice.github.io', 'bob.github.io']))
    await Builder.MakeGroupMetadata()
    const Metadata: unknown = JSON.parse(await readFile(join(Root, 'dist/grouped/metadata.json'), 'utf8'))
    expect(Metadata).toEqual({
      DomainMapping: {
        'alice.github.io': 'alice.github.io',
        'bob.github.io': 'bob.github.io'
      },
      FileMapping: {
        'alice.github.io': {
          SHA386: createHash('sha384').update('alice').digest('hex').toUpperCase(),
          FileName: 'tinyShield-alice.github.io.user.js'
        },
        'bob.github.io': {
          SHA386: createHash('sha384').update('bob').digest('hex').toUpperCase(),
          FileName: 'tinyShield-bob.github.io.user.js'
        }
      }
    })
  } finally {
    await rm(Root, { recursive: true, force: true })
  }
})

test('standard and grouped workers build with collected matching rules', async () => {
  const Root = await mkdtemp(join(tmpdir(), 'tinyshield-build-'))
  try {
    await symlink(new URL('../../../builder/', import.meta.url).pathname, join(Root, 'builder'), 'dir')
    await symlink(new URL('../../../userscript/', import.meta.url).pathname, join(Root, 'userscript'), 'dir')
    await symlink(new URL('../../../package.json', import.meta.url).pathname, join(Root, 'package.json'))
    const Domains = new Set([
      'example.com', 'example.net', 'notebookcheck.*',
      'com', 'at', 'de', 'co.uk', 'github.io'
    ])
    await new TestStandardBuild(Root, Domains).Build()
    const Builder = new TestGroupedBuild(Root, Domains)
    await Builder.Build()
    await Builder.MakeGroupMetadata()
    const Standard = await readFile(join(Root, 'dist/tinyShield.dev.user.js'), 'utf8')
    const Grouped = await readFile(join(Root, 'dist/grouped/e/tinyShield-example.tld.user.js'), 'utf8')
    const Notebookcheck = await readFile(join(Root, 'dist/grouped/n/tinyShield-notebookcheck.tld.user.js'), 'utf8')
    for (const Output of [Standard, Notebookcheck]) {
      expect(Output).toContain('@match      *://notebookcheck.tld/*')
      expect(Output).toContain('@match      *://*.notebookcheck.tld/*')
      expect(Output).not.toContain('notebookcheck.*')
      expect(Output).not.toContain('@include')
    }
    for (const Output of [Standard, Grouped]) {
      expect(Output).toContain('@match      *://example.tld/*')
      expect(Output).toContain('@match      *://*.example.tld/*')
      const MatchRules = Output.match(/^\/\/ @match\s+.*$/gm)?.join('\n')
      expect(MatchRules).not.toContain('example.com')
      expect(MatchRules).not.toContain('example.net')
      expect(MatchRules).not.toContain('example.org')
      expect(MatchRules).not.toContain('example.*')
      for (const Suffix of ['com', 'at', 'de', 'co.uk', 'github.io']) {
        expect(MatchRules).not.toContain(`*://${Suffix}/*`)
        expect(MatchRules).not.toContain(`*://*.${Suffix}/*`)
      }
      expect(Output).not.toContain('@include')
    }
    const Metadata = JSON.parse(await readFile(join(Root, 'dist/grouped/metadata.json'), 'utf8')) as {
      DomainMapping: Record<string, string>
      FileMapping: Record<string, unknown>
    }
    for (const Suffix of ['com', 'at', 'de', 'co.uk', 'github.io']) {
      expect(Metadata.DomainMapping).not.toHaveProperty(Suffix)
      expect(Metadata.FileMapping).not.toHaveProperty(Suffix)
    }
    expect(Grouped).not.toContain('notebookcheck.tld')
  } finally {
    await rm(Root, { recursive: true, force: true })
  }
})