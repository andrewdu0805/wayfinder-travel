import { CategoryConfig, SavedPlace } from '@/types/place';

const GENERIC_STOP_WORDS = new Set([
  '餐廳',
  '美食',
  '料理',
  '地點',
  '景點',
  '地方',
  '其他',
  '自訂',
  '分類',
  '推薦',
  '清單',
  '行程',
  'custom',
  'other',
  'food',
  'place',
  'shop',
  'store',
]);

/**
 * Curated Taiwanese travel & dining synonym groups.
 * When a user creates a custom subcategory (e.g. "咖啡廳", "拉麵", "居酒屋", "親子景點"),
 * any trigger match expands into rich keywords to catch real place names automatically.
 */
const SYNONYM_GROUPS: Array<{ triggers: string[]; keywords: string[] }> = [
  {
    triggers: ['咖啡', '咖啡廳', '咖啡館', '咖啡店', 'cafe', 'café', 'coffee'],
    keywords: [
      '咖啡',
      'cafe',
      'café',
      'coffee',
      'roaster',
      'roastery',
      'espresso',
      'latte',
      '拿鐵',
      '手沖',
      '烘豆',
      '烘焙咖啡',
      '星巴克',
      '路易莎',
      'cama',
      '珈啡',
      '珈琲',
    ],
  },
  {
    triggers: ['飲料', '手搖', '手搖飲', '茶飲', '飲品', '奶茶', '茶坊', '茶行', 'tea', 'boba'],
    keywords: [
      '手搖',
      '茶飲',
      '飲料',
      '珍奶',
      '珍珠奶茶',
      '奶茶',
      '紅茶',
      '綠茶',
      '青茶',
      '烏龍茶',
      '冬瓜茶',
      '果汁',
      '木瓜牛奶',
      '茶行',
      '茶坊',
      '茶室',
      '茶樓',
      '茶館',
      '茶屋',
      'drink',
      'boba',
      'bubble tea',
      '50嵐',
      '五十嵐',
      '迷客夏',
      '可不可',
      '麻古',
      '得正',
      '一沐日',
      '鶴茶樓',
      '龜記',
      '清心',
      '茶魔',
    ],
  },
  {
    triggers: ['甜點', '甜品', '蛋糕', '下午茶', '烘焙', '麵包', 'dessert', 'bakery', 'cake'],
    keywords: [
      '甜點',
      '甜品',
      '蛋糕',
      '千層',
      '泡芙',
      '布丁',
      '司康',
      '肉桂捲',
      '可頌',
      '馬卡龍',
      '檸檬塔',
      '塔派',
      '烘焙',
      '麵包',
      '鬆餅',
      '舒芙蕾',
      '車輪餅',
      '紅豆餅',
      '雞蛋糕',
      '麻糬',
      'patisserie',
      'bakery',
      'dessert',
      'cake',
      'waffle',
      'souffle',
    ],
  },
  {
    triggers: ['冰品', '冰店', '刨冰', '剉冰', '豆花', '冰淇淋', '霜淇淋', '雪花冰', 'gelato'],
    keywords: [
      '冰店',
      '冰品',
      '刨冰',
      '剉冰',
      '雪花冰',
      '綿綿冰',
      '泡泡冰',
      '冰淇淋',
      '霜淇淋',
      '冰果室',
      '冰菓室',
      '豆花',
      '仙草',
      '愛玉',
      '粉圓',
      '湯圓',
      '芋圓',
      '燒仙草',
      'gelato',
      'ice cream',
    ],
  },
  {
    triggers: ['居酒屋', '串燒', '燒烤', '燒肉', '炭烤', '宵夜', 'izakaya', 'yakitori', 'bbq'],
    keywords: [
      '居酒屋',
      '串燒',
      '燒烤',
      '燒肉',
      '炭烤',
      '烤肉',
      '串炸',
      '爐端燒',
      '關東煮',
      'izakaya',
      'yakitori',
      'yakiniku',
      'bbq',
      '宵夜',
    ],
  },
  {
    triggers: ['拉麵', 'ramen', '沾麵', '烏龍麵'],
    keywords: ['拉麵', 'ramen', '沾麵', '烏龍麵', 'udon', '蕎麥麵', '豚骨', '雞白湯'],
  },
  {
    triggers: ['牛肉麵', '麵食', '麵店', '麵館'],
    keywords: [
      '牛肉麵',
      '意麵',
      '陽春麵',
      '乾麵',
      '湯麵',
      '擔仔麵',
      '切仔麵',
      '米苔目',
      '鍋燒意麵',
      '鍋燒',
      '涼麵',
      '炸醬麵',
      '麻醬麵',
      '麵線',
      '麵攤',
      '麵館',
      '麵店',
      '拉麵',
    ],
  },
  {
    triggers: ['火鍋', '鍋物', '麻辣鍋', '涮涮鍋', '薑母鴨', '羊肉爐', '沙茶爐', 'hotpot', 'shabu'],
    keywords: [
      '火鍋',
      '鍋物',
      '麻辣鍋',
      '涮涮鍋',
      '石頭鍋',
      '酸菜白肉',
      '壽喜燒',
      '薑母鴨',
      '羊肉爐',
      '沙茶爐',
      '牛肉鍋',
      '小火鍋',
      '臭臭鍋',
      'hotpot',
      'shabu',
    ],
  },
  {
    triggers: ['牛肉湯', '溫體牛'],
    keywords: ['牛肉湯', '溫體牛', '牛肉鍋', '牛雜湯', '牛肉清湯'],
  },
  {
    triggers: ['早午餐', '早餐', 'brunch', 'breakfast'],
    keywords: [
      '早午餐',
      '早餐',
      'brunch',
      'breakfast',
      '蛋餅',
      '吐司',
      '三明治',
      '飯糰',
      '燒餅',
      '油條',
      '豆漿',
      '鹹粥',
      '早點',
    ],
  },
  {
    triggers: ['日本料理', '日料', '壽司', '生魚片', '刺身', '丼飯', '定食', 'sushi', 'omakase'],
    keywords: [
      '日本料理',
      '日料',
      '壽司',
      '刺身',
      '生魚片',
      '丼飯',
      '海鮮丼',
      '定食',
      '天婦羅',
      '炸豬排',
      '割烹',
      '懷石',
      '無菜單',
      '壽喜燒',
      'sushi',
      'omakase',
      'donburi',
    ],
  },
  {
    triggers: ['泰式', '泰國', '南洋', '越式', '越南', '東南亞'],
    keywords: [
      '泰式',
      '泰國',
      '瓦城',
      '打拋',
      '月亮蝦餅',
      '越式',
      '越南',
      '河粉',
      '南洋',
      '叻沙',
      '海南雞',
      'thai',
      'pho',
    ],
  },
  {
    triggers: ['義式', '義大利', '披薩', '比薩', 'pizza', 'pasta', '餐酒'],
    keywords: [
      '義式',
      '義大利麵',
      '燉飯',
      '披薩',
      '比薩',
      '窯烤',
      'pizza',
      'pasta',
      'trattoria',
      'osteria',
      'risotto',
    ],
  },
  {
    triggers: ['韓式', '韓國', '韓食', 'korean'],
    keywords: [
      '韓式',
      '韓國',
      '韓食',
      '韓烤',
      '部隊鍋',
      '豆腐鍋',
      '石鍋拌飯',
      '韓式炸雞',
      '辣炒年糕',
      'korean',
    ],
  },
  {
    triggers: ['港式', '飲茶', '茶餐廳', '燒臘', '港點'],
    keywords: ['港式', '飲茶', '茶餐廳', '燒臘', '燒鵝', '港點', '菠蘿油', '腸粉', '煲仔飯', 'dim sum'],
  },
  {
    triggers: ['美式', '漢堡', '炸雞', '牛排', 'burger', 'steak'],
    keywords: ['美式', '漢堡', 'burger', '炸雞', '牛排', 'steak', '排餐', '肋排', '薯條'],
  },
  {
    triggers: ['酒吧', '餐酒館', '精釀', '調酒', '夜生活', 'bar', 'bistro', 'pub'],
    keywords: [
      '酒吧',
      '餐酒館',
      '精釀',
      '調酒',
      '酒館',
      '威士忌',
      '清酒吧',
      '啤酒',
      'bar',
      'bistro',
      'pub',
      'speakeasy',
      'cocktail',
      'taproom',
      'lounge',
    ],
  },
  {
    triggers: ['夜市', '觀光夜市'],
    keywords: ['夜市', '觀光夜市', '流動夜市'],
  },
  {
    triggers: ['老街', '古蹟', '歷史', '古厝', '文化'],
    keywords: [
      '老街',
      '古蹟',
      '古厝',
      '洋樓',
      '砲台',
      '城門',
      '遺址',
      '書院',
      '紀念館',
      '故事館',
      '文創園區',
      '鐵道園區',
      '倉庫',
      '眷村',
    ],
  },
  {
    triggers: ['神社', '寺廟', '廟宇', '宮廟', '教堂', 'temple', 'shrine'],
    keywords: [
      '神社',
      '寺廟',
      '廟宇',
      '宮廟',
      '媽祖',
      '城隍',
      '天后宮',
      '武廟',
      '孔廟',
      '行天宮',
      '龍山寺',
      '教堂',
      '佛光山',
      'shrine',
      'temple',
      'church',
    ],
  },
  {
    triggers: ['書店', '獨立書店', '書局', '選物', '文創', '雜貨', 'bookstore'],
    keywords: [
      '書店',
      '書局',
      '書屋',
      '獨立書店',
      '圖書館',
      '誠品',
      '選物',
      '雜貨',
      '文創',
      '生活選物',
      'bookstore',
    ],
  },
  {
    triggers: ['溫泉', '泡湯', '湯屋', '冷泉', 'onsen'],
    keywords: ['溫泉', '泡湯', '湯屋', '冷泉', '足湯', 'onsen', 'hot spring'],
  },
  {
    triggers: ['住宿', '飯店', '民宿', '旅館', '旅店', '酒店', 'hotel', 'bnb'],
    keywords: [
      '飯店',
      '民宿',
      '旅館',
      '旅店',
      '酒店',
      '行旅',
      '商旅',
      '青旅',
      '文旅',
      '渡假村',
      '度假村',
      '會館',
      'hotel',
      'hostel',
      'inn',
      'resort',
      'bnb',
    ],
  },
  {
    triggers: ['親子', '動物園', '水族館', '牧場', '農場', '觀光工廠'],
    keywords: [
      '親子',
      '動物園',
      '水族館',
      '海洋館',
      '牧場',
      '農場',
      '觀光工廠',
      '遊樂園',
      '兒童',
      '生態園',
      '科學館',
      '天文館',
    ],
  },
  {
    triggers: ['海邊', '海灘', '沙灘', '漁港', '觀海', '夕陽', '海岸', 'beach'],
    keywords: [
      '海邊',
      '海灘',
      '沙灘',
      '漁港',
      '海岸',
      '海堤',
      '燈塔',
      '碼頭',
      '觀夕',
      '夕陽',
      '濕地',
      '海水浴場',
      'beach',
      'harbor',
    ],
  },
  {
    triggers: ['步道', '登山', '瀑布', '森林', '國家公園', '山景', '露營', 'trail'],
    keywords: [
      '步道',
      '登山',
      '古道',
      '瀑布',
      '森林',
      '國家公園',
      '風景區',
      '吊橋',
      '觀景台',
      '露營',
      '峽谷',
      '湖畔',
      '水庫',
      'trail',
    ],
  },
  {
    triggers: ['素食', '蔬食', '全素', '蛋奶素', 'vegan', 'vegetarian'],
    keywords: ['素食', '蔬食', '全素', '蛋奶素', '齋', 'vegan', 'vegetarian'],
  },
  {
    triggers: ['海鮮', '海產', '熱炒', '台菜'],
    keywords: ['海鮮', '海產', '熱炒', '台菜', '辦桌', '活蝦', '生蠔', '蚵仔', '螃蟹', '魚湯'],
  },
  {
    triggers: ['伴手禮', '名產', '特產', '餅舖', '禮盒'],
    keywords: [
      '伴手禮',
      '名產',
      '特產',
      '餅舖',
      '餅店',
      '鳳梨酥',
      '太陽餅',
      '蛋捲',
      '肉乾',
      '肉鬆',
      '蜜餞',
      '茶葉',
      '禮盒',
      '麻粩',
      '方塊酥',
    ],
  },
  {
    triggers: ['小吃', '在地小吃', '銅板美食', '傳統小吃'],
    keywords: [
      '滷肉飯',
      '魯肉飯',
      '肉燥飯',
      '雞肉飯',
      '火雞肉飯',
      '鴨肉飯',
      '肉圓',
      '碗粿',
      '米糕',
      '油飯',
      '蚵仔煎',
      '臭豆腐',
      '鹽酥雞',
      '鹹酥雞',
      '潤餅',
      '割包',
      '刈包',
      '大腸包小腸',
      '胡椒餅',
      '蔥油餅',
      '水煎包',
      '小籠包',
      '湯包',
      '虱目魚',
      '土魠魚',
      '鱔魚意麵',
      '棺材板',
      '黑白切',
      '鵝肉',
      '鴨肉',
      '米粉湯',
      '四神湯',
      '肉羹',
      '魷魚羹',
    ],
  },
];

