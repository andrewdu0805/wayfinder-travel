import { PRESET_DESTINATIONS } from '@/lib/default-data';
import {
  IntentStepBlock,
  ItineraryPlan,
  SavedPlace,
  TravelMode,
} from '@/types/place';

export type AnchorType = 'hotel' | 'hsr' | 'train' | 'center';

export interface TripAnchor {
  id: string;
  name: string;
  anchor_type: AnchorType;
  latitude: number;
  longitude: number;
  /** Far-away stations (e.g. 高鐵台南站 in 歸仁) need a transfer into the city */
  transfer?: {
    mins: number;
    note: string;
    viaName: string;
    viaLat: number;
    viaLng: number;
  };
  /** Custom hotel typed by the user whose coordinates still need lookup */
  needsGeocode?: boolean;
}

export type DayKind = 'single' | 'arrival' | 'middle' | 'departure';
export type SingleDayEnd = 'none' | 'hotel' | 'station';

import { WEEKDAY_LABELS } from '@/lib/opening-hours';

export interface TripDay {
  id: string;
  dayIndex: number;
  dateStr: string;   // "YYYY-MM-DD"
  dayOfWeek: number; // 0 = Sun, 1 = Mon, ..., 6 = Sat
  kind: DayKind;
  startAnchor: TripAnchor;
  endAnchor: TripAnchor | null;
  startTime: string;
  /** Hotel return time (hotel end) or train departure time (station end); '' = open-ended */
  endTime: string;
  plans: ItineraryPlan[];
  activePlanIndex: number;
  error?: string | null;
}

export interface TripState {
  destId: string;
  city?: string;
  numDays: number;
  startDate: string; // "YYYY-MM-DD"
  hotel: TripAnchor;
  customHotels: TripAnchor[];
  arrivalStationId: string; // '' = 不指定（從市區出發）
  departureStationId: string; // '' = 不指定
  arrivalTime: string;
  departureTime: string;
  dailyStart: string;
  dailyEnd: string;
  singleDayEnd: SingleDayEnd;
  travelMode: TravelMode;
  days: TripDay[];
  activeDayIndex: number;
}

export const TRIP_STORAGE_KEY = 'wayfinder_trip_v1';

