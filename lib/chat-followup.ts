import {
  ALL_CITY_CENTERS,
  TripDay,
  parseCnNumber,
} from '@/lib/trip-planner';
import { calculateDistanceMeters } from '@/lib/geo-utils';
import { isPlaceClosedAllDay } from '@/lib/opening-hours';
import { CategoryConfig, ItineraryStop, SavedPlace } from '@/types/place';

export type FollowUpCommand =
  | { type: 'next_single_pick' }
  | { type: 'refine_single_unvisited' }
  | {
      type: 'swap_itinerary_stop';
      dayIndex: number;
      stopIndex: number;
      slotLabel: string;
      requestedSubCategory?: string | null;
      requestedKeywordRegex?: RegExp | null;
    }
  | {
      type: 'remove_itinerary_stop';
      dayIndex: number;
      stopIndex: number;
      slotLabel: string;
    }
  | {
      type: 'replan_with_modifier';
      appendPrompt: string;
      label: string;
    };

const SWAP_WORDS = /換|不好|不要|別間|別家|改吃|改去|替換|重挑|重抽|再抽|下一間|不喜歡|不推|不想吃|不想去/;
const REMOVE_WORDS = /刪掉|刪除|拿掉|取消|移除|跳過/;
const NEW_TRIP_WORDS =
  /一日遊|一日行程|半日遊|半日行程|\d+\s*天|[一二兩三四五六七]\s*天|住.*(?:飯店|酒店|民宿)|重新排|排新行程/;

function parseTimeToMins(hhmm: string): number {
  const m = (hhmm || '').match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return 12 * 60;
  return Number(m[1]) * 60 + Number(m[2]);
}

function detectExplicitCity(clean: string): string | null {
  for (const fullCity of Object.keys(ALL_CITY_CENTERS)) {
    const short = fullCity.replace(/[市縣府]$/, '');
    if (clean.includes(fullCity) || (short.length >= 2 && clean.includes(short))) {
      return fullCity;
    }
  }
  return null;
}

function detectRequestedCategory(
  clean: string,
  categoryConfigs: CategoryConfig[]
): { subCategory: string | null; keywordRegex: RegExp | null } {
  if (/改吃|換成|改去|想吃|想要/.test(clean)) {
    for (const cfg of categoryConfigs) {
      const parts = (cfg.sub_label || '')
        .split(/[／/、\s]+/)
        .map((s) => s.trim())
        .filter((s) => s.length >= 2);
      if (parts.some((p) => clean.includes(p))) {
        return { subCategory: cfg.sub_category, keywordRegex: null };
      }
    }
    if (/小吃/.test(clean)) {
      return { subCategory: 'street_food', keywordRegex: null };
    }
    if (/咖啡/.test(clean)) {
      return {
        subCategory: 'snack_dessert',
        keywordRegex: /咖啡|cafe|coffee|拿鐵|手沖/i,
      };
    }
    if (/甜點|蛋糕|冰|豆花|下午茶/.test(clean)) {
      return { subCategory: 'snack_dessert', keywordRegex: null };
    }
    if (/正餐|餐廳/.test(clean)) {
      return { subCategory: 'meal', keywordRegex: null };
    }
    if (/酒吧|小酌/.test(clean)) {
      return { subCategory: 'bar', keywordRegex: null };
    }
    if (/伴手禮|名產/.test(clean)) {
      return { subCategory: 'souvenir', keywordRegex: null };
    }
  }
  return { subCategory: null, keywordRegex: null };
}

