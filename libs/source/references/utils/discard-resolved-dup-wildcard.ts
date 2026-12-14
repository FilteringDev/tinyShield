import { ParseDomainEntry, type DomainEntry } from './domain-entry.js'

function IsBarePublicSuffix(Entry: DomainEntry): boolean {
  return !Entry.WildcardSuffix &&
    (Entry.IsIcann || Entry.IsPrivate) &&
    Entry.RegistrableDomain === null &&
    Entry.PublicSuffix === Entry.Hostname
}

function IsCoveredByParent(Child: DomainEntry, Parent: DomainEntry): boolean {
  if (Parent.WildcardSuffix) {
    if (Parent.SyntheticWildcard && (Child.IsPrivate || Child.WildcardSuffix)) return false
    return Child.Stem === Parent.Stem || Child.Stem.endsWith(`.${Parent.Stem}`)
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

export function DiscardResolvedDupWildcard(OriginSet: Set<string>): Set<string> {
  const ParsedEntries = [...OriginSet]
    .map(Entry => ParseDomainEntry(Entry))
    .filter(Entry => !IsBarePublicSuffix(Entry))

  const ConcreteSuffixes = new Map<string, Set<string>>()
  ParsedEntries
    .filter(Entry => !Entry.WildcardSuffix && Entry.HasPslBoundary && Entry.IsIcann && !Entry.IsPrivate)
    .forEach(Entry => {
      const Suffixes = ConcreteSuffixes.get(Entry.Stem) ?? new Set<string>()
      Suffixes.add(Entry.PublicSuffix!)
      ConcreteSuffixes.set(Entry.Stem, Suffixes)
    })

  const NormalizedEntries = ParsedEntries.map(Entry => {
    if (Entry.WildcardSuffix) {
      return Entry
    }

    if (
      Entry.HasPslBoundary &&
      Entry.IsIcann &&
      !Entry.IsPrivate &&
      (ConcreteSuffixes.get(Entry.Stem)?.size ?? 0) >= 2
    ) {
      return ParseDomainEntry(`${Entry.Stem}.tld`, true)
    }

    return Entry
  })

  const Result = new Set<string>()
  const UniqueEntries = new Map<string, DomainEntry>()
  for (const Entry of NormalizedEntries) {
    const Existing = UniqueEntries.get(Entry.Entry)
    if (!Existing || Existing.SyntheticWildcard && !Entry.SyntheticWildcard) {
      UniqueEntries.set(Entry.Entry, Entry)
    }
  }

  const UniqueNormalizedEntries = [...UniqueEntries.values()]
  for (const Entry of UniqueNormalizedEntries) {
    if (UniqueNormalizedEntries.some(Parent => Parent.Entry !== Entry.Entry && IsCoveredByParent(Entry, Parent))) {
      continue
    }

    Result.add(Entry.Entry)
  }

  return Result
}