export function getLocalDateStr(offsetDays = 0): string {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + offsetDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function addDaysToDateStr(baseDateStr: string, offsetDays: number): string {
  const m = (baseDateStr || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return '';
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0);
  d.setDate(d.getDate() + offsetDays);
  const y = d.getFullYear();
  const mo = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${mo}-${day}`;
}

export function getDayOfWeekFromDateStr(dateStr?: string): number {
  const m = (dateStr || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return 1;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0).getDay();
}

export function formatShortDateWithWeekday(dateStr?: string, dayOfWeek?: number): string {
  const m = (dateStr || '').match(/^\d{4}-(\d{2})-(\d{2})$/);
  if (!m && (dayOfWeek === undefined || !Number.isFinite(dayOfWeek))) {
    return '選擇日期';
  }
  const dow =
    typeof dayOfWeek === 'number' && Number.isFinite(dayOfWeek)
      ? ((dayOfWeek % 7) + 7) % 7
      : getDayOfWeekFromDateStr(dateStr);
  const md = m ? `${Number(m[1])}/${Number(m[2])} ` : '';
  return `${md}${WEEKDAY_LABELS[dow]}`;
}

// ---------------------------------------------------------------------------
// Stations & hotels per city
// ---------------------------------------------------------------------------

export const CITY_STATIONS: Record<string, TripAnchor[]> = {
  台南市: [
    {
      id: 'tn-hsr',
      name: '🚄 高鐵台南站',
      anchor_type: 'hsr',
      latitude: 22.9251,
      longitude: 120.2858,
      transfer: {
        mins: 25,
        note: '搭台鐵沙崙線轉乘進市區',
        viaName: '🚆 台南火車站',
        viaLat: 22.9972,
        viaLng: 120.2125,
      },
    },
    {
      id: 'tn-tra',
      name: '🚆 台南火車站',
      anchor_type: 'train',
      latitude: 22.9972,
      longitude: 120.2125,
    },
  ],
  高雄市: [
    {
      id: 'kh-hsr',
      name: '🚄 高鐵左營站',
      anchor_type: 'hsr',
      latitude: 22.6874,
      longitude: 120.3075,
      transfer: {
        mins: 20,
        note: '搭捷運紅線轉乘進市區',
        viaName: '🚆 高雄車站',
        viaLat: 22.6396,
        viaLng: 120.3026,
      },
    },
    {
      id: 'kh-tra',
      name: '🚆 高雄車站',
      anchor_type: 'train',
      latitude: 22.6396,
      longitude: 120.3026,
    },
  ],
  台中市: [
    {
      id: 'tc-hsr',
      name: '🚄 高鐵台中站',
      anchor_type: 'hsr',
      latitude: 24.1121,
      longitude: 120.6158,
      transfer: {
        mins: 15,
        note: '經新烏日站轉乘台鐵進市區',
        viaName: '🚆 台中車站',
        viaLat: 24.1372,
        viaLng: 120.6869,
      },
    },
    {
      id: 'tc-tra',
      name: '🚆 台中車站',
      anchor_type: 'train',
      latitude: 24.1372,
      longitude: 120.6869,
    },
  ],
  台北市: [
    {
      id: 'tp-main',
      name: '🚄 台北車站（高鐵／台鐵）',
      anchor_type: 'hsr',
      latitude: 25.0478,
      longitude: 121.517,
    },
  ],
  嘉義市: [
    {
      id: 'cy-hsr',
      name: '🚄 高鐵嘉義站',
      anchor_type: 'hsr',
      latitude: 23.4593,
      longitude: 120.3232,
      transfer: {
        mins: 30,
        note: '搭 BRT 轉乘進市區',
        viaName: '🚆 嘉義火車站',
        viaLat: 23.4791,
        viaLng: 120.441,
      },
    },
    {
      id: 'cy-tra',
      name: '🚆 嘉義火車站',
      anchor_type: 'train',
      latitude: 23.4791,
      longitude: 120.441,
    },
  ],
  宜蘭縣: [
    {
      id: 'yl-jx',
      name: '🚆 礁溪火車站',
      anchor_type: 'train',
      latitude: 24.827,
      longitude: 121.7745,
    },
    {
      id: 'yl-yl',
      name: '🚆 宜蘭火車站',
      anchor_type: 'train',
      latitude: 24.7547,
      longitude: 121.7581,
    },
  ],
  花蓮縣: [
    {
      id: 'hl-tra',
      name: '🚆 花蓮火車站',
      anchor_type: 'train',
      latitude: 23.9929,
      longitude: 121.6011,
    },
  ],
};

export const CITY_HOTELS: Record<string, TripAnchor[]> = {
  台南市: [
    { id: 'tn-h-grand', name: '🏨 台南大飯店', anchor_type: 'hotel', latitude: 22.9946, longitude: 120.2103 },
    { id: 'tn-h-silks', name: '🏨 台南晶英酒店', anchor_type: 'hotel', latitude: 22.9878, longitude: 120.1992 },
    { id: 'tn-h-hotelcozzi', name: '🏨 和逸飯店 台南西門館', anchor_type: 'hotel', latitude: 22.9866, longitude: 120.1977 },
  ],
  高雄市: [
    { id: 'kh-h-yancheng', name: '🏨 高雄鹽埕翰品酒店', anchor_type: 'hotel', latitude: 22.6248, longitude: 120.2862 },
    { id: 'kh-h-grandhi', name: '🏨 高雄漢來大飯店', anchor_type: 'hotel', latitude: 22.6205, longitude: 120.2967 },
  ],
  台中市: [
    { id: 'tc-h-millennium', name: '🏨 台中千禧酒店（草悟道）', anchor_type: 'hotel', latitude: 24.1527, longitude: 120.6628 },
  ],
  台北市: [
    { id: 'tp-h-cosmos', name: '🏨 台北天成大飯店（台北車站）', anchor_type: 'hotel', latitude: 25.0464, longitude: 121.5165 },
  ],
  嘉義市: [
    { id: 'cy-h-maison', name: '🏨 嘉義市區飯店（文化路）', anchor_type: 'hotel', latitude: 23.4802, longitude: 120.4489 },
  ],
  宜蘭縣: [
    { id: 'yl-h-jiaoxi', name: '🏨 礁溪溫泉飯店', anchor_type: 'hotel', latitude: 24.8263, longitude: 121.7718 },
  ],
  花蓮縣: [
    { id: 'hl-h-city', name: '🏨 花蓮市區飯店（東大門）', anchor_type: 'hotel', latitude: 23.9776, longitude: 121.6064 },
  ],
};

export const ALL_CITY_CENTERS: Record<
  string,
  { latitude: number; longitude: number }
> = {
  台北市: { latitude: 25.0478, longitude: 121.517 },
  新北市: { latitude: 25.0124, longitude: 121.4657 },
  基隆市: { latitude: 25.1316, longitude: 121.7446 },
  桃園市: { latitude: 24.9892, longitude: 121.3135 },
  新竹市: { latitude: 24.8016, longitude: 120.9716 },
  新竹縣: { latitude: 24.8387, longitude: 121.0177 },
  苗栗縣: { latitude: 24.5602, longitude: 120.8214 },
  台中市: { latitude: 24.1477, longitude: 120.6736 },
  彰化縣: { latitude: 24.0818, longitude: 120.5387 },
  南投縣: { latitude: 23.961, longitude: 120.9719 },
  雲林縣: { latitude: 23.7092, longitude: 120.5433 },
  嘉義市: { latitude: 23.4801, longitude: 120.4491 },
  嘉義縣: { latitude: 23.4589, longitude: 120.2929 },
  台南市: { latitude: 22.9918, longitude: 120.2008 },
  高雄市: { latitude: 22.6258, longitude: 120.2833 },
  屏東縣: { latitude: 22.6713, longitude: 120.4879 },
  宜蘭縣: { latitude: 24.8278, longitude: 121.7726 },
  花蓮縣: { latitude: 23.977, longitude: 121.6044 },
  台東縣: { latitude: 22.7583, longitude: 121.1444 },
  澎湖縣: { latitude: 23.5655, longitude: 119.5664 },
  金門縣: { latitude: 24.4321, longitude: 118.3186 },
  東京都: { latitude: 35.7148, longitude: 139.7967 },
  京都府: { latitude: 35.0037, longitude: 135.768 },
  大阪府: { latitude: 34.6687, longitude: 135.5013 },
  北海道: { latitude: 43.0618, longitude: 141.3545 },
  福岡縣: { latitude: 33.5902, longitude: 130.4017 },
  沖繩縣: { latitude: 26.2124, longitude: 127.6809 },
};

export function getDest(destId: string, cityOverride?: string) {
  if (cityOverride) {
    const byCity = PRESET_DESTINATIONS.find((d) => d.city === cityOverride);
    if (byCity && (!destId || byCity.city !== PRESET_DESTINATIONS.find((x) => x.id === destId)?.city)) {
      return {
        ...byCity,
        shortLabel: cityOverride,
        label: cityOverride,
      };
    }
    if (!byCity) {
      const coords = ALL_CITY_CENTERS[cityOverride] || {
        latitude: 25.0478,
        longitude: 121.517,
      };
      return {
        id: `city-${cityOverride}`,
        label: cityOverride,
        shortLabel: cityOverride,
        city: cityOverride,
        district: '',
        latitude: coords.latitude,
        longitude: coords.longitude,
      };
    }
  }
  return (
    PRESET_DESTINATIONS.find((d) => d.id === destId) || PRESET_DESTINATIONS[0]
  );
}

export function cityCenterAnchor(destId: string, cityOverride?: string): TripAnchor {
  const dest = getDest(destId, cityOverride);
  const label = cityOverride || dest.city;
  return {
    id: `center-${label}`,
    name: `📍 ${label}市區`,
    anchor_type: 'center',
    latitude: dest.latitude,
    longitude: dest.longitude,
  };
}

export function stationsForDest(destId: string, cityOverride?: string): TripAnchor[] {
  const city = cityOverride || getDest(destId).city;
  return CITY_STATIONS[city] || [];
}

export function hotelsForTrip(trip: TripState): TripAnchor[] {
  const city = trip.city || getDest(trip.destId).city;
  const list = [
    trip.hotel,
    ...(CITY_HOTELS[city] || []),
    ...trip.customHotels,
  ];
  const seen = new Set<string>();
  return list.filter((h) => {
    if (!h || seen.has(h.id)) return false;
    seen.add(h.id);
    return true;
  });
}

export function defaultHotelForDest(destId: string, cityOverride?: string): TripAnchor {
  const dest = getDest(destId, cityOverride);
  const city = cityOverride || dest.city;
  return (
    CITY_HOTELS[city]?.[0] || {
      id: `hotel-${city}`,
      name: `🏨 ${city}市區住宿`,
      anchor_type: 'hotel',
      latitude: dest.latitude,
      longitude: dest.longitude,
    }
  );
}

// ---------------------------------------------------------------------------
// Time helpers
// ---------------------------------------------------------------------------

export function timeToMins(t: string): number {
  const [h, m] = (t || '00:00').split(':').map((n) => parseInt(n, 10) || 0);
  return h * 60 + m;
}

export function minsToTime(mins: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(mins)));
  return `${String(Math.floor(clamped / 60)).padStart(2, '0')}:${String(
    clamped % 60
  ).padStart(2, '0')}`;
}

export function nightsLabel(numDays: number): string {
  return numDays <= 1 ? '一日遊' : `${numDays} 天 ${numDays - 1} 夜`;
}

export const DAY_KIND_LABEL: Record<DayKind, string> = {
  single: '單日',
  arrival: '抵達日',
  middle: '暢遊日',
  departure: '回程日',
};

// ---------------------------------------------------------------------------
// Day skeleton builder
// ---------------------------------------------------------------------------

export function buildTripDays(trip: TripState): TripDay[] {
  const center = cityCenterAnchor(trip.destId, trip.city);
  const stations = stationsForDest(trip.destId, trip.city);
  const arrSt = stations.find((s) => s.id === trip.arrivalStationId) || null;
  const depSt = stations.find((s) => s.id === trip.departureStationId) || null;
  const n = Math.max(1, Math.min(7, trip.numDays));
  const baseDate =
    trip.startDate || (typeof window !== 'undefined' ? getLocalDateStr(1) : '');
  const days: TripDay[] = [];

  const mk = (
    dayIndex: number,
    kind: DayKind,
    startAnchor: TripAnchor,
    endAnchor: TripAnchor | null,
    startTime: string,
    endTime: string
  ): TripDay => {
    const dateStr = addDaysToDateStr(baseDate, dayIndex);
    return {
      id: `day-${dayIndex + 1}`,
      dayIndex,
      dateStr,
      dayOfWeek: getDayOfWeekFromDateStr(dateStr),
      kind,
      startAnchor,
      endAnchor,
      startTime,
      endTime,
      plans: [],
      activePlanIndex: 0,
      error: null,
    };
  };

  if (n === 1) {
    let end: TripAnchor | null = null;
    let endTime = '';
    if (trip.singleDayEnd === 'station' && depSt) {
      end = depSt;
      endTime = trip.departureTime || '17:00';
    } else if (trip.singleDayEnd === 'hotel') {
      end = trip.hotel;
      endTime = trip.dailyEnd || '20:00';
    }
    days.push(mk(0, 'single', arrSt || center, end, trip.arrivalTime || '10:00', endTime));
    return days;
  }

  days.push(
    mk(0, 'arrival', arrSt || center, trip.hotel, trip.arrivalTime || '10:00', trip.dailyEnd || '20:00')
  );
  for (let i = 1; i < n - 1; i++) {
    days.push(mk(i, 'middle', trip.hotel, trip.hotel, trip.dailyStart || '09:30', trip.dailyEnd || '20:00'));
  }
  days.push(
    mk(
      n - 1,
      'departure',
      trip.hotel,
      depSt,
      trip.dailyStart || '09:30',
      depSt ? trip.departureTime || '17:00' : ''
    )
  );
  return days;
}

/**
 * Category sequence for a day, sized to the day's time window so short days get fewer stops,
 * lunch/dinner only appear when the window covers meal time, and souvenirs are only bought
 * on the last day (no carrying bags around for days).
 */
export function buildDayBlocks(
  kind: DayKind,
  startTime: string,
  endTime: string,
  intentText = ''
): IntentStepBlock[] {
  const s = timeToMins(startTime);
  const e = endTime ? timeToMins(endTime) : 18 * 60 + 30;
  const wantsDinner = /晚餐|晚上吃|宵夜/.test(intentText);
  const excludeVisited = /排除去過|不要去過|沒去過|未訪|只排沒去|別排去過/.test(
    intentText
  );
  const wantsStreetFoodLunch =
    /(當地|在地|台灣|台南|高雄|台北|台中|嘉義)?的?小吃/.test(intentText) &&
    !/晚餐.{0,6}小吃|宵夜.{0,6}小吃/.test(intentText);
  const wantsStreetFoodDinner =
    /(晚餐|晚上|宵夜).{0,8}小吃|小吃.{0,8}(晚餐|晚上|宵夜)/.test(intentText);
  const blocks: IntentStepBlock[] = [];
  const push = (
    id: string,
    label: string,
    primary_category: string,
    sub_category: string,
    only_unvisited = false
  ) =>
    blocks.push({
      id,
      label,
      primary_category,
      sub_category,
      only_unvisited: excludeVisited || only_unvisited,
    });

  if (s <= 11 * 60 && e >= 12 * 60) {
    push('d-museum', '🏛️ 上午景點', 'museum_culture', 'museum', true);
  }
  if (s <= 13 * 60 + 30 && e >= 12 * 60) {
    push(
      'd-lunch',
      wantsStreetFoodLunch ? '🥢 午餐（在地小吃）' : '🍴 午餐',
      'restaurant',
      wantsStreetFoodLunch ? 'street_food' : 'meal'
    );
  }
  if (s <= 15 * 60 && e >= 16 * 60) {
    push('d-landmark', '⛩️ 下午景點／漫步', 'museum_culture', 'landmark');
  }
  if (s <= 16 * 60 + 30 && e >= 15 * 60 + 30) {
    push('d-snack', '☕ 下午茶／點心', 'restaurant', 'snack_dessert');
  }
  if ((wantsDinner || (endTime && e >= 19 * 60)) && s <= 18 * 60) {
    push(
      'd-dinner',
      wantsStreetFoodDinner ? '🥢 晚餐（在地小吃）' : '🍽️ 晚餐',
      'restaurant',
      wantsStreetFoodDinner ? 'street_food' : 'meal'
    );
  }
  if (kind === 'departure' || (kind === 'single' && blocks.length <= 4)) {
    push('d-souvenir', '🎁 順路買伴手禮', 'restaurant', 'souvenir');
  }
  if (blocks.length === 0) {
    push('d-landmark', '⛩️ 順路景點', 'museum_culture', 'landmark');
    push(
      'd-meal',
      wantsStreetFoodLunch ? '🥢 用餐（在地小吃）' : '🍴 用餐',
      'restaurant',
      wantsStreetFoodLunch ? 'street_food' : 'meal'
    );
  }
  return blocks;
}

// ---------------------------------------------------------------------------
// Natural-language parsing (typed or spoken)
// ---------------------------------------------------------------------------

const CN_DIGIT: Record<string, number> = {
  零: 0, 一: 1, 二: 2, 兩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10,
};

export function parseCnNumber(raw: string): number {
  const n = parseInt(raw, 10);
  if (!isNaN(n)) return n;
  if (raw in CN_DIGIT) return CN_DIGIT[raw];
  if (raw.startsWith('十')) return 10 + (CN_DIGIT[raw[1]] || 0);
  if (raw.length >= 2 && raw[1] === '十') {
    return (CN_DIGIT[raw[0]] || 0) * 10 + (CN_DIGIT[raw[2]] || 0);
  }
  return NaN;
}

export function parseNaturalTextControls(text: string): {
  times: string[];
  detectedStart?: string;
  detectedDep?: string;
  hasReturnKeyword: boolean;
  detectedMode?: TravelMode;
} {
  const clean = (text || '').trim();
  let detectedMode: TravelMode | undefined;
  if (/步行|走路|散步|用走的/.test(clean)) detectedMode = 'WALK';
  else if (/機車|騎車|摩托車|騎機車/.test(clean)) detectedMode = 'SCOOTER';
  else if (/開車|自駕|汽車/.test(clean)) detectedMode = 'DRIVE';

  const timeRegex =
    /(早上|上午|中午|下午|傍晚|晚上)?\s*(\d{1,2}|二十[一二三]?|十[一二三四五六七八九]?|[一二兩三四五六七八九])\s*(?:[:：點時])\s*(半|\d{1,2}|[一二三四五]十[一二三四五六七八九]?)?\s*分?/g;
  const times: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = timeRegex.exec(clean)) !== null) {
    const period = match[1] || '';
    let hh = parseCnNumber(match[2]);
    if (isNaN(hh)) continue;
    const minRaw = match[3] || '';
    let mm = 0;
    if (minRaw === '半') mm = 30;
    else if (minRaw) {
      const parsed = parseCnNumber(minRaw);
      mm = isNaN(parsed) ? 0 : parsed;
    }
    if ((period === '下午' || period === '傍晚' || period === '晚上') && hh < 12) hh += 12;
    if (hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) {
      times.push(`${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`);
    }
  }

  const hasReturnKeyword =
    /回程|回去|回台北|回家|坐高鐵回|搭高鐵回|坐火車回|搭火車回|離開|發車|的車/.test(clean);

  if (times.length >= 2) {
    return {
      times,
      detectedStart: times[0],
      detectedDep: hasReturnKeyword ? times[times.length - 1] : undefined,
      hasReturnKeyword,
      detectedMode,
    };
  }
  if (times.length === 1) {
    if (hasReturnKeyword && !/到|出發|抵達/.test(clean)) {
      return { times, detectedDep: times[0], hasReturnKeyword, detectedMode };
    }
    return { times, detectedStart: times[0], hasReturnKeyword, detectedMode };
  }
  return { times, hasReturnKeyword, detectedMode };
}

const RELATIVE_DAY: Array<[RegExp, number]> = [
  [/大後天/, 3],
  [/後天/, 2],
  [/明天|明日/, 1],
  [/今天|今日/, 0],
];

export interface ParsedTripText {
  destId?: string;
  city?: string;
  numDays?: number;
  startDate?: string;
  hotelName?: string;
  arrivalStationType?: 'hsr' | 'train';
  departureStationType?: 'hsr' | 'train';
  arrivalTime?: string;
  departureTime?: string;
  travelMode?: TravelMode;
  singleDayEnd?: SingleDayEnd;
}

const CN_WEEKDAY_MAP: Record<string, number> = {
  日: 0,
  天: 0,
  一: 1,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
};

function shortCleanPlaceName(name: string): string {
  return (name || '')
    .replace(/\([^)]*\)|（[^）]*）|【[^】]*】/g, '')
    .trim();
}

export function parseTripFromText(
  text: string,
  savedPlaces?: SavedPlace[]
): ParsedTripText {
  const clean = (text || '')
    .replace(/臺/g, '台')
    .trim();
  const out: ParsedTripText = {};
  if (!clean) return out;

  // Start date: explicit weekday ("下週三" / "週一" / "星期六") or relative day ("今天"/"明天"/"後天"/"大後天")
  if (typeof window !== 'undefined') {
    const wdMatch = clean.match(/(下個?|這個?|本)?(?:星期|週|周|禮拜)([日天一二三四五六])/);
    if (wdMatch) {
      const prefix = wdMatch[1] || '';
      const targetDow = CN_WEEKDAY_MAP[wdMatch[2]];
      if (targetDow !== undefined) {
        const todayDow = new Date().getDay();
        let diff = (targetDow - todayDow + 7) % 7;
        if (prefix.startsWith('下')) {
          diff = diff === 0 ? 7 : diff + (targetDow <= todayDow ? 0 : 7);
        }
        out.startDate = getLocalDateStr(diff);
      }
    } else {
      for (const [re, offset] of RELATIVE_DAY) {
        if (re.test(clean)) {
          out.startDate = getLocalDateStr(offset);
          break;
        }
      }
    }
  }

  // Destination: 1) Check all cities in ALL_CITY_CENTERS & PRESET_DESTINATIONS
  let bestIdx = Infinity;
  for (const dest of PRESET_DESTINATIONS) {
    const cityShort = dest.city.replace(/[市縣府都]$/, '');
    const distShort = dest.district.replace(/[區鄉鎮]$/, '');
    // Ignore "回台北" return phrase when finding destination
    const strippedForDest = clean.replace(/回(?:台北|高雄|台南|台中|桃園|新竹|嘉義)/g, '回程');
    const re = new RegExp(`${dest.city}|${cityShort}|${dest.district}|${distShort}`);
    const m = re.exec(strippedForDest);
    if (m && m.index < bestIdx) {
      bestIdx = m.index;
      out.destId = dest.id;
      out.city = dest.city;
    }
  }

  for (const cityKey of Object.keys(ALL_CITY_CENTERS)) {
    const shortKey = cityKey.replace(/[市縣府都]$/, '');
    if (shortKey.length < 2) continue;
    const strippedForDest = clean.replace(/回(?:台北|高雄|台南|台中|桃園|新竹|嘉義)/g, '回程');
    const m = new RegExp(`${cityKey}|${shortKey}`).exec(strippedForDest);
    if (m && m.index < bestIdx) {
      bestIdx = m.index;
      out.city = cityKey;
      const preset = PRESET_DESTINATIONS.find((d) => d.city === cityKey);
      if (preset) out.destId = preset.id;
    }
  }

  // Destination fallback: 2) If user named a saved place (e.g. "中午要在美觀園吃飯") without naming a city, use that place's city!
  if (!out.city && Array.isArray(savedPlaces) && savedPlaces.length > 0) {
    for (const p of savedPlaces) {
      const sn = shortCleanPlaceName(p.name).replace(/臺/g, '台');
      if (sn.length >= 2 && clean.includes(sn) && p.city) {
        out.city = p.city;
        const preset = PRESET_DESTINATIONS.find((d) => d.city === p.city);
        if (preset) out.destId = preset.id;
        break;
      }
    }
  }

  // Hotel
  const hotelMatch = clean.match(
    /住(?:在)?\s*([^\s，,。！!？?、]{2,14}?(?:大飯店|飯店|酒店|民宿|商旅|旅店|旅館|會館|行館|Hotel|hotel))/
  );
  if (hotelMatch) out.hotelName = hotelMatch[1];

  // Number of days
  const NUM = '(\\d|[一二兩三四五六七])';
  const dn = clean.match(new RegExp(`${NUM}\\s*天\\s*${NUM}\\s*夜`));
  const nights = clean.match(new RegExp(`住(?:個)?\\s*${NUM}\\s*晚|${NUM}\\s*晚`));
  const multiDays = clean.match(new RegExp(`${NUM}\\s*(?:日遊|日行程|天行程|天旅遊)`));
  const plainDays = clean.match(new RegExp(`(?<!第)${NUM}\\s*天(?!前|後)`));
  const nthDay = Array.from(clean.matchAll(new RegExp(`第\\s*${NUM}\\s*天`, 'g')))
    .map((m) => parseCnNumber(m[1]))
    .filter((n) => !isNaN(n));

  if (dn) {
    out.numDays = parseCnNumber(dn[1]);
  } else if (nights) {
    const n = parseCnNumber(nights[1] || nights[2]);
    if (!isNaN(n)) out.numDays = n + 1;
  } else if (multiDays) {
    out.numDays = parseCnNumber(multiDays[1]);
  } else if (plainDays) {
    out.numDays = parseCnNumber(plainDays[1]);
  } else if (nthDay.length > 0) {
    out.numDays = Math.max(...nthDay);
  } else if (/過夜|住一晚/.test(clean) || out.hotelName) {
    out.numDays = 2;
  } else if (/當天來回|一日|一天|單日|半日|下午茶行程/.test(clean)) {
    out.numDays = 1;
  } else {
    const found = RELATIVE_DAY.map(([re, d]) => {
      const m = re.exec(clean);
      return m ? { idx: m.index, d } : null;
    }).filter(Boolean) as Array<{ idx: number; d: number }>;
    const unique = found.filter(
      (f, i) => !found.some((g, j) => j !== i && g.idx <= f.idx && g.idx + 3 > f.idx && g.d > f.d)
    );
    if (unique.length >= 2) {
      const ds = unique.map((u) => u.d);
      out.numDays = Math.max(...ds) - Math.min(...ds) + 1;
    } else {
      // Casual single-sentence request with no overnight keywords -> default cleanly to 1 day!
      out.numDays = 1;
    }
  }

  if (out.numDays !== undefined && (isNaN(out.numDays) || out.numDays < 1)) {
    delete out.numDays;
  } else if (out.numDays) {
    out.numDays = Math.min(7, out.numDays);
  }

  // Stations: first mention = arrival, last mention = departure
  const stationMentions = Array.from(clean.matchAll(/高鐵|火車|台鐵/g)).map((m) =>
    m[0] === '高鐵' ? ('hsr' as const) : ('train' as const)
  );
  if (stationMentions.length > 0) {
    out.arrivalStationType = stationMentions[0];
    out.departureStationType = stationMentions[stationMentions.length - 1];
  }

  const ctrl = parseNaturalTextControls(clean);
  if (ctrl.detectedStart) {
    out.arrivalTime = ctrl.detectedStart;
  } else if (/下午開始|午後|下午茶行程|下午半日/.test(clean)) {
    out.arrivalTime = '14:00';
  } else if (/傍晚|晚上開始|晚餐行程|夜市行程/.test(clean)) {
    out.arrivalTime = '17:30';
  } else if (
    /一日|一天|單日|整天|早上|上午|中午|午餐|中餐|行程|玩/.test(clean)
  ) {
    out.arrivalTime = '10:00';
  }
  if (ctrl.detectedDep) out.departureTime = ctrl.detectedDep;
  if (ctrl.detectedMode) out.travelMode = ctrl.detectedMode;

  // Single-day ending
  if ((out.numDays ?? 1) === 1) {
    if (ctrl.detectedDep && stationMentions.length > 0) out.singleDayEnd = 'station';
    else if (out.hotelName) out.singleDayEnd = 'hotel';
    else if (ctrl.detectedDep) out.singleDayEnd = 'station';
    else out.singleDayEnd = 'none';
  }

  return out;
}

/** Merge parsed text into trip settings (does not touch generated plans) */
export function applyParsedToTrip(trip: TripState, parsed: ParsedTripText): TripState {
  let next: TripState = { ...trip };
  const targetCity = parsed.city || (parsed.destId ? getDest(parsed.destId).city : undefined);
  const currentCity = trip.city || getDest(trip.destId).city;

  if (targetCity && targetCity !== currentCity) {
    const matchedPreset =
      (parsed.destId ? PRESET_DESTINATIONS.find((d) => d.id === parsed.destId) : null) ||
      PRESET_DESTINATIONS.find((d) => d.city === targetCity) ||
      PRESET_DESTINATIONS[0];
    next = {
      ...next,
      destId: matchedPreset.id,
      city: targetCity,
      hotel: defaultHotelForDest(matchedPreset.id, targetCity),
      customHotels: [],
      arrivalStationId: '',
      departureStationId: '',
    };
  } else if (parsed.destId && parsed.destId !== trip.destId) {
    next = {
      ...next,
      destId: parsed.destId,
      city: getDest(parsed.destId).city,
    };
  }

  if (parsed.numDays) next.numDays = parsed.numDays;
  if (parsed.startDate) next.startDate = parsed.startDate;
  if (parsed.travelMode) next.travelMode = parsed.travelMode;
  if (parsed.arrivalTime) next.arrivalTime = parsed.arrivalTime;
  if (parsed.departureTime) next.departureTime = parsed.departureTime;
  if (parsed.singleDayEnd) next.singleDayEnd = parsed.singleDayEnd;

  const activeCity = next.city || getDest(next.destId).city;
  const stations = stationsForDest(next.destId, activeCity);
  const pickStation = (type?: 'hsr' | 'train') =>
    type
      ? (stations.find((s) => s.anchor_type === type) || stations[0])?.id || ''
      : undefined;
  const arr = pickStation(parsed.arrivalStationType);
  const dep = pickStation(parsed.departureStationType);
  if (arr !== undefined) next.arrivalStationId = arr;
  if (dep !== undefined) next.departureStationId = dep;

  if (parsed.hotelName) {
    const all = [...(CITY_HOTELS[activeCity] || []), ...next.customHotels];
    const short = parsed.hotelName.replace(/[\s（）()]/g, '');
    const known = all.find((h) => {
      const hn = h.name.replace(/^🏨\s*/, '').replace(/[\s（）()]/g, '');
      return hn.includes(short) || short.includes(hn.slice(0, Math.min(4, hn.length)));
    });
    if (known) {
      next.hotel = known;
    } else {
      const dest = getDest(next.destId, activeCity);
      const custom: TripAnchor = {
        id: `custom-${short}`,
        name: `🏨 ${parsed.hotelName}`,
        anchor_type: 'hotel',
        latitude: dest.latitude,
        longitude: dest.longitude,
        needsGeocode: true,
      };
      next.hotel = custom;
      next.customHotels = [...next.customHotels.filter((h) => h.id !== custom.id), custom];
    }
  }
  return next;
}

export const DEFAULT_TRIP_TEXT = '';

export function createBaseTrip(
  destId?: string,
  travelMode?: TravelMode,
  city?: string
): TripState {
  const id = destId || PRESET_DESTINATIONS[0].id;
  const resolvedCity = city || getDest(id).city;
  return {
    destId: id,
    city: resolvedCity,
    numDays: 1,
    startDate: typeof window !== 'undefined' ? getLocalDateStr(1) : '',
    hotel: defaultHotelForDest(id, resolvedCity),
    customHotels: [],
    arrivalStationId: '',
    departureStationId: '',
    arrivalTime: '10:00',
    departureTime: '17:00',
    dailyStart: '09:30',
    dailyEnd: '20:00',
    singleDayEnd: 'none',
    travelMode: travelMode || 'SCOOTER',
    days: [],
    activeDayIndex: 0,
  };
}

/** Build a fresh trip from a full sentence (presets / voice): unspecified fields fall back to defaults */
export function tripFromText(
  text: string,
  fallbackDestId?: string,
  fallbackMode?: TravelMode,
  savedPlaces?: SavedPlace[]
): TripState {
  const t = applyParsedToTrip(
    createBaseTrip(fallbackDestId, fallbackMode),
    parseTripFromText(text, savedPlaces)
  );
  return { ...t, days: buildTripDays(t) };
}

export function createDefaultTrip(): TripState {
  const base = createBaseTrip();
  return { ...base, days: buildTripDays(base) };
}

