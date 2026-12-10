import { expect, test } from 'vitest'
import { IndexAdShieldDomainsFromUBOText } from '../../source/references/filterslists/uBO.js'

const FilterList = [
  'outside-before.example##+js(nostif, value)',
  '! SECTION: AdDefend',
  'wa.de,fnp.de##+js(nostif, .call(null), 10)',
  '||loader.example^$script,domain=op-online.de|kreiszeitung.de',
  '||loader-two.example^$script,from=from-modifier.example',
  '||loader-three.example^$script,to=to-modifier.example',
  'html-load.com##+js(nostif, value)',
  'invalid domain##+js(nostif, value)',
  '! !SECTION: AdDefend',
  'outside-middle.example##+js(nostif, value)',
  '! SECTION: Ad-Shield',
  'ad-shield.example##+js(abort-current-script, example)',
  '! !SECTION: Ad-Shield',
  'outside-after.example##+js(nostif, value)'
].join('\n')

test('extracts supported rules only from uBlock anti-adblocking sections', () => {
  expect(IndexAdShieldDomainsFromUBOText(FilterList)).toEqual(new Set([
    'wa.de',
    'fnp.de',
    'op-online.de',
    'kreiszeitung.de',
    'from-modifier.example',
    'ad-shield.example'
  ]))
})

test('accepts a single recognized uBlock section', () => {
  const FilterListWithOneSection = [
    '! SECTION: AdDefend',
    'wa.de##+js(nostif, value)',
    '! !SECTION: AdDefend'
  ].join('\n')
  expect(IndexAdShieldDomainsFromUBOText(FilterListWithOneSection)).toEqual(new Set(['wa.de']))
})

test('rejects a filter list with no recognized anti-adblocking section', () => {
  expect(() => IndexAdShieldDomainsFromUBOText('wa.de##+js(nostif, value)')).toThrow(
    'Could not find Ad-Shield or AdDefend section in uBlock Origin filter list'
  )
})
