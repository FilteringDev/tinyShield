import { expect, test } from 'vitest'
import { CreateBanner } from '../../../builder/source/banner/index.js'

test('banner collapses wildcard suffixes and covered concrete domains to .tld', () => {
  const Url = new URL('https://example.com/')
  const Banner = CreateBanner({
    Version: '1', BuildType: 'production', Domains: new Set(['example.com', 'example.net', 'wild.*']),
    Author: 'author', Name: 'name', Namespace: 'namespace', HomepageURL: Url, SupportURL: Url,
    UpdateURL: Url, DownloadURL: Url, License: 'license', Description: { en: 'description' }
  })
  const MatchRules = Banner.match(/^\/\/ @match\s+.*$/gm)
  expect(MatchRules).toEqual([
    '// @match      *://example.tld/*',
    '// @match      *://*.example.tld/*',
    '// @match      *://wild.tld/*',
    '// @match      *://*.wild.tld/*'
  ])
  expect(MatchRules?.join('\n')).not.toContain('example.com')
  expect(MatchRules?.join('\n')).not.toContain('example.net')
  expect(MatchRules?.join('\n')).not.toMatch(/\.\*\//)
  expect(Banner).not.toContain('@include')
})

test('banner removes bare public suffixes from matching rules', () => {
  const Url = new URL('https://example.com/')
  const Options = {
    Version: '1', BuildType: 'production' as const,
    Domains: new Set(['com', 'at', 'de', 'co.uk', 'github.io', 'example.com']),
    Author: 'author', Name: 'name', Namespace: 'namespace', HomepageURL: Url, SupportURL: Url,
    UpdateURL: Url, DownloadURL: Url, License: 'license', Description: { en: 'description' }
  }
  const Banner = CreateBanner(Options)

  expect(Banner.match(/^\/\/ @match\s+.*$/gm)).toEqual([
    '// @match      *://example.com/*',
    '// @match      *://*.example.com/*'
  ])

  Options.Domains = new Set(['com', 'at', 'de', 'co.uk', 'github.io'])
  expect(() => CreateBanner(Options)).toThrow('No domains available')
})

test('banner keeps private registrable domains concrete and isolated', () => {
  const Url = new URL('https://example.com/')
  const Banner = CreateBanner({
    Version: '1', BuildType: 'production', Domains: new Set(['alice.github.io', 'bob.github.io']),
    Author: 'author', Name: 'name', Namespace: 'namespace', HomepageURL: Url, SupportURL: Url,
    UpdateURL: Url, DownloadURL: Url, License: 'license', Description: { en: 'description' }
  })

  expect(Banner.match(/^\/\/ @match\s+.*$/gm)).toEqual([
    '// @match      *://alice.github.io/*',
    '// @match      *://*.alice.github.io/*',
    '// @match      *://bob.github.io/*',
    '// @match      *://*.bob.github.io/*'
  ])
})

test('banner rejects an empty matching set but accepts wildcard-only inputs', () => {
  const Url = new URL('https://example.com/')
  const Options = {
    Version: '1', BuildType: 'production' as const, Domains: new Set<string>(),
    Author: 'author', Name: 'name', Namespace: 'namespace', HomepageURL: Url, SupportURL: Url,
    UpdateURL: Url, DownloadURL: Url, License: 'license', Description: { en: 'description' }
  }
  expect(() => CreateBanner(Options)).toThrow('No domains available')
  Options.Domains.add('wild.*')
  const Banner = CreateBanner(Options)
  expect(Banner).toContain('// @match      *://*.wild.tld/*')
  expect(Banner).not.toContain('wild.*')
})