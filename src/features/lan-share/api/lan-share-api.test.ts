import { describe, expect, it } from 'vitest'
import { buildMobileShareUrl } from '@/features/lan-share/api/lan-share-api'
import { buildRawUrl, buildShareArchiveUrl, buildThumbUrl } from '@/mobile/api/mobile-api'

describe('LAN share URL builders', () => {
  it('builds portal and share deep-link URLs with token', () => {
    expect(
      buildMobileShareUrl({
        ip: '192.168.1.25',
        port: 18923,
        token: 'abc_123',
      })
    ).toBe('http://192.168.1.25:18923/?t=abc_123')

    expect(
      buildMobileShareUrl({
        ip: '192.168.1.25',
        port: 18923,
        token: 'abc_123',
        shareId: 'sh99',
      })
    ).toBe('http://192.168.1.25:18923/?t=abc_123&share=sh99')
  })

  it('builds mobile media, thumb, and archive URLs safely', () => {
    expect(buildThumbUrl('p1', 'tok')).toBe('/api/photos/p1/thumb?t=tok')
    expect(buildRawUrl('p1', 'tok', false)).toBe('/api/photos/p1/raw?t=tok')
    expect(buildRawUrl('p1', 'tok', true)).toBe('/api/photos/p1/raw?t=tok&download=1')
    expect(buildShareArchiveUrl('s1', 'tok')).toBe('/api/shares/s1/archive.zip?t=tok')
  })
})
