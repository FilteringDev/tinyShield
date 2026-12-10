import { SimpleSecureReq } from '@typescriptprime/securereq'
import * as AGTree from '@adguard/agtree'
import { AdShieldCDNDomains } from './keywords.js'

const UBOFilterListSpecificURL = 'https://ublockorigin.github.io/uAssets/filters/filters.min.txt'
const UBOFilterListAdShieldSections = [
  { Starting: '! SECTION: AdDefend', Ending: '! !SECTION: AdDefend' },
  { Starting: '! SECTION: Ad-Shield', Ending: '! !SECTION: Ad-Shield' }
]

export function IndexAdShieldDomainsFromUBOText(FiltersListContent: string): Set<string> {
  const AGTreeFiltersList = AGTree.FilterListParser.parse(FiltersListContent)
  const AdShieldDomains = new Set<string>()
  const FoundSections = new Set<string>()
  let ActiveSection: string | undefined

  for (const Filter of AGTreeFiltersList.children) {
    if (Filter.category === 'Comment' && typeof Filter.raws?.text === 'string') {
      const EndingSection = UBOFilterListAdShieldSections.find(Section => Filter.raws!.text!.includes(Section.Ending))
      if (typeof EndingSection !== 'undefined') {
        if (ActiveSection === EndingSection.Starting) ActiveSection = undefined
        continue
      }

      const StartingSection = UBOFilterListAdShieldSections.find(Section => Filter.raws!.text!.includes(Section.Starting))
      if (typeof StartingSection !== 'undefined') {
        ActiveSection = StartingSection.Starting
        FoundSections.add(StartingSection.Starting)
      }
      continue
    }

    if (typeof ActiveSection === 'undefined') continue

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

  if (FoundSections.size === 0) {
    throw new Error('Could not find Ad-Shield or AdDefend section in uBlock Origin filter list')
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

export async function IndexAdShieldDomainsFromUBO(): Promise<Set<string>> {
  const FiltersListContent = await SimpleSecureReq.Request(new URL(UBOFilterListSpecificURL), { ExpectedAs: 'String' })
  return IndexAdShieldDomainsFromUBOText(FiltersListContent.Body)
}
