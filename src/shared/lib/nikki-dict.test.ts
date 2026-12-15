import { describe, expect, it } from 'vitest'
import {
  applyNikkiDict,
  formatClothType,
  formatFilter,
  formatLight,
  formatWeather,
  formatWorld,
} from '@/shared/lib/nikki-dict'

describe('nikki-dict 热更新合并', () => {
  it('增量合入远端字典且不破坏已有内置条目', () => {
    expect(formatFilter('Fresh_001')).toBe('清新·薄雾')
    expect(formatWorld(1001)).toBe('W1001')

    applyNikkiDict({
      filters: { Vibe_099: '风格·星夜极光' },
      lights: { StarlightEdge: '氛围灯光·星海微光' },
      weathers: { '8': '流星雨' },
      clothTypes: { '70': '新饰品位' },
      worlds: { '1001': '花愿镇' },
    })

    expect(formatFilter('Fresh_001')).toBe('清新·薄雾')
    expect(formatFilter('Vibe_099')).toBe('风格·星夜极光')
    expect(formatLight('StarlightEdge')).toBe('氛围灯光·星海微光')
    expect(formatWeather(8)).toBe('流星雨')
    expect(formatClothType(70)).toBe('新饰品位')
    expect(formatWorld(1001)).toBe('花愿镇')
  })
})
