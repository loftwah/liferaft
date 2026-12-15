import type { SearchFilters } from './contracts'

const TOKEN_PATTERN = /"([^"]+)"|(\S+)/gu
const SEARCH_INPUT_PATTERN = /([a-z]+):"([^"]+)"(?=\s|$)|"([^"]+)"|(\S+)/giu
const FILE_EXTENSION_PATTERN =
  /\.(pdf|png|jpe?g|docx?|xlsx?|csv|zip|eml|msg|txt)$/i
const ATTACHMENT_INTENT_TERMS = new Set([
  'attachment',
  'attachments',
  'attached',
  'bank',
  'bill',
  'certificate',
  'contract',
  'cv',
  'document',
  'documents',
  'docs',
  'driver',
  'id',
  'identity',
  'invoice',
  'licence',
  'license',
  'passport',
  'payslip',
  'pdf',
  'receipt',
  'resume',
  'scan',
  'scanned',
  'statement',
  'tax',
  'visa',
  'w2',
  'w9'
])

export interface ParsedSearchInput {
  text: string
  filters: Partial<SearchFilters>
  preferAttachments: boolean
}

export function buildFtsMatchQuery(input: string): string | null {
  const tokens = [...input.matchAll(TOKEN_PATTERN)].flatMap((match) => {
    const terms = sanitizeSearchToken(match[1] ?? match[2] ?? '')
    return match[1] !== undefined && terms.length > 0
      ? [terms.join(' ')]
      : terms
  })

  if (tokens.length === 0) {
    return null
  }

  return tokens.map(quoteFtsPhrase).join(' AND ')
}

export function parseSearchInput(input: string): ParsedSearchInput {
  const textTokens: string[] = []
  const filters: Partial<SearchFilters> = {}
  let preferAttachments = false

  for (const match of input.matchAll(SEARCH_INPUT_PATTERN)) {
    const token = match[0].trim()
    if (match[3] !== undefined) {
      textTokens.push(token)
      continue
    }
    const separator = token.indexOf(':')
    if (separator <= 0) {
      textTokens.push(token)
      continue
    }

    const key = token.slice(0, separator).toLowerCase()
    const rawValue = (match[2] ?? token.slice(separator + 1)).trim()
    if (!rawValue) {
      textTokens.push(token)
      continue
    }

    if (key === 'from') {
      filters.sender = joinSearchFragments(filters.sender, rawValue)
      continue
    }

    if (key === 'has' && /^(attachment|attachments)$/i.test(rawValue)) {
      filters.hasAttachments = true
      preferAttachments = true
      continue
    }

    if (key === 'after' || key === 'before') {
      requireDate(rawValue)
      if (key === 'after') filters.dateFrom = rawValue
      else filters.dateTo = previousDate(rawValue)
      continue
    }

    if (key === 'filename') {
      filters.filenames = [...(filters.filenames ?? []), rawValue]
      continue
    }

    if (key === 'filetype') {
      filters.extensions = [
        ...(filters.extensions ?? []),
        rawValue.replace(/^\./, '')
      ]
      continue
    }

    textTokens.push(token)
  }

  return {
    text: textTokens.join(' ').trim(),
    filters,
    preferAttachments: preferAttachments || detectAttachmentSearchIntent(input)
  }
}

export function extractSearchTerms(input: string): string[] {
  return [...input.matchAll(TOKEN_PATTERN)]
    .map((match) => sanitizeSearchToken(match[1] ?? match[2] ?? ''))
    .flat()
}

export function detectAttachmentSearchIntent(input: string): boolean {
  const tokens = [...input.matchAll(TOKEN_PATTERN)].map((match) =>
    (match[1] ?? match[2] ?? '').trim().toLowerCase()
  )

  if (
    tokens.some(
      (token) =>
        token.startsWith('filename:') ||
        token.startsWith('filetype:') ||
        token === 'has:attachment' ||
        token === 'has:attachments'
    )
  ) {
    return true
  }

  const normalized = tokens.flatMap((token) => sanitizeSearchToken(token))
  if (normalized.some((token) => FILE_EXTENSION_PATTERN.test(`.${token}`))) {
    return true
  }

  return normalized.some(
    (token) =>
      ATTACHMENT_INTENT_TERMS.has(token) || FILE_EXTENSION_PATTERN.test(token)
  )
}

export function localDateStartToIso(value: string): string | null {
  return localDateToIsoBoundary(value, 'start')
}

export function localDateEndToIso(value: string): string | null {
  return localDateToIsoBoundary(value, 'end')
}

function sanitizeSearchToken(token: string): string[] {
  return token
    .replace(/[^\p{L}\p{N}@._+-]+/gu, ' ')
    .split(/\s+/)
    .map((part) => part.trim().replace(/^[._+-]+|[._+-]+$/gu, ''))
    .filter(Boolean)
}

function quoteFtsPhrase(token: string): string {
  return `"${token.replace(/"/g, '""')}"`
}

function joinSearchFragments(
  current: string | undefined,
  incoming: string
): string {
  if (!current) {
    return incoming
  }

  return `${current} ${incoming}`.trim()
}

export class SearchDateError extends Error {}

function requireDate(value: string) {
  const date = new Date(`${value}T00:00:00Z`)
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
  ) {
    throw new SearchDateError('Use a valid calendar date in YYYY-MM-DD format.')
  }
}

function previousDate(value: string): string {
  const date = new Date(`${value}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() - 1)
  return date.toISOString().slice(0, 10)
}

export function validateSearchDates(from: string, to: string) {
  if (from) requireDate(from)
  if (to) requireDate(to)
  if (from && to && from > to) {
    throw new SearchDateError(
      'The end date is earlier than the start date. Check both dates.'
    )
  }
}

function localDateToIsoBoundary(
  value: string,
  boundary: 'start' | 'end'
): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return null
  }

  const candidate = new Date(
    boundary === 'start' ? `${value}T00:00:00.000` : `${value}T23:59:59.999`
  )

  if (Number.isNaN(candidate.getTime())) {
    return null
  }

  return candidate.toISOString()
}