function stripEmojisAndSymbols(text: string): string {
  return text
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, ' ')
    .trim();
}

/**
 * Extracts and expands matching keywords for a CategoryConfig (default or custom).
 */
export function buildCategoryMatchKeywords(
  cfg: Pick<CategoryConfig, 'sub_label' | 'sub_category' | 'primary_category'>,
  extraKeywordsText?: string
): string[] {
  const keywords = new Set<string>();
  const cleanedLabel = stripEmojisAndSymbols(cfg.sub_label || '');

  // Split sub_label into raw tokens
  const rawTokens = cleanedLabel
    .split(/[／/、,，・｜|\s()（）【】\[\]]+/)
    .map((t) => t.trim())
    .filter(Boolean);

  for (const token of rawTokens) {
    const lower = token.toLowerCase();
    if (lower.length >= 2 && !GENERIC_STOP_WORDS.has(lower)) {
      keywords.add(token);
    }
    // Check synonym group expansions
    for (const group of SYNONYM_GROUPS) {
      const hit = group.triggers.some(
        (tr) => lower.includes(tr.toLowerCase()) || tr.toLowerCase().includes(lower) && lower.length >= 2
      );
      if (hit) {
        for (const kw of group.keywords) {
          keywords.add(kw);
        }
      }
    }
  }

  // Also check sub_category English slug if meaningful (not custom_xxxx)
  const slug = (cfg.sub_category || '').trim().toLowerCase();
  if (
    slug &&
    !slug.startsWith('custom_') &&
    !GENERIC_STOP_WORDS.has(slug) &&
    slug.length >= 3
  ) {
    for (const group of SYNONYM_GROUPS) {
      if (group.triggers.some((tr) => tr.toLowerCase() === slug || slug.includes(tr.toLowerCase()))) {
        for (const kw of group.keywords) {
          keywords.add(kw);
        }
      }
    }
    if (/^[a-z]{3,}$/.test(slug) && !['meal', 'trail', 'other', 'museum', 'landmark', 'souvenir'].includes(slug)) {
      keywords.add(slug);
    }
  }

  // User-supplied extra keywords (comma/space separated)
  if (extraKeywordsText && extraKeywordsText.trim()) {
    const extras = extraKeywordsText
      .split(/[,，、／/\s]+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 1);
    for (const ex of extras) {
      keywords.add(ex);
    }
  }

  // Sort longer/more specific keywords first so best match reason is reported
  return Array.from(keywords).sort((a, b) => b.length - a.length);
}

function containsKeyword(haystackLower: string, keyword: string): boolean {
  const kwLower = keyword.toLowerCase();
  if (!kwLower) return false;
  // For ASCII words (e.g. "bar", "tea", "pub", "inn"), require word boundary to prevent "bar" matching "bakery" or "starbucks"
  if (/^[a-z0-9\s]+$/.test(kwLower)) {
    const escaped = kwLower.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, 'i').test(
      haystackLower
    );
  }
  return haystackLower.includes(kwLower);
}

export interface CategoryMatchCandidate {
  place: SavedPlace;
  score: number;
  matchedKeyword: string;
  matchSource: 'name' | 'tag' | 'notes';
  alreadyInCategory: boolean;
}

/**
 * Finds all places in the user's library that match a given subcategory
 * based on its label, synonyms, and optional extra keywords.
 */
export function findMatchingPlacesForCategory(
  places: SavedPlace[],
  cfg: CategoryConfig,
  extraKeywordsText?: string
): { keywords: string[]; candidates: CategoryMatchCandidate[] } {
  const keywords = buildCategoryMatchKeywords(cfg, extraKeywordsText);
  if (keywords.length === 0) {
    return { keywords: [], candidates: [] };
  }

  const candidates: CategoryMatchCandidate[] = [];

  for (const place of places) {
    const nameLower = (place.name || '').toLowerCase();
    const tagsLower = (place.custom_tags || []).join(' ').toLowerCase();
    const notesLower = (place.user_notes || '').toLowerCase();

    let bestScore = 0;
    let bestKeyword = '';
    let bestSource: 'name' | 'tag' | 'notes' = 'notes';

    for (const kw of keywords) {
      if (containsKeyword(nameLower, kw)) {
        const s = 100 + kw.length;
        if (s > bestScore) {
          bestScore = s;
          bestKeyword = kw;
          bestSource = 'name';
        }
      } else if (tagsLower && containsKeyword(tagsLower, kw)) {
        const s = 80 + kw.length;
        if (s > bestScore) {
          bestScore = s;
          bestKeyword = kw;
          bestSource = 'tag';
        }
      } else if (notesLower && containsKeyword(notesLower, kw)) {
        const s = 50 + kw.length;
        if (s > bestScore) {
          bestScore = s;
          bestKeyword = kw;
          bestSource = 'notes';
        }
      }
    }

    if (bestScore > 0) {
      const alreadyInCategory =
        place.sub_category === cfg.sub_category &&
        place.primary_category === cfg.primary_category;
      candidates.push({
        place,
        score: bestScore,
        matchedKeyword: bestKeyword,
        matchSource: bestSource,
        alreadyInCategory,
      });
    }
  }

  // Sort: places needing reassignment first, then highest score, then highest rating
  candidates.sort((a, b) => {
    if (a.alreadyInCategory !== b.alreadyInCategory) {
      return a.alreadyInCategory ? 1 : -1;
    }
    if (b.score !== a.score) return b.score - a.score;
    return (b.place.rating ?? 0) - (a.place.rating ?? 0);
  });

  return { keywords, candidates };
}

/**
 * Used during full-library category verification (`verifyAllPlacesCategories`)
 * to also honor user-created custom subcategories on strong name/tag matches.
 */
export function matchPlaceToCustomCategories(
  place: SavedPlace,
  customConfigs: CategoryConfig[]
): { config: CategoryConfig; matchedKeyword: string; score: number } | null {
  if (customConfigs.length === 0) return null;

  const nameLower = (place.name || '').toLowerCase();
  const tagsLower = (place.custom_tags || []).join(' ').toLowerCase();

  let best: { config: CategoryConfig; matchedKeyword: string; score: number } | null =
    null;

  for (const cfg of customConfigs) {
    const keywords = buildCategoryMatchKeywords(cfg);
    for (const kw of keywords) {
      let score = 0;
      if (containsKeyword(nameLower, kw)) {
        score = 100 + kw.length;
      } else if (tagsLower && containsKeyword(tagsLower, kw)) {
        score = 80 + kw.length;
      }
      if (score > 0 && (!best || score > best.score)) {
        best = { config: cfg, matchedKeyword: kw, score };
      }
    }
  }

  return best;
}
