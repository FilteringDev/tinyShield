import * as TLDTS from 'tldts'

export type DomainEntry = {
  Entry: string
  Hostname: string
  Stem: string
  PublicSuffix: string | null
  RegistrableDomain: string | null
  RegistrableLabel: string | null
  IsPrivate: boolean
  IsIcann: boolean
  HasPslBoundary: boolean
  WildcardSuffix: boolean
  SyntheticWildcard: boolean
  GroupKey: string
}

export function ParseDomainEntry(Entry: string, SyntheticWildcard: boolean = false): DomainEntry {
  if (Entry.endsWith('.*') || Entry.endsWith('.tld')) {
    const Stem = Entry.slice(0, Entry.endsWith('.tld') ? -4 : -2)
    return {
      Entry: `${Stem}.tld`,
      Hostname: `${Stem}.tld`,
      Stem,
      PublicSuffix: null,
      RegistrableDomain: null,
      RegistrableLabel: null,
      IsPrivate: false,
      IsIcann: false,
      HasPslBoundary: false,
      WildcardSuffix: true,
      SyntheticWildcard,
      GroupKey: `wildcard:${Stem}`
    }
  }

  const Parsed = TLDTS.parse(Entry, { allowPrivateDomains: true })
  const Hostname = Parsed.hostname ?? Entry
  const RegistrableDomain = Parsed.domain ?? null
  const RegistrableLabel = Parsed.domainWithoutSuffix ?? null
  const PublicSuffix = Parsed.publicSuffix ?? null
  const IsPrivate = Parsed.isPrivate === true
  const IsIcann = Parsed.isIcann === true
  const HasPslBoundary = (IsIcann || IsPrivate) && Boolean(RegistrableDomain && RegistrableLabel && PublicSuffix)
  const Stem = HasPslBoundary && Hostname.endsWith(`.${PublicSuffix}`)
    ? Hostname.slice(0, -(PublicSuffix!.length + 1))
    : Hostname

  return {
    Entry,
    Hostname,
    Stem,
    PublicSuffix,
    RegistrableDomain,
    RegistrableLabel,
    IsPrivate,
    IsIcann,
    HasPslBoundary,
    WildcardSuffix: false,
    SyntheticWildcard: false,
    GroupKey: HasPslBoundary && RegistrableDomain ? `domain:${RegistrableDomain}` : `host:${Hostname}`
  }
}
