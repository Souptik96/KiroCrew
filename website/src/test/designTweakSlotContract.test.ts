import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

/**
 * The chat-slot API has two responses that both carry a `messages` field, and
 * they mean different things:
 *
 *   POST /api/chat/slots        -> serialize_slot(): `messages` is a COUNT, no queue
 *   GET  /api/chat/slots/{key}  -> prepared message ENTRIES + pending queue
 *
 * Confusing them is silent in both directions: reading the count as a list finds
 * nothing (so every sealed batch looks undelivered and the duplicate resend comes
 * back), and reading it with `.length` yields `undefined` (so an "is the slot
 * empty" guard is always true and re-seeds the session on every mount). Both
 * happened, so both are pinned here.
 */
describe('design-tweak chat-slot response contract', () => {
  const root = process.cwd()
  const api = readFileSync(join(root, 'src/apps/design-tweak/api.ts'), 'utf-8')
  const types = readFileSync(join(root, 'src/apps/design-tweak/types.ts'), 'utf-8')
  const page = readFileSync(join(root, 'src/apps/design-tweak/DesignTweakPage.tsx'), 'utf-8')

  it('types the adopt response `messages` as a number, not a list', () => {
    const block = types.slice(
      types.indexOf('export interface ChatSlotResponse'),
      types.indexOf('}', types.indexOf('export interface ChatSlotResponse')),
    )
    expect(block).toContain('messages?: number')
    expect(block).not.toContain('unknown[]')
  })

  it('reads the transcript from the slot-DETAIL endpoint', () => {
    // The adopt POST cannot answer this question; it has no queue and no entries.
    expect(api).toContain('slotDetailUrl')
    const fn = api.slice(
      api.indexOf('export async function readSlotTranscript'),
      api.indexOf('\n}', api.indexOf('export async function readSlotTranscript')),
    )
    expect(fn).toContain('slotDetailUrl(key)')
    // And it must refuse a response whose messages are not actually a list,
    // rather than treating the count as an empty transcript.
    expect(fn).toContain('Array.isArray(detail.messages)')
  })

  it('gates the session seed on a zero COUNT, never on .length', () => {
    const fn = page.slice(
      page.indexOf('const ensureSlot'),
      page.indexOf('}, [])', page.indexOf('const ensureSlot')),
    )
    expect(fn).toContain('slot?.messages === 0')
    // Strip comments first: the prose above the guard names the old expression
    // to explain the bug, and matching that would be a false positive.
    const code = fn.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
    expect(code).not.toContain('messages?.length')
  })

  it('shows a send control only for a proven-missing request', () => {
    // `needsDeliveryRetry` alone is "unconfirmed", which includes a batch whose
    // ack was merely lost — offering a send there duplicates every edit.
    expect(page).toContain('sendMissing && comments.length > 0')
    expect(page).not.toContain('needsDeliveryRetry(req) && comments.length > 0')
  })
})
