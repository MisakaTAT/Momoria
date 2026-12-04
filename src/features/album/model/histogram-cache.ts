export interface HistogramData {
  r: number[]
  g: number[]
  b: number[]
  luma: number[]
  shadowPct: number
  highlightPct: number
}

export const histogramCache = new Map<string, HistogramData>()

export function clearHistogramCache(): void {
  histogramCache.clear()
}
