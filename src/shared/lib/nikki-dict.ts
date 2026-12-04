import dayjs from 'dayjs'
import prettyBytes from 'pretty-bytes'

export const APERTURE_MAP: Record<number, string> = {
  0: 'f/1.2',
  1: 'f/1.4',
  2: 'f/2',
  3: 'f/2.2',
  4: 'f/2.5',
  5: 'f/2.8',
  6: 'f/3.2',
  7: 'f/3.5',
  8: 'f/4',
  9: 'f/4.5',
  10: 'f/5',
  11: 'f/5.6',
  12: 'f/8',
  13: 'f/11',
  14: 'f/16',
}

export const FILTER_MAP: Record<string, string> = {
  None: '无',
  Fresh_001: '清新·薄雾',
  Fresh_002: '清新·粉樱',
  Fresh_003: '清新·奶油',
  Fresh_004: '清新·暖阳',
  Fresh_005: '清新·晴日',
  Vibe_008: '清新·银雾',
  Weather_001: '氛围·暮色',
  Weather_002: '氛围·月白',
  Weather_003: '氛围·夜雨',
  Weather_004: '氛围·融雪',
  Weather_005: '氛围·深蓝冰雪',
  Vibe_009: '氛围·夜河',
  Vibe_011: '氛围·流光盛景',
  Vibe_012: '氛围·焦糖',
  Vibe_001: '风格·复古胶片',
  Vibe_002: '风格·悠然海岸',
  Vibe_003: '风格·夏日午后',
  Vibe_004: '风格·曼妙珠光',
  Vibe_005: '风格·红蓝交响',
  Vibe_007: '风格·麦乡',
}

export const LIGHT_MAP: Record<string, string> = {
  None: '无',
  DirectionLight_L: '方向补光·侧光左',
  DirectionLight_R: '方向补光·侧光右',
  DirectionLight_T: '方向补光·顶光',
  DirectionLight_B: '方向补光·底光',
  HueEdgeLight_001_L: '色相边光·柔黄左',
  HueEdgeLight_001_R: '色相边光·柔黄右',
  HueEdgeLight_002_L: '色相边光·月蓝左',
  HueEdgeLight_002_R: '色相边光·月蓝右',
  HueEdgeLight_003_L: '色相边光·明紫左',
  HueEdgeLight_003_R: '色相边光·明紫右',
  HueEdgeLight_004_L: '色相边光·轻粉左',
  HueEdgeLight_004_R: '色相边光·轻粉右',
  VibeLight_001: '氛围灯光·轻白边光',
  VibeLight_002: '氛围灯光·梦幻虹光',
  VibeLight_003: '氛围灯光·绚丽极光',
  VibeLight_004: '氛围灯光·柔纱波光',
  BlueTearsLight: '氛围灯光·幽蓝一梦',
  VibeLight_006: '氛围灯光·桃雾',
}

export const WEATHER_MAP: Record<number, string> = {
  [-1]: '未知',
  0: '晴',
  1: '多云',
  2: '雨',
  3: '雷雨',
  4: '彩虹',
  5: '水龙卷·阴',
  6: '水龙卷·雨',
  7: '星海',
}

export const PHOTO_MODE_MAP: Record<number, string> = {
  0: '普通拍照',
  1: '定格瞬间',
  2: '双人合拍',
  3: '游戏截图',
}

export const WIND_INTENSITY_MAP: Record<number, string> = {
  [-1]: '未知',
  0: '无风',
  1: '小风',
  2: '中风',
  3: '大风',
  4: '特大风',
}

export const WIND_DIRECTION_MAP: Record<number, string> = {
  [-1]: '未知',
  0: '东',
  1: '南',
  2: '西',
  3: '北',
  4: '东南',
  5: '西南',
  6: '东北',
  7: '西北',
  8: '无',
}

export const CLOTH_TYPE_MAP: Record<number, string> = {
  1: '发型',
  2: '连衣裙',
  3: '外套',
  4: '上衣',
  5: '下装',
  6: '袜子',
  7: '鞋子',
  8: '发饰',
  9: '帽子',
  10: '耳饰',
  11: '颈饰',
  12: '腕饰',
  13: '项圈',
  14: '手套',
  15: '面饰',
  16: '胸饰',
  17: '挂饰',
  18: '背饰',
  19: '戒指',
  20: '臂饰',
  21: '手持物',
  22: '肤绘',
  30: '全妆',
  31: '底妆',
  32: '眉妆',
  33: '睫毛',
  34: '美瞳',
  35: '唇妆',
  36: '肤色',
  60: '发型',
  61: '连衣裙',
  62: '外套',
  63: '上衣',
  64: '下装',
  65: '袜子',
  66: '鞋子',
}

export const CLOTH_STATE_MAP: Record<number, string> = {
  0: '原版',
  1: '原版',
  2: '1进',
  3: '2进',
  4: '3进',
  5: '满进',
  6: '焕新',
  7: '焕新',
  9: '特殊',
}

export const EUREKA_ATTACHMENT_MAP: Record<number, string> = {
  1: '头部',
  2: '手部',
  3: '脚部',
}

export const TASK_TYPE_MAP: Record<string, string> = {
  puzzle: '错位摄影',
  risk: '惊险拍摄',
  interactive: '拍摄任务',
}

export function formatAperture(section: number): string {
  return APERTURE_MAP[section] ?? `挡位 ${section}`
}

export function formatFilter(id: string): string {
  return FILTER_MAP[id] ?? id
}

export function formatLight(id: string): string {
  return LIGHT_MAP[id] ?? id
}

export function formatWeather(code: number | null): string {
  if (code === null || code === undefined) return '未知'
  return WEATHER_MAP[code] ?? `天气 #${code}`
}

export function formatClothType(code: number): string {
  return CLOTH_TYPE_MAP[code] ?? `部位 #${code}`
}

export function formatClothState(state: number): string {
  return CLOTH_STATE_MAP[state] ?? `状态 ${state}`
}

export function formatFileSize(bytes: number | null | undefined): string {
  const safe = typeof bytes === 'number' && Number.isFinite(bytes) && bytes >= 0 ? bytes : 0
  return prettyBytes(safe, { maximumFractionDigits: 2 })
}

export function formatTimestamp(ms: number | null | undefined): string {
  if (!ms) return '—'
  return dayjs(ms).format('YYYY-MM-DD HH:mm')
}