function findTargetStopInDay(
  clean: string,
  stops: ItineraryStop[]
): { stopIndex: number; slotLabel: string } | null {
  if (stops.length === 0) return null;

  // 1. Explicit stop number ("第2站", "第三站")
  const numMatch = clean.match(/第\s*([一二三四五六七八九\d]+)\s*[站個間]/);
  if (numMatch) {
    const idx = parseCnNumber(numMatch[1]) - 1;
    if (idx >= 0 && idx < stops.length) {
      return { stopIndex: idx, slotLabel: `第 ${idx + 1} 站` };
    }
  }

  // 2. Named place in current day
  for (let i = 0; i < stops.length; i++) {
    const name = stops[i].place.name || '';
    const base = name.replace(/\([^)]*\)|（[^）]*）/g, '').trim();
    if (
      (name.length >= 2 && clean.includes(name)) ||
      (base.length >= 2 && clean.includes(base))
    ) {
      return { stopIndex: i, slotLabel: base || name };
    }
  }

  // 3. Meal / time-of-day slot cues
  if (/中午|午餐|中餐/.test(clean)) {
    const lunchIdx = stops.findIndex((s) => {
      const m = parseTimeToMins(s.arrival_time);
      return (
        s.place.primary_category === 'restaurant' &&
        m >= 10 * 60 + 30 &&
        m <= 14 * 60 + 30
      );
    });
    if (lunchIdx >= 0) return { stopIndex: lunchIdx, slotLabel: '中午' };
    const firstFood = stops.findIndex(
      (s) =>
        s.place.sub_category === 'meal' ||
        s.place.sub_category === 'street_food'
    );
    if (firstFood >= 0) return { stopIndex: firstFood, slotLabel: '中午' };
  }

  if (/晚餐|晚上|宵夜/.test(clean)) {
    for (let i = stops.length - 1; i >= 0; i--) {
      const m = parseTimeToMins(stops[i].arrival_time);
      if (
        stops[i].place.primary_category === 'restaurant' &&
        m >= 16 * 60 + 30
      ) {
        return { stopIndex: i, slotLabel: '晚餐' };
      }
    }
    for (let i = stops.length - 1; i >= 0; i--) {
      if (
        stops[i].place.sub_category === 'meal' ||
        stops[i].place.sub_category === 'street_food'
      ) {
        return { stopIndex: i, slotLabel: '晚餐' };
      }
    }
  }

  if (/下午茶|點心|甜點|咖啡/.test(clean)) {
    const idx = stops.findIndex(
      (s) =>
        s.place.sub_category === 'snack_dessert' ||
        /咖啡|甜點|冰|豆花|茶/.test(s.place.name)
    );
    if (idx >= 0) return { stopIndex: idx, slotLabel: '下午茶' };
  }

  if (/伴手禮|名產/.test(clean)) {
    const idx = stops.findIndex((s) => s.place.sub_category === 'souvenir');
    if (idx >= 0) return { stopIndex: idx, slotLabel: '伴手禮' };
  }

  if (/上午|早上|第一站/.test(clean)) {
    return { stopIndex: 0, slotLabel: '上午' };
  }

  if (/下午/.test(clean)) {
    const idx = stops.findIndex((s) => {
      const m = parseTimeToMins(s.arrival_time);
      return m >= 13 * 60 + 30 && m <= 17 * 60;
    });
    if (idx >= 0) return { stopIndex: idx, slotLabel: '下午' };
  }

  if (/最後/.test(clean)) {
    return { stopIndex: stops.length - 1, slotLabel: '最後一站' };
  }

  return null;
}

export function parseFollowUpCommand(
  rawText: string,
  ctx: {
    hasActiveItinerary: boolean;
    hasActiveSinglePick: boolean;
    activeDayIndex: number;
    days: TripDay[];
    categoryConfigs: CategoryConfig[];
  }
): FollowUpCommand | null {
  const clean = (rawText || '').replace(/臺/g, '台').trim();
  if (!clean) return null;

  // If user is clearly asking for a brand-new trip or mentions a city + recommend, do NOT hijack as follow-up
  if (NEW_TRIP_WORDS.test(clean)) return null;
  const mentionedCity = detectExplicitCity(clean);
  if (mentionedCity && /推薦|介紹|找一間|找一家|想去|要去|去/.test(clean)) {
    return null;
  }

  // 1. Follow-up on active single-place recommendation
  if (ctx.hasActiveSinglePick) {
    if (/排除去過|不要去過|沒去過|未訪/.test(clean)) {
      return { type: 'refine_single_unvisited' };
    }
    if (SWAP_WORDS.test(clean) && !mentionedCity) {
      return { type: 'next_single_pick' };
    }
  }

  // 2. Follow-up on active itinerary
  if (ctx.hasActiveItinerary && ctx.days.length > 0) {
    // Global replan modifiers
    if (
      /排除去過|不要去過|只要沒去過|只排沒去過/.test(clean) &&
      !SWAP_WORDS.test(clean.replace(/不要去過/g, ''))
    ) {
      return {
        type: 'replan_with_modifier',
        appendPrompt: '排除去過的地方',
        label: '排除去過的地方並重新安排',
      };
    }
    if (/改成開車|換開車|改開車/.test(clean)) {
      return {
        type: 'replan_with_modifier',
        appendPrompt: '開車',
        label: '切換為開車並重新安排',
      };
    }
    if (/改成騎車|改騎機車|換騎車/.test(clean)) {
      return {
        type: 'replan_with_modifier',
        appendPrompt: '騎機車',
        label: '切換為騎機車並重新安排',
      };
    }
    if (/改成步行|改走路|用走的/.test(clean)) {
      return {
        type: 'replan_with_modifier',
        appendPrompt: '步行',
        label: '切換為步行並重新安排',
      };
    }

    // Detect day index (e.g. "第2天", "第二天", "Day 2")
    let dayIndex = Math.min(ctx.activeDayIndex, ctx.days.length - 1);
    const dayMatch = clean.match(/(?:第\s*([一二三四五六七\d]+)\s*天|day\s*(\d+))/i);
    if (dayMatch) {
      const parsed = parseCnNumber(dayMatch[1] || dayMatch[2]);
      if (parsed >= 1 && parsed <= ctx.days.length) {
        dayIndex = parsed - 1;
      }
    }

    const targetDay = ctx.days[dayIndex];
    const activePlan =
      targetDay?.plans[targetDay.activePlanIndex] || targetDay?.plans[0];
    const stops = activePlan?.stops || [];

    const isSwap = SWAP_WORDS.test(clean);
    const isRemove = REMOVE_WORDS.test(clean) && !/換|改吃|改去/.test(clean);

    if (isSwap || isRemove) {
      // Search target day first, then across all days if user named a specific place
      let target = findTargetStopInDay(clean, stops);
      if (!target) {
        for (let dIdx = 0; dIdx < ctx.days.length; dIdx++) {
          const dPlan =
            ctx.days[dIdx].plans[ctx.days[dIdx].activePlanIndex] ||
            ctx.days[dIdx].plans[0];
          const found = findTargetStopInDay(clean, dPlan?.stops || []);
          if (found) {
            dayIndex = dIdx;
            target = found;
            break;
          }
        }
      }

      if (target) {
        if (isRemove) {
          return {
            type: 'remove_itinerary_stop',
            dayIndex,
            stopIndex: target.stopIndex,
            slotLabel: target.slotLabel,
          };
        }
        const catReq = detectRequestedCategory(clean, ctx.categoryConfigs);
        return {
          type: 'swap_itinerary_stop',
          dayIndex,
          stopIndex: target.stopIndex,
          slotLabel: target.slotLabel,
          requestedSubCategory: catReq.subCategory,
          requestedKeywordRegex: catReq.keywordRegex,
        };
      }
    }
  }

  return null;
}

