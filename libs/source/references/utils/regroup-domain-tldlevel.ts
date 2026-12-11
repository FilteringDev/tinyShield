import { ParseDomainEntry, type DomainEntry } from './domain-entry.js'

export function GetDomainGroupKey(Entry: string): string {
  return ParseDomainEntry(Entry).GroupKey
}

function IsCoveredByParent(Child: DomainEntry, Parent: DomainEntry): boolean {
  if (Parent.WildcardSuffix) {
    return Child.Stem !== Parent.Stem && Child.Stem.endsWith(`.${Parent.Stem}`)
  }

  if (
    Child.WildcardSuffix ||
    !Parent.HasPslBoundary ||
    !Child.HasPslBoundary ||
    Parent.RegistrableDomain !== Child.RegistrableDomain
  ) {
    return false
  }

  return Child.Hostname !== Parent.Hostname && Child.Hostname.endsWith(`.${Parent.Hostname}`)
}

export function RegroupDomainTldLevel(OriginSet: Set<string>): Set<Set<string>> {
  const ParsedEntries = [...OriginSet].map(Entry => ParseDomainEntry(Entry))
  const WithoutCoveredSubdomains = ParsedEntries.filter(
    Entry => !ParsedEntries.some(Parent => Parent.Entry !== Entry.Entry && IsCoveredByParent(Entry, Parent))
  )
  const Groups = new Map<string, Set<string>>()

  for (const Entry of WithoutCoveredSubdomains) {
    const Group = Groups.get(Entry.GroupKey)
    if (typeof Group === 'undefined') {
      Groups.set(Entry.GroupKey, new Set([Entry.Entry]))
      continue
    }

    Group.add(Entry.Entry)
  }

  return new Set(Groups.values())
}
