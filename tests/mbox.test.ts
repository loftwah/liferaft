import { describe, expect, test } from 'bun:test'
import { Readable } from 'node:stream'
import { buildSafeFilename } from '../src/shared/filenames'
import { MboxRdUnescapeTransform } from '../src/shared/mbox'
import {
  extractAttachmentParts,
  normalizeMessage
} from '../src/utility/mbox-stream'

describe('mbox helpers', () => {
  test('preview and streamed recovery remove one escape even across chunks', async () => {
    const chunks = ['A\r', '\n>>Fr', 'om prefix\r\n', '>', 'From final'].map(
      (text) => Buffer.from(text)
    )
    const output: Buffer[] = []
    for await (const chunk of Readable.from(chunks).pipe(
      new MboxRdUnescapeTransform()
    )) {
      output.push(chunk)
    }
    const expected = 'A\r\n>From prefix\r\nFrom final'
    expect(Buffer.concat(output).toString()).toBe(expected)
    expect(normalizeMessage(Buffer.concat(chunks)).toString()).toBe(expected)
  })

  test('an unterminated text part does not invent an attachment', () => {
    const malformed = Buffer.from(
      'Subject: broken\r\nContent-Type: multipart/mixed; boundary="oops"\r\n\r\n--oops\r\nContent-Type: text/plain\r\n\r\nhello',
      'utf8'
    )

    expect(extractAttachmentParts(malformed, 0)).toEqual([])
  })
})

test('sanitizes filenames for export', () => {
  const safe = buildSafeFilename(
    '../../secret?.pdf',
    'attachment',
    'application/pdf'
  )
  expect(safe).not.toMatch(/[\\/]/)
  expect(safe).toEndWith('secret.pdf')
  expect(buildSafeFilename('', 'attachment', 'application/pdf')).toBe(
    'attachment.pdf'
  )
})
