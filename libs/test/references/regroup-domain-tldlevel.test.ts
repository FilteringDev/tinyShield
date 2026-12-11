import { test, expect } from 'vitest'
import { RegroupDomainTldLevel } from '@filteringdev/tinyshield-lib/references'

test('RegroupDomainTldLevel discard subdomain elements only if their parent domain exists', () => {
  const Origin = new Set(['duckduckgo.com', 'access.duckduckgo.com', 'google.com', 'www.google.com'])
  const Expected = new Set([new Set(['duckduckgo.com']), new Set(['google.com'])])
  const Actual = RegroupDomainTldLevel(Origin)
  return expect(Actual).toEqual(Expected)
})

test('RegroupDomainTldLevel keep subdomain elements if their parent domain does not exist', () => {
  const Origin = new Set(['access.duckduckgo.com', 'token.duckduckgo.com', 'www.google.com', 'accounts.google.com'])
  const Expected = new Set([new Set(['access.duckduckgo.com', 'token.duckduckgo.com']), new Set(['www.google.com', 'accounts.google.com'])])
  const Actual = RegroupDomainTldLevel(Origin)
  return expect(Actual).toEqual(Expected)
})

test('RegroupDomainTldLevel normalizes wildcard suffixes and removes covered children', () => {
  const Origin = new Set(['example.*', 'sub.example.tld'])
  const Expected = new Set([new Set(['example.tld'])])
  return expect(RegroupDomainTldLevel(Origin)).toEqual(Expected)
})

test('RegroupDomainTldLevel keeps domains outside the PSL as exact-host groups', () => {
  const Origin = new Set(['service.invalid', 'sub.service.invalid'])
  const Expected = new Set([
    new Set(['service.invalid']),
    new Set(['sub.service.invalid'])
  ])

  return expect(RegroupDomainTldLevel(Origin)).toEqual(Expected)
})

test('RegroupDomainTldLevel isolates registrable domains across public and private suffixes', () => {
  const Origin = new Set([
    'alice.github.io',
    'sub.alice.github.io',
    'bob.github.io',
    'alice.github.com',
    'example.com',
    'example.org'
  ])
  const Expected = new Set([
    new Set(['alice.github.io']),
    new Set(['bob.github.io']),
    new Set(['alice.github.com']),
    new Set(['example.com']),
    new Set(['example.org'])
  ])

  return expect(RegroupDomainTldLevel(Origin)).toEqual(Expected)
})
