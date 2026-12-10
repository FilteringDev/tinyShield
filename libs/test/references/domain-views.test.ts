import { expect, test } from 'vitest'
import { CreateDomainViews } from '@filteringdev/tinyshield-lib/references'

test('collapses duplicate suffixes in every matching view', () => {
  const Domains = new Set(['example.com', 'other.org', 'example.net', 'sub.example.com', 'wild.*'])
  const Views = CreateDomainViews(Domains)
  const Expected = new Set(['example.tld', 'other.org', 'wild.tld'])

  expect(Views.get('Normal')).toEqual(Expected)
  expect(Views.get('Full')).toEqual(Expected)
  expect([...Views.get('EachDomain')!]).toEqual([
    new Set(['example.tld']), new Set(['other.org']), new Set(['wild.tld'])
  ])
  expect([...Views.get('EachDomainFull')!]).toEqual([
    new Set(['example.tld']), new Set(['other.org']), new Set(['wild.tld'])
  ])
  expect([...Views.get('Groups')!.values()]).toEqual([
    new Set(['example.tld']), new Set(['other.org']), new Set(['wild.tld'])
  ])
})

test('explicit wildcards and covered concrete domains collapse to .tld', () => {
  const Domains = new Set(['example.*', 'example.com', 'sub.example.net'])
  const Views = CreateDomainViews(Domains)
  expect(Views.get('Normal')).toEqual(new Set(['example.tld']))
  expect(Views.get('Full')).toEqual(new Set(['example.tld']))
  expect([...Views.get('EachDomainFull')!]).toEqual([new Set(['example.tld'])])
})

test('domain views and group names do not depend on input order', () => {
  const Domains = ['z.example.com', 'a.example.com', 'example.net', 'example.com', 'wild.*']
  const Forward = CreateDomainViews(new Set(Domains))
  const Reverse = CreateDomainViews(new Set([...Domains].reverse()))
  expect([...Forward.get('Normal')!]).toEqual([...Reverse.get('Normal')!])
  expect([...Forward.get('Groups')!].map(([Names, Matches]) => [[...Names], [...Matches]]))
    .toEqual([...Reverse.get('Groups')!].map(([Names, Matches]) => [[...Names], [...Matches]]))
})