import { ALL_CITY_CENTERS } from '@/lib/trip-planner';
import { getWeekdayHoursSummary, isPlaceClosedAllDay } from '@/lib/opening-hours';
import { calculateDistanceMeters } from '@/lib/geo-utils';
import { buildCategoryMatchKeywords } from '@/lib/custom-category-matcher';
import { CategoryConfig, SavedPlace } from '@/types/place';

export interface SingleRecommendIntent {
  isSingleRecommend: boolean;
  cityQuery: string | null;       // e.g. '嘉義' or '嘉義市'
  matchedCities: string[];        // e.g. ['嘉義市', '嘉義縣']
  districtQuery: string | null;   // e.g. '東區'
  targetSubCategory: string | null;
  isCustomSubCategory: boolean;
  keywordLabel: string;           // e.g. '咖啡廳', '牛肉湯', '酒吧'
  keywordRegex: RegExp | null;
  excludeVisited: boolean;
  wantsNearby: boolean;
  diningOnly: boolean;
}

export interface SingleRecommendResult {
  intent: SingleRecommendIntent;
  candidates: SavedPlace[];
  cityLabel: string;
  usedFallbackCategory: boolean;
}

const SINGLE_RECOMMEND_TRIGGER =
  /推薦|介紹|找一間|找一家|找個|挑一間|挑一家|給我一間|給我一家|來一間|來一家|哪裡有|哪裡吃|現在想吃|附近想吃|附近吃什麼|附近有什麼|想吃什麼|隨便抽|幫我抽|抽一間|抽一家|想喝|想吃|有沒有.*(?:推薦|好喝|好吃|好玩|店|廳|館|吧|咖啡|茶|小吃|餐廳|甜點|冰|麵|飯|湯)/;

const MULTI_STOP_ITINERARY_TRIGGER =
  /一日遊|一日行程|半日遊|半日行程|\d+\s*天|[一二兩三四五六七]\s*天|幾天|過夜|住一晚|住.*(?:飯店|酒店|民宿|商旅)|順路排|安排.*(?:行程|旅)|幫我排.*行程|其他行程/;

const SPECIFIC_KEYWORD_RULES: Array<{
  trigger: RegExp;
  label: string;
  matchRegex: RegExp;
  fallbackSubCategory: string;
}> = [
  {
    trigger: /咖啡廳|咖啡館|咖啡店|喝咖啡|咖啡|cafe|coffee/i,
    label: '咖啡廳',
    matchRegex: /咖啡|cafe|coffee|拿鐵|手沖|冰滴|espresso|roaster/i,
    fallbackSubCategory: 'snack_dessert',
  },
  {
    trigger: /飲料店|手搖飲|手搖|奶茶|喝飲料|茶飲/,
    label: '飲料店',
    matchRegex: /飲料|手搖|奶茶|紅茶|綠茶|烏龍|青茶|冬瓜茶|果汁|木瓜牛奶|茶飲|boba/i,
    fallbackSubCategory: 'snack_dessert',
  },
  {
    trigger: /甜點店|甜點|蛋糕|布丁|下午茶|烘焙|麵包/,
    label: '甜點／下午茶',
    matchRegex: /甜點|甜品|蛋糕|布丁|豆花|泡芙|鬆餅|烘焙|麵包|下午茶|千層|巴斯克|和菓子|白糖粿/i,
    fallbackSubCategory: 'snack_dessert',
  },
  {
    trigger: /冰店|吃冰|刨冰|剉冰|挫冰|雪花冰|冰淇淋|豆花|甜湯/,
    label: '冰品／甜湯',
    matchRegex: /冰|豆花|甜湯|仙草|愛玉|圓仔|八寶冰/i,
    fallbackSubCategory: 'snack_dessert',
  },
  {
    trigger: /牛肉湯/,
    label: '牛肉湯',
    matchRegex: /牛肉湯|溫體牛/i,
    fallbackSubCategory: 'street_food',
  },
  {
    trigger: /拉麵|牛肉麵|麵店|意麵|乾麵|米粉/,
    label: '麵食',
    matchRegex: /拉麵|牛肉麵|麵|米粉|冬粉|粄條|粿條/i,
    fallbackSubCategory: 'street_food',
  },
  {
    trigger: /火鍋|麻辣鍋|涮涮鍋|羊肉爐|薑母鴨|鍋物/,
    label: '火鍋',
    matchRegex: /火鍋|鍋物|麻辣鍋|涮涮鍋|壽喜燒|羊肉爐|薑母鴨|燻羊肉/i,
    fallbackSubCategory: 'meal',
  },
  {
    trigger: /燒烤|燒肉|串燒|烤肉|居酒屋/,
    label: '燒烤／居酒屋',
    matchRegex: /燒烤|燒肉|串燒|烤肉|炭烤|居酒屋|烤雞|bbq|izakaya/i,
    fallbackSubCategory: 'meal',
  },
  {
    trigger: /酒吧|餐酒館|小酌|精釀|啤酒|喝酒|微醺/,
    label: '酒吧／餐酒館',
    matchRegex: /酒吧|餐酒|精釀|啤酒|調酒|小酌|微醺|bistro|\bbar\b|wine|pub|酣呷|赫玖/i,
    fallbackSubCategory: 'bar',
  },
  {
    trigger: /伴手禮|名產|餅店|糕餅/,
    label: '伴手禮／名產',
    matchRegex: /伴手禮|名產|餅|糕|煎餅|鳳梨酥|蛋黃酥|蛋糕|布丁|肉乾|地瓜酥/i,
    fallbackSubCategory: 'souvenir',
  },
  {
    trigger: /小吃|在地小吃|銅板美食|路邊攤/,
    label: '在地小吃',
    matchRegex: /小吃|牛肉湯|米糕|碗粿|鹹粥|肉燥|滷肉|蝦仁飯|鴨肉|臭豆腐|肉圓|餛飩|湯包|水煎包|割包|刈包|春捲/i,
    fallbackSubCategory: 'street_food',
  },
  {
    trigger: /正餐|餐廳|吃飯|午餐|晚餐|中餐/,
    label: '正餐餐廳',
    matchRegex: /餐廳|餐館|料理|食堂|小館|火鍋|燒肉|牛排|義大利麵|披薩|漢堡|咖哩|海產|熱炒/i,
    fallbackSubCategory: 'meal',
  },
  {
    trigger: /博物館|美術館|展館|展覽|文創園區|觀光工廠/,
    label: '博物館／展館',
    matchRegex: /博物館|美術館|展|藝術中心|文化中心|故事館|觀光工廠|文創|劇院/i,
    fallbackSubCategory: 'museum',
  },
  {
    trigger: /古蹟|地標|老街|景點|廟|神社/,
    label: '古蹟／地標',
    matchRegex: /古蹟|地標|老街|古堡|樹屋|砲台|書院|教堂|廟|宮|碼頭|漁港|遺址/i,
    fallbackSubCategory: 'landmark',
  },
  {
    trigger: /步道|公園|踏青|看海|風景區|戶外/,
    label: '自然／步道',
    matchRegex: /步道|公園|濕地|海灘|觀景|風景|農場|牧場|森林/i,
    fallbackSubCategory: 'trail',
  },
  {
    trigger: /夜市|市集|商圈|逛街|百貨|書店/,
    label: '市集／逛街',
    matchRegex: /夜市|市集|商圈|百貨|商場|書店|選物|outlet|mall/i,
    fallbackSubCategory: 'other',
  },
];

const SHORT_CITY_GROUPS: Array<{ short: string; cities: string[] }> = [
  { short: '嘉義', cities: ['嘉義市', '嘉義縣'] },
  { short: '新竹', cities: ['新竹市', '新竹縣'] },
  { short: '台北', cities: ['台北市', '新北市'] },
  { short: '新北', cities: ['新北市'] },
  { short: '基隆', cities: ['基隆市'] },
  { short: '桃園', cities: ['桃園市'] },
  { short: '苗栗', cities: ['苗栗縣'] },
  { short: '台中', cities: ['台中市'] },
  { short: '彰化', cities: ['彰化縣'] },
  { short: '南投', cities: ['南投縣'] },
  { short: '雲林', cities: ['雲林縣'] },
  { short: '台南', cities: ['台南市'] },
  { short: '高雄', cities: ['高雄市'] },
  { short: '屏東', cities: ['屏東縣'] },
  { short: '宜蘭', cities: ['宜蘭縣'] },
  { short: '花蓮', cities: ['花蓮縣'] },
  { short: '台東', cities: ['台東縣'] },
  { short: '澎湖', cities: ['澎湖縣'] },
  { short: '金門', cities: ['金門縣'] },
  { short: '東京', cities: ['東京都'] },
  { short: '京都', cities: ['京都府'] },
  { short: '大阪', cities: ['大阪府'] },
  { short: '北海道', cities: ['北海道'] },
  { short: '福岡', cities: ['福岡縣'] },
  { short: '沖繩', cities: ['沖繩縣'] },
];

const DEFAULT_SUB_SET = new Set([
  'meal',
  'street_food',
  'snack_dessert',
  'souvenir',
  'bar',
  'museum',
  'landmark',
  'amusement_park',
  'trail',
  'other',
]);

export function detectSingleRecommendQuery(
  rawText: string,
  categoryConfigs: CategoryConfig[]
): SingleRecommendIntent | null {
  const clean = (rawText || '').replace(/臺/g, '台').trim();
  if (!clean) return null;
  if (MULTI_STOP_ITINERARY_TRIGGER.test(clean)) return null;
  if (!SINGLE_RECOMMEND_TRIGGER.test(clean)) return null;

  // 1. Detect city (exact full city name first, then short city group like "嘉義" -> ["嘉義市", "嘉義縣"])
  let cityQuery: string | null = null;
  let matchedCities: string[] = [];

  for (const fullCity of Object.keys(ALL_CITY_CENTERS)) {
    if (clean.includes(fullCity)) {
      cityQuery = fullCity;
      matchedCities = [fullCity];
      break;
    }
  }
  if (matchedCities.length === 0) {
    for (const grp of SHORT_CITY_GROUPS) {
      if (clean.includes(grp.short)) {
        cityQuery = grp.short;
        matchedCities = grp.cities;
        break;
      }
    }
  }

  // 2. Detect optional district (e.g. "東區", "中西區", "鹽埕區", "安平區")
  const distMatch = clean.match(/([\u4e00-\u9fff]{1,3}(?:區|鄉|鎮))/);
  const districtQuery =
    distMatch && !/市區|地區|全區|風景區|園區/.test(distMatch[1])
      ? distMatch[1]
      : null;

  const excludeVisited = /排除去過|不要去過|沒去過|未訪|只排沒去|別排去過/.test(
    clean
  );
  const wantsNearby =
    matchedCities.length === 0 && /附近|現在|身邊|周圍|這邊|這裡/.test(clean);
  const diningOnly = /吃|喝|美食|餐廳|小吃|咖啡|甜點|飲料|酒|麵|飯|湯|鍋|冰/.test(
    clean
  );

  // 3. Match user's custom or default categoryConfigs first (including synonym match for custom categories!)
  let targetSubCategory: string | null = null;
  let isCustomSubCategory = false;
  let keywordLabel = diningOnly ? '美食推薦' : '精選地點';
  let keywordRegex: RegExp | null = null;

  // Prefer user's custom subcategories first
  const sortedConfigs = [...categoryConfigs].sort((a, b) => {
    const aCustom = !DEFAULT_SUB_SET.has(a.sub_category) ? 0 : 1;
    const bCustom = !DEFAULT_SUB_SET.has(b.sub_category) ? 0 : 1;
    return aCustom - bCustom;
  });

  for (const cfg of sortedConfigs) {
    const isCustom = !DEFAULT_SUB_SET.has(cfg.sub_category);
    const subParts = (cfg.sub_label || '')
      .split(/[／/、\s]+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 2);
    const directHit = subParts.some((part) => clean.includes(part));
    const customSynHit =
      isCustom &&
      buildCategoryMatchKeywords(cfg).some(
        (kw) => kw.length >= 2 && clean.toLowerCase().includes(kw.toLowerCase())
      );
    if (directHit || customSynHit) {
      targetSubCategory = cfg.sub_category;
      isCustomSubCategory = isCustom;
      keywordLabel = cfg.sub_label;
      break;
    }
  }

  // 4. Match specific keyword rules (e.g. "咖啡廳", "牛肉湯", "拉麵", "酒吧")
  for (const rule of SPECIFIC_KEYWORD_RULES) {
    if (rule.trigger.test(clean)) {
      if (!isCustomSubCategory) {
        keywordLabel = rule.label;
      }
      keywordRegex = rule.matchRegex;
      if (!targetSubCategory) {
        targetSubCategory = rule.fallbackSubCategory;
      }
      break;
    }
  }

  return {
    isSingleRecommend: true,
    cityQuery,
    matchedCities,
    districtQuery,
    targetSubCategory,
    isCustomSubCategory,
    keywordLabel,
    keywordRegex,
    excludeVisited,
    wantsNearby,
    diningOnly,
  };
}

