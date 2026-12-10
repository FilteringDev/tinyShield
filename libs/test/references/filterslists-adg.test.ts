import { expect, test } from 'vitest'
import { IndexAdShieldDomainsFromAGText } from '../../source/references/filterslists/ADG.js'

const FilterList = [
  'outside-before.example#%#//scriptlet(\'abort-current-script\', \'example\')',
  '! START: Ad-Shield ad reinsertion',
  'scriptlet.example#%#//scriptlet(\'abort-current-script\', \'example\')',
  '||loader.example^$script,domain=domain-modifier.example|network.example',
  '||loader-two.example^$script,from=from-modifier.example',
  '||loader-three.example^$script,to=to-modifier.example',
  'html-load.com#%#//scriptlet(\'abort-current-script\', \'example\')',
  'invalid domain#%#//scriptlet(\'abort-current-script\', \'example\')',
  '! END: Ad-Shield ad reinsertion',
  'outside-after.example#%#//scriptlet(\'abort-current-script\', \'example\')'
].join('\n')

test('extracts supported rules only from the AdGuard Ad-Shield section', () => {
  expect(IndexAdShieldDomainsFromAGText(FilterList)).toEqual(new Set([
    'scriptlet.example',
    'domain-modifier.example',
    'network.example',
    'from-modifier.example'
  ]))
})

test('rejects an AdGuard filter list with no Ad-Shield section', () => {
  expect(() => IndexAdShieldDomainsFromAGText('example.com#%#//scriptlet(\'abort-current-script\', \'example\')')).toThrow(
    'Could not find Ad-Shield ad reinsertion section in AdGuard filter list'
  )
})
