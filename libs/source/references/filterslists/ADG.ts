import { SimpleSecureReq } from '@typescriptprime/securereq'
import * as AGTree from '@adguard/agtree'
import { AdShieldCDNDomains } from './keywords.js'

const AGBaseFilterListSpecificURL = 'https://adguardteam.github.io/AdguardFilters/BaseFilter/sections/specific.txt'
const AGBaseFilterListAdShieldKeys = {
  Starting: 'START: Ad-Shield ad reinsertion',
  Ending: 'END: Ad-Shield ad reinsertion'
}

export function IndexAdShieldDomainsFromAGText(FiltersListContent: string): Set<string> {
  const AGTreeFiltersList = AGTree.FilterListParser.parse(FiltersListContent)
  const AdShieldDomains = new Set<string>()
  let InsideAdShieldSection = false
  let FoundAdShieldSection = false

  for (const Filter of AGTreeFiltersList.children) {
    if (Filter.category === 'Comment' && typeof Filter.raws?.text === 'string') {
      if (Filter.raws.text.includes(AGBaseFilterListAdShieldKeys.Starting)) {
        InsideAdShieldSection = true
        FoundAdShieldSection = true
        continue
      }
      if (Filter.raws.text.includes(AGBaseFilterListAdShieldKeys.Ending)) {
        InsideAdShieldSection = false
        continue
      }
    }

    if (!InsideAdShieldSection) continue

    if (Filter.category === 'Cosmetic' && (
      Filter.type === 'ScriptletInjectionRule' ||
      Filter.type === 'JsInjectionRule' ||
      Filter.type === 'HtmlFilteringRule'
    )) {
      Filter.domains.children.forEach(Domain => AdShieldDomains.add(Domain.value))
    } else if (Filter.category === 'Network' && Filter.type === 'NetworkRule' && typeof Filter.modifiers !== 'undefined') {
      Filter.modifiers.children
        .filter(Modifier => Modifier.name.value === 'domain' || Modifier.name.value === 'from')
        .forEach(Modifier => {
          if (typeof Modifier.value?.value === 'string') {
            Modifier.value.value.split('|').forEach(Domain => AdShieldDomains.add(Domain))
          }
        })
    }
  }

  if (!FoundAdShieldSection) {
    throw new Error('Could not find Ad-Shield ad reinsertion section in AdGuard filter list')
  }

  const FilteredDomains = [...AdShieldDomains].filter(Domain => {
    try {
      new URLPattern(`https://${Domain}/`)
    } catch {
      return false
    }
    return !AdShieldCDNDomains.has(Domain)
  })

  return new Set(FilteredDomains)
}

export async function IndexAdShieldDomainsFromAG(): Promise<Set<string>> {
  const FiltersListContent = await SimpleSecureReq.Request(new URL(AGBaseFilterListSpecificURL), { ExpectedAs: 'String' })
  return IndexAdShieldDomainsFromAGText(FiltersListContent.Body)
}
