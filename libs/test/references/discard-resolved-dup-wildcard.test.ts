import { test, expect } from 'vitest'
import { DiscardResolvedDupWildcard } from '@filteringdev/tinyshield-lib/references'

test('DiscardResolvedDupWildcard collapses duplicate suffixes to .tld', () => {
  const Input = new Set(['google.com', 'google.co.kr', 'google.org', 'example.com', 'example.org', 'duck.com'])
  const Expected = new Set(['google.tld', 'example.tld', 'duck.com'])

  return expect(DiscardResolvedDupWildcard(Input)).toEqual(Expected)
})

test('DiscardResolvedDupWildcard removes bare public suffixes', () => {
  const Input = new Set([
    'com', 'at', 'de', 'co.uk', 'github.io',
    'example.com', 'alice.github.io', 'service.invalid', 'worldhistory', 'wild.*'
  ])
  const Expected = new Set(['example.com', 'alice.github.io', 'service.invalid', 'worldhistory', 'wild.tld'])

  return expect(DiscardResolvedDupWildcard(Input)).toEqual(Expected)
})

test('DiscardResolvedDupWildcard does not remove non-duplicate wildcards', () => {
  const Input = new Set(['google.com', 'chatgpt.com', 'claude.ai', 'gemini.google.com', 'duck.com'])
  const Expected = new Set(['google.com', 'chatgpt.com', 'claude.ai', 'duck.com'])

  return expect(DiscardResolvedDupWildcard(Input)).toEqual(Expected)
})

test('DiscardResolvedDupWildcard does not remove non-duplicate wildcards with multiple subdomains', () => {
  const Input = new Set(['access.chatgpt.com', 'info.chatgpt.com', 'access.claude.ai', 'info.claude.ai', 'access.huggingface.co', 'info.huggingface.co'])

  return expect(DiscardResolvedDupWildcard(Input)).toEqual(Input)
})

test('DiscardResolvedDupWildcard isolates private domains from public suffix collapse', () => {
  const Input = new Set(['alice.github.io', 'alice.github.com', 'bob.github.io'])

  return expect(DiscardResolvedDupWildcard(Input)).toEqual(Input)
})

test('DiscardResolvedDupWildcard preserves private tenants beside a synthetic wildcard', () => {
  const Input = new Set(['alice.com', 'alice.org', 'alice.github.io', 'alice.gitlab.io'])
  const Expected = new Set(['alice.tld', 'alice.github.io', 'alice.gitlab.io'])

  return expect(DiscardResolvedDupWildcard(Input)).toEqual(Expected)
})

test('DiscardResolvedDupWildcard does not collapse entries outside the ICANN PSL', () => {
  const Input = new Set(['service.invalid', 'service.example', 'service.localhost'])

  return expect(DiscardResolvedDupWildcard(Input)).toEqual(Input)
})

test('DiscardResolvedDupWildcard only covers children within one private registrable domain', () => {
  const Input = new Set(['alice.github.io', 'sub.alice.github.io', 'bob.github.io', 'sub.bob.github.io'])
  const Expected = new Set(['alice.github.io', 'bob.github.io'])

  return expect(DiscardResolvedDupWildcard(Input)).toEqual(Expected)
})

test('DiscardResolvedDupWildcard removes concrete domains covered by .tld', () => {
  const Input = new Set(['google.*', 'access.google.tld', 'google.com', 'google.co.kr'])
  const Expected = new Set(['google.tld'])

  return expect(DiscardResolvedDupWildcard(Input)).toEqual(Expected)
})

test('DiscardResolvedDupWildcard handles nested wildcard scenarios', () => {
  const Input = new Set(['token.google.*', 'access.google.*', 'tools.google.com', 'google.google.co.kr'])
  const Expected = new Set(['token.google.tld', 'access.google.tld', 'tools.google.com', 'google.google.co.kr'])

  return expect(DiscardResolvedDupWildcard(Input)).toEqual(Expected)
})

test('DiscardResolvedDupWildcard handles complex wildcard scenarios', () => {
  const Input = new Set(['token.google.*', 'access.google.*', 'tools.google.com', 'google.google.co.kr', 'example.*', 'example.com', 'rust-lang.org'])
  const Expected = new Set(['token.google.tld', 'access.google.tld', 'tools.google.com', 'google.google.co.kr', 'example.tld', 'rust-lang.org'])

  return expect(DiscardResolvedDupWildcard(Input)).toEqual(Expected)
})