export function findReplacementForStop(params: {
  targetStop: ItineraryStop;
  prevCoord: { lat: number; lng: number };
  allPlaces: SavedPlace[];
  usedPlaceIds: Set<string>;
  rejectedIds: Set<string>;
  targetCity: string;
  dayOfWeek: number;
  excludeVisited: boolean;
  requestedSubCategory?: string | null;
  requestedKeywordRegex?: RegExp | null;
}): SavedPlace | null {
  const {
    targetStop,
    prevCoord,
    allPlaces,
    usedPlaceIds,
    rejectedIds,
    targetCity,
    dayOfWeek,
    excludeVisited,
    requestedSubCategory,
    requestedKeywordRegex,
  } = params;

  const isEligible = (p: SavedPlace) => {
    if (p.id === targetStop.place.id) return false;
    if (usedPlaceIds.has(p.id) || rejectedIds.has(p.id)) return false;
    if (p.visit_status === 'visited_skip') return false;
    if (excludeVisited && p.visit_status === 'visited_revisit') return false;
    if (
      p.business_status === 'CLOSED_PERMANENTLY' ||
      p.business_status === 'CLOSED_TEMPORARILY'
    ) {
      return false;
    }
    return true;
  };

  // 1. Check stop.alternatives first if no category override was requested
  if (!requestedSubCategory && !requestedKeywordRegex) {
    const altHit = (targetStop.alternatives || [])
      .map((a) => a.place)
      .filter((p) => isEligible(p) && !isPlaceClosedAllDay(p.opening_hours_json, dayOfWeek));
    if (altHit.length > 0) {
      return altHit[0];
    }
  }

  const desiredSub = requestedSubCategory || targetStop.place.sub_category;
  const desiredPrimary = targetStop.place.primary_category;

  const cityEligible = allPlaces.filter(
    (p) => p.city === targetCity && isEligible(p)
  );

  const rank = (list: SavedPlace[]) =>
    [...list].sort((a, b) => {
      const aClosed = isPlaceClosedAllDay(a.opening_hours_json, dayOfWeek);
      const bClosed = isPlaceClosedAllDay(b.opening_hours_json, dayOfWeek);
      if (aClosed !== bClosed) return aClosed ? 1 : -1;

      const da = calculateDistanceMeters(
        prevCoord.lat,
        prevCoord.lng,
        a.latitude,
        a.longitude
      );
      const db = calculateDistanceMeters(
        prevCoord.lat,
        prevCoord.lng,
        b.latitude,
        b.longitude
      );
      const scoreA = da / 250 - (a.rating ?? 4.3) * 1.2;
      const scoreB = db / 250 - (b.rating ?? 4.3) * 1.2;
      return scoreA - scoreB;
    });

  // 2. Strict keyword override (e.g. "改吃咖啡廳")
  if (requestedKeywordRegex) {
    const kwPool = cityEligible.filter((p) =>
      requestedKeywordRegex.test(
        `${p.name} ${p.user_notes || ''} ${(p.custom_tags || []).join(' ')}`
      )
    );
    if (kwPool.length > 0) return rank(kwPool)[0];
  }

  // 3. Exact sub_category match
  const exactSubPool = cityEligible.filter((p) => p.sub_category === desiredSub);
  if (exactSubPool.length > 0) return rank(exactSubPool)[0];

  // 4. Meal <-> street_food interchangeable fallback
  if (desiredSub === 'meal' || desiredSub === 'street_food') {
    const foodPool = cityEligible.filter(
      (p) => p.sub_category === 'meal' || p.sub_category === 'street_food'
    );
    if (foodPool.length > 0) return rank(foodPool)[0];
  }

  // 5. Same primary category fallback
  const primaryPool = cityEligible.filter(
    (p) => p.primary_category === desiredPrimary
  );
  if (primaryPool.length > 0) return rank(primaryPool)[0];

  return null;
}