export function findSingleRecommendations(
  rawText: string,
  places: SavedPlace[],
  categoryConfigs: CategoryConfig[],
  fallbackCity: string,
  dayOfWeek?: number | null,
  userCoords?: { lat: number; lng: number } | null
): SingleRecommendResult | null {
  const intent = detectSingleRecommendQuery(rawText, categoryConfigs);
  if (!intent) return null;

  const targetCities =
    intent.matchedCities.length > 0 ? intent.matchedCities : [fallbackCity];
  const cityLabel = intent.cityQuery || fallbackCity;

  const eligible = places.filter((p) => {
    if (p.visit_status === 'visited_skip') return false;
    if (intent.excludeVisited && p.visit_status === 'visited_revisit') {
      return false;
    }
    if (
      p.business_status === 'CLOSED_PERMANENTLY' ||
      p.business_status === 'CLOSED_TEMPORARILY'
    ) {
      return false;
    }
    if (!targetCities.includes(p.city)) return false;
    if (intent.districtQuery && p.district !== intent.districtQuery) {
      return false;
    }
    if (
      intent.diningOnly &&
      !intent.targetSubCategory &&
      !intent.keywordRegex &&
      p.primary_category !== 'restaurant'
    ) {
      return false;
    }
    return true;
  });

  const sortPlaces = (list: SavedPlace[]) =>
    [...list].sort((a, b) => {
      // 1. Open on target dayOfWeek first
      if (typeof dayOfWeek === 'number') {
        const aClosed = isPlaceClosedAllDay(a.opening_hours_json, dayOfWeek);
        const bClosed = isPlaceClosedAllDay(b.opening_hours_json, dayOfWeek);
        if (aClosed !== bClosed) return aClosed ? 1 : -1;
      }
      // 2. If GPS coords are provided for a nearby query, sort closest first
      if (intent.wantsNearby && userCoords) {
        const da = calculateDistanceMeters(
          userCoords.lat,
          userCoords.lng,
          a.latitude,
          a.longitude
        );
        const db = calculateDistanceMeters(
          userCoords.lat,
          userCoords.lng,
          b.latitude,
          b.longitude
        );
        if (Math.abs(da - db) > 250) return da - db;
      }
      // 3. Prefer primary city in multi-city group
      const aCityIdx = targetCities.indexOf(a.city);
      const bCityIdx = targetCities.indexOf(b.city);
      if (aCityIdx !== bCityIdx) return aCityIdx - bCityIdx;
      // 4. Higher rating first
      return (b.rating ?? 4.3) - (a.rating ?? 4.3);
    });

  // Pass 1: Strict keyword match (e.g. "咖啡廳" -> places mentioning coffee/cafe)
  let strictMatches: SavedPlace[] = [];
  if (intent.keywordRegex) {
    strictMatches = eligible.filter((p) => {
      const hay = `${p.name || ''} ${p.user_notes || ''} ${(p.custom_tags || []).join(' ')}`;
      return intent.keywordRegex!.test(hay);
    });
  }

  // Pass 2: Exact sub_category match (e.g. custom "咖啡廳" / "飲料店" or "street_food")
  const subCatMatches = intent.targetSubCategory
    ? eligible.filter((p) => p.sub_category === intent.targetSubCategory)
    : [];

  let candidates: SavedPlace[] = [];
  let usedFallbackCategory = false;

  if (intent.isCustomSubCategory && subCatMatches.length > 0) {
    // Union custom subcategory places + strict keyword hits (custom places first!)
    const seen = new Set<string>();
    const combined: SavedPlace[] = [];
    for (const p of [...sortPlaces(subCatMatches), ...sortPlaces(strictMatches)]) {
      if (!seen.has(p.id)) {
        seen.add(p.id);
        combined.push(p);
      }
    }
    candidates = combined;
  } else if (strictMatches.length > 0) {
    candidates = sortPlaces(strictMatches);
  } else if (subCatMatches.length > 0) {
    candidates = sortPlaces(subCatMatches);
    usedFallbackCategory = Boolean(intent.keywordRegex);
  } else if (!intent.targetSubCategory && !intent.keywordRegex) {
    candidates = sortPlaces(eligible);
  }

  return {
    intent,
    candidates,
    cityLabel: intent.districtQuery
      ? `${cityLabel}・${intent.districtQuery}`
      : cityLabel,
    usedFallbackCategory,
  };
}

export function formatSingleRecommendHours(
  place: SavedPlace,
  dayOfWeek?: number | null
): { text: string; isClosed: boolean } {
  const summary = getWeekdayHoursSummary(place.opening_hours_json, dayOfWeek);
  return { text: summary.text, isClosed: summary.isClosed };
}

