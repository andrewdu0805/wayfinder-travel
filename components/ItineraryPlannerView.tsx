'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Clock,
  ExternalLink,
  Loader2,
  Mic,
  MicOff,
  Minus,
  Navigation,
  Plus,
  Repeat,
  RotateCcw,
  Settings2,
  Sparkles,
  Train,
  Trash2,
  X,
} from 'lucide-react';
import { usePlaces } from '@/context/PlacesContext';
import { PRESET_DESTINATIONS } from '@/lib/default-data';
import {
  addMinutesToTime,
  buildGoogleMapsDirUrl,
  calculateDistanceMeters,
  checkPlaceOpenAtTime,
  estimateTravelMins,
} from '@/lib/geo-utils';
import {
  ALL_CITY_CENTERS,
  DAY_KIND_LABEL,
  DEFAULT_TRIP_TEXT,
  TRIP_STORAGE_KEY,
  TripAnchor,
  TripDay,
  TripState,
  addDaysToDateStr,
  applyParsedToTrip,
  buildDayBlocks,
  createDefaultTrip,
  defaultHotelForDest,
  formatShortDateWithWeekday,
  getDayOfWeekFromDateStr,
  getDest,
  getLocalDateStr,
  hotelsForTrip,
  nightsLabel,
  parseTripFromText,
  stationsForDest,
  tripFromText,
} from '@/lib/trip-planner';
import {
  ItineraryPlan,
  ItineraryStop,
  SavedPlace,
  TravelMode,
  VisitStatus,
} from '@/types/place';
import {
  SingleRecommendResult,
  detectSingleRecommendQuery,
  findSingleRecommendations,
  formatSingleRecommendHours,
} from '@/lib/single-recommend';
import { RouteVisualizerMap } from './RouteVisualizerMap';
import { EatNowWidget } from './EatNowWidget';

const QUICK_DIALOG_PRESETS = [
  {
    badge: '☕ 單間推薦：推薦一間在嘉義的咖啡廳給我',
    text: '推薦一間在嘉義的咖啡廳給我',
  },
  {
    badge: '🚶 單日慢遊：中西區步行順路行程',
    text: '明天想去台南中西區玩一日行程，用步行的安排近一點的店',
  },
  {
    badge: '🥢 指定美食：高雄鹽埕・中午吃鴨肉珍',
    text: '明天去高雄鹽埕一日遊，中午要在鴨肉珍吃，騎機車',
  },
  {
    badge: '🚄 趕車一日遊：10:30 到台南・16:30 高鐵回程',
    text: '明天 10:30 搭高鐵到台南一日遊，16:30 搭高鐵回程，騎機車',
  },
  {
    badge: '🏨 2天1夜：住台南晶英酒店（步行）',
    text: '明天 10:00 坐火車到台南，住台南晶英酒店一晚，隔天下午 4 點搭火車回去，步行',
  },
  {
    badge: '🧳 3天2夜：住台南大飯店（機車）',
    text: '明天 10:30 坐高鐵到台南，住台南大飯店兩晚，第三天下午 4 點半搭高鐵回程，騎機車',
  },
];

const MODE_OPTIONS: Array<{ mode: TravelMode; label: string }> = [
  { mode: 'WALK', label: '🚶 步行' },
  { mode: 'SCOOTER', label: '🛵 機車' },
  { mode: 'DRIVE', label: '🚗 開車' },
];

/**
 * Compute the best starting hub for a city directly from the user's saved places
 * (prefers any district mentioned in text, otherwise the densest saved district in that city).
 */
function resolveSavedPlacesHub(
  city: string,
  places: SavedPlace[],
  promptText: string,
  fallback: { latitude: number; longitude: number }
): { name: string; district: string; latitude: number; longitude: number } {
  const inCity = places.filter(
    (p) =>
      p.city === city &&
      p.visit_status !== 'visited_skip' &&
      typeof p.latitude === 'number' &&
      typeof p.longitude === 'number'
  );
  if (inCity.length === 0) {
    return {
      name: `📍 ${city}市中心`,
      district: '',
      latitude: fallback.latitude,
      longitude: fallback.longitude,
    };
  }

  // Group by district
  const byDist = new Map<string, SavedPlace[]>();
  for (const p of inCity) {
    const d = p.district || city;
    const arr = byDist.get(d) || [];
    arr.push(p);
    byDist.set(d, arr);
  }

  // 1) If prompt mentions one of these districts, center on that district
  let chosenDist = '';
  let chosenList: SavedPlace[] = [];
  for (const [dist, list] of byDist.entries()) {
    const shortDist = dist.replace(/[區鄉鎮市]$/, '');
    if (
      dist !== city &&
      shortDist.length >= 2 &&
      (promptText.includes(dist) || promptText.includes(shortDist))
    ) {
      chosenDist = dist;
      chosenList = list;
      break;
    }
  }

  // 2) Otherwise pick the district with the most saved places
  if (chosenList.length === 0) {
    let bestCount = -1;
    for (const [dist, list] of byDist.entries()) {
      if (list.length > bestCount) {
        bestCount = list.length;
        chosenDist = dist;
        chosenList = list;
      }
    }
  }

  const avgLat =
    chosenList.reduce((sum, p) => sum + p.latitude, 0) / chosenList.length;
  const avgLng =
    chosenList.reduce((sum, p) => sum + p.longitude, 0) / chosenList.length;

  return {
    name:
      chosenDist && chosenDist !== city
        ? `📍 ${city}・${chosenDist}`
        : `📍 ${city}`,
    district: chosenDist !== city ? chosenDist : '',
    latitude: Number(avgLat.toFixed(6)),
    longitude: Number(avgLng.toFixed(6)),
  };
}

interface ItineraryPlannerViewProps {
  onOpenSettingsModal?: () => void;
}

export function ItineraryPlannerView({
  onOpenSettingsModal,
}: ItineraryPlannerViewProps = {}) {
  const { places, updatePlaceInline, categoryConfigs, settings } = usePlaces();

  const [trip, setTrip] = useState<TripState>(() => createDefaultTrip());
  const [intentText, setIntentText] = useState(DEFAULT_TRIP_TEXT);
  const [isTripHydrated, setIsTripHydrated] = useState(false);
  const [generatingDay, setGeneratingDay] = useState<number | null>(null);
  const isGenerating = generatingDay !== null;
  const [sessionSkippedIds, setSessionSkippedIds] = useState<string[]>([]);
  const [openSwapStopIndex, setOpenSwapStopIndex] = useState<number | null>(
    null
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showAdvancedOptions, setShowAdvancedOptions] = useState(false);
  const [customHotelInput, setCustomHotelInput] = useState('');
  const [isLookingUpHotel, setIsLookingUpHotel] = useState(false);
  const [singlePick, setSinglePick] = useState<SingleRecommendResult | null>(
    null
  );
  const [singlePickIndex, setSinglePickIndex] = useState(0);

  // Voice Recognition (Web Speech API) states
  const [isListening, setIsListening] = useState(false);
  const [voiceStatusMsg, setVoiceStatusMsg] = useState<string | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const recognitionRef = useRef<any>(null);
  const latestTranscriptRef = useRef<string>('');

  const activeCity = trip.city || getDest(trip.destId).city;
  const dest = getDest(trip.destId, activeCity);
  const stations = stationsForDest(trip.destId, activeCity);
  const hotelOptions = hotelsForTrip(trip);
  const activeDay: TripDay | undefined =
    trip.days[trip.activeDayIndex] || trip.days[0];
  const plans = activeDay?.plans || [];
  const activePlanIndex = activeDay?.activePlanIndex || 0;
  const activePlan = plans[activePlanIndex] || null;
  const isMultiDay = trip.numDays > 1;

  const liveSingleIntent = useMemo(
    () => detectSingleRecommendQuery(intentText, categoryConfigs),
    [intentText, categoryConfigs]
  );

  // Build clean city list prioritized by the user's actual saved places!
  const cityOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of places) {
      if (!p.city || p.visit_status === 'visited_skip') continue;
      counts.set(p.city, (counts.get(p.city) || 0) + 1);
    }
    const savedCities = Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([city, count]) => ({ city, count }));

    const savedSet = new Set(savedCities.map((s) => s.city));
    const otherCities = Object.keys(ALL_CITY_CENTERS).filter(
      (c) => !savedSet.has(c)
    );
    return { savedCities, otherCities };
  }, [places]);

  // -------------------------------------------------------------------------
  // Day-level state helpers
  // -------------------------------------------------------------------------
  const patchDay = useCallback(
    (
      dayIdx: number,
      patch: Partial<TripDay> | ((d: TripDay) => Partial<TripDay>)
    ) => {
      setTrip((t) => ({
        ...t,
        days: t.days.map((d) =>
          d.dayIndex === dayIdx
            ? { ...d, ...(typeof patch === 'function' ? patch(d) : patch) }
            : d
        ),
      }));
    },
    []
  );

  const setPlans = (updater: (prev: ItineraryPlan[]) => ItineraryPlan[]) => {
    if (!activeDay) return;
    patchDay(activeDay.dayIndex, (d) => ({ plans: updater(d.plans) }));
  };

  const setActivePlanIndex = (idx: number) => {
    if (!activeDay) return;
    patchDay(activeDay.dayIndex, { activePlanIndex: idx });
  };

  // -------------------------------------------------------------------------
  // Hotel lookup (custom hotel typed by user)
  // -------------------------------------------------------------------------
  const geocodeHotel = useCallback(
    async (hotel: TripAnchor, city: string): Promise<TripAnchor> => {
      try {
        const res = await fetch('/api/smart-parse', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            input: `${hotel.name.replace(/^🏨\s*/, '')} ${city}`,
            defaultCity: city,
            categoryConfigs,
            geminiApiKey: settings.geminiApiKey,
            googleMapsApiKey: settings.googleMapsApiKey,
          }),
        });
        const data = await res.json();
        const p = data.places?.[0];
        if (p && typeof p.latitude === 'number') {
          return {
            ...hotel,
            latitude: p.latitude,
            longitude: p.longitude,
            needsGeocode: false,
          };
        }
      } catch {
        // keep city-center fallback
      }
      return { ...hotel, needsGeocode: false };
    },
    [categoryConfigs, settings.geminiApiKey, settings.googleMapsApiKey]
  );

  // -------------------------------------------------------------------------
  // Per-day itinerary request
  // -------------------------------------------------------------------------
  const fetchDayPlans = useCallback(
    async (
      day: TripDay,
      tripSnap: TripState,
      excludeIds: Set<string>,
      text: string,
      skipped: string[]
    ): Promise<{ plans: ItineraryPlan[]; error: string | null }> => {
      const targetCity = tripSnap.city || getDest(tripSnap.destId).city;
      const d = getDest(tripSnap.destId, targetCity);

      const hub = resolveSavedPlacesHub(targetCity, places, text, {
        latitude: d.latitude,
        longitude: d.longitude,
      });

      const hasExplicitStartStation = day.startAnchor.anchor_type !== 'center';
      const searchCenterAnchor =
        day.startAnchor.anchor_type === 'hotel'
          ? day.startAnchor
          : day.endAnchor?.anchor_type === 'hotel'
          ? day.endAnchor
          : null;

      const searchCenter = searchCenterAnchor
        ? {
            latitude: searchCenterAnchor.latitude,
            longitude: searchCenterAnchor.longitude,
          }
        : { latitude: hub.latitude, longitude: hub.longitude };

      let origin = hasExplicitStartStation
        ? {
            name: day.startAnchor.name,
            latitude: day.startAnchor.latitude,
            longitude: day.startAnchor.longitude,
          }
        : {
            name: hub.name,
            latitude: hub.latitude,
            longitude: hub.longitude,
          };

      let startTime = day.startTime;
      if (day.startAnchor.transfer) {
        const tr = day.startAnchor.transfer;
        origin = {
          name: `${tr.viaName}（由${day.startAnchor.name}${tr.note}，約 ${tr.mins} 分）`,
          latitude: tr.viaLat,
          longitude: tr.viaLng,
        };
        startTime = addMinutesToTime(startTime, tr.mins);
      }

      let endAnchor: {
        name: string;
        anchor_type: 'hotel' | 'hsr' | 'train';
        latitude: number;
        longitude: number;
      } | null = null;
      let endTime = day.endTime;
      if (day.endAnchor && day.endAnchor.anchor_type !== 'center') {
        const ea = day.endAnchor;
        const type = ea.anchor_type as 'hotel' | 'hsr' | 'train';
        if (ea.transfer) {
          endAnchor = {
            name: `${ea.transfer.viaName}（轉乘往${ea.name}，約 ${ea.transfer.mins} 分）`,
            anchor_type: type,
            latitude: ea.transfer.viaLat,
            longitude: ea.transfer.viaLng,
          };
          if (endTime) endTime = addMinutesToTime(endTime, -ea.transfer.mins);
        } else {
          endAnchor = {
            name: ea.name,
            anchor_type: type,
            latitude: ea.latitude,
            longitude: ea.longitude,
          };
        }
      }
      const isStationEnd = Boolean(endAnchor && endAnchor.anchor_type !== 'hotel');

      try {
        const res = await fetch('/api/chain-itinerary', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            strictDay: true,
            targetCity,
            autoCenterOnPinned: !hasExplicitStartStation && !endAnchor,
            places: places.filter(
              (p) => !excludeIds.has(p.id) && !skipped.includes(p.id)
            ),
            origin,
            searchCenter,
            radiusMeters: tripSnap.travelMode === 'WALK' ? 3000 : 12000,
            startTime,
            returnDepartureTime: endTime || undefined,
            endAnchor,
            endBufferMins: isStationEnd ? 25 : 0,
            travelMode: tripSnap.travelMode,
            dayOfWeek:
              typeof day.dayOfWeek === 'number'
                ? day.dayOfWeek
                : getDayOfWeekFromDateStr(day.dateStr || tripSnap.startDate),
            intentText: text,
            intentBlocks: buildDayBlocks(day.kind, startTime, endTime, text),
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.plans || data.plans.length === 0) {
          return {
            plans: [],
            error:
              data.error ||
              `在「${targetCity}」找不到足夠的收藏地點（可能當日公休或尚未收藏），可切換交通方式或先到「地點清單」新增幾間！`,
          };
        }
        return { plans: data.plans, error: null };
      } catch (err) {
        return {
          plans: [],
          error: err instanceof Error ? err.message : '行程運算失敗',
        };
      }
    },
    [places]
  );

  /** Rebuild all days from trip settings and generate them in order (no repeats across days) */
  const generateAllDays = useCallback(
    async (baseTrip: TripState, text: string, skipped: string[]) => {
      setErrorMsg(null);
      setOpenSwapStopIndex(null);

      // Single-place recommendation mode (e.g. "推薦一間在嘉義的咖啡廳給我") -> return 1 spot, NOT a whole itinerary!
      const fallbackCity = baseTrip.city || getDest(baseTrip.destId).city;
      const targetDow = getDayOfWeekFromDateStr(baseTrip.startDate);
      const singleRes = findSingleRecommendations(
        text,
        places,
        categoryConfigs,
        fallbackCity,
        targetDow
      );
      if (singleRes) {
        setSinglePick(singleRes);
        setSinglePickIndex(0);
        return;
      }

      setSinglePick(null);
      let t = baseTrip;
      // Re-parse any natural language text right before generating so city/days/times always match what the user wrote!
      if (text.trim()) {
        t = applyParsedToTrip(t, parseTripFromText(text, places));
      } else if (!showAdvancedOptions && t.arrivalTime >= '14:00') {
        // Don't let an old afternoon time from a previous session make a fresh 1-tap day trip start at 15:00
        t = { ...t, arrivalTime: '10:00' };
      }
      const targetCity = t.city || getDest(t.destId).city;
      if (t.hotel.needsGeocode && (t.numDays > 1 || t.singleDayEnd === 'hotel')) {
        setGeneratingDay(0);
        const h = await geocodeHotel(t.hotel, targetCity);
        t = {
          ...t,
          hotel: h,
          customHotels: t.customHotels.map((c) => (c.id === h.id ? h : c)),
        };
      }
      const { buildTripDays } = await import('@/lib/trip-planner');
      const days = buildTripDays(t);
      t = { ...t, days, activeDayIndex: 0 };
      setTrip(t);

      const used = new Set<string>();
      for (const day of days) {
        setGeneratingDay(day.dayIndex);
        const res = await fetchDayPlans(day, t, used, text, skipped);
        patchDay(day.dayIndex, {
          plans: res.plans,
          activePlanIndex: 0,
          error: res.error,
        });
        res.plans[0]?.stops.forEach((s) => used.add(s.place.id));
      }
      setGeneratingDay(null);
    },
    [
      categoryConfigs,
      fetchDayPlans,
      geocodeHotel,
      patchDay,
      places,
      showAdvancedOptions,
    ]
  );

  /** Re-plan just one day, avoiding places already used on the other days */
  const regenerateDay = useCallback(
    async (dayIdx: number, skipped: string[]) => {
      const day = trip.days.find((d) => d.dayIndex === dayIdx);
      if (!day) return;
      setErrorMsg(null);
      setOpenSwapStopIndex(null);
      const used = new Set<string>();
      for (const d of trip.days) {
        if (d.dayIndex === dayIdx) continue;
        d.plans[d.activePlanIndex]?.stops.forEach((s) => used.add(s.place.id));
      }
      setGeneratingDay(dayIdx);
      const res = await fetchDayPlans(day, trip, used, intentText, skipped);
      patchDay(dayIdx, {
        plans: res.plans,
        activePlanIndex: 0,
        error: res.error,
      });
      setGeneratingDay(null);
    },
    [trip, intentText, fetchDayPlans, patchDay]
  );

  // -------------------------------------------------------------------------
  // Persistence
  // -------------------------------------------------------------------------
  useEffect(() => {
    let loaded = false;
    try {
      const raw = localStorage.getItem(TRIP_STORAGE_KEY);
      if (raw) {
        const saved = JSON.parse(raw);
        if (saved?.trip?.destId && Array.isArray(saved.trip.days)) {
          const baseStartDate: string =
            saved.trip.startDate || getLocalDateStr(1);
          const normalizedDays: TripDay[] = saved.trip.days.map(
            (d: TripDay, idx: number) => {
              const dateStr = d.dateStr || addDaysToDateStr(baseStartDate, idx);
              const dayOfWeek =
                typeof d.dayOfWeek === 'number' && Number.isFinite(d.dayOfWeek)
                  ? d.dayOfWeek
                  : getDayOfWeekFromDateStr(dateStr);
              return { ...d, dateStr, dayOfWeek };
            }
          );
          const savedCity =
            saved.trip.city || getDest(saved.trip.destId).city;
          setTrip({
            ...saved.trip,
            city: savedCity,
            startDate: baseStartDate,
            days: normalizedDays,
          });
          // Clear old verbose 3-day demo sentence if it was untouched from legacy version
          const savedText =
            typeof saved.intentText === 'string' ? saved.intentText : '';
          if (
            savedText.includes('住台南大飯店兩晚，第三天下午 4 點半搭高鐵回台北')
          ) {
            setIntentText('');
          } else {
            setIntentText(savedText);
          }
          if (Array.isArray(saved.sessionSkippedIds)) {
            setSessionSkippedIds(saved.sessionSkippedIds);
          }
          loaded = normalizedDays.some(
            (d: TripDay) => (d.plans || []).length > 0
          );
        }
      }
    } catch {
      // ignore corrupted storage
    }
    setIsTripHydrated(true);
    if (!loaded && places.length > 0) {
      const topCity = cityOptions.savedCities[0]?.city || '台南市';
      const matchingPreset =
        PRESET_DESTINATIONS.find((d) => d.city === topCity) ||
        PRESET_DESTINATIONS[0];
      const initial = {
        ...createDefaultTrip(),
        destId: matchingPreset.id,
        city: topCity,
      };
      generateAllDays(initial, '', []);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!isTripHydrated) return;
    try {
      localStorage.setItem(
        TRIP_STORAGE_KEY,
        JSON.stringify({ trip, intentText, sessionSkippedIds })
      );
    } catch {
      // storage full / unavailable
    }
  }, [trip, intentText, sessionSkippedIds, isTripHydrated]);

  // -------------------------------------------------------------------------
  // Timeline editing (operates on the active day)
  // -------------------------------------------------------------------------
  const recalculateActivePlanStops = (nextStopsRaw: ItineraryStop[]) => {
    if (!activePlan) return;

    let clock = activePlan.start_time;
    let prevLat = activePlan.origin.latitude;
    let prevLng = activePlan.origin.longitude;
    let totalTravel = 0;
    let totalDist = 0;
    let totalStay = 0;

    const recalculatedStops: ItineraryStop[] = nextStopsRaw.map((stop, idx) => {
      const dist = calculateDistanceMeters(
        prevLat,
        prevLng,
        stop.place.latitude,
        stop.place.longitude
      );
      const tMins = estimateTravelMins(dist, activePlan.travel_mode);
      const arr = addMinutesToTime(clock, tMins);
      const dep = addMinutesToTime(arr, stop.stay_mins);
      const openInfo = checkPlaceOpenAtTime(
        stop.place.opening_hours_json,
        stop.place.business_status,
        arr,
        activeDay?.dayOfWeek
      );

      clock = dep;
      prevLat = stop.place.latitude;
      prevLng = stop.place.longitude;
      totalTravel += tMins;
      totalDist += dist;
      totalStay += stop.stay_mins;

      return {
        ...stop,
        stop_order: idx + 1,
        travel_mins_from_prev: tMins,
        distance_meters_from_prev: dist,
        arrival_time: arr,
        departure_time: dep,
        is_open_at_arrival: openInfo.isOpen,
        open_status_note: openInfo.note,
      };
    });

    const updatedPlan: ItineraryPlan = {
      ...activePlan,
      stops: recalculatedStops,
      total_travel_mins: totalTravel,
      total_distance_meters: totalDist,
      total_duration_mins: totalTravel + totalStay,
      google_maps_nav_url: buildGoogleMapsDirUrl(
        activePlan.origin,
        recalculatedStops.map((s) => s.place),
        activePlan.travel_mode,
        activePlan.end_anchor || undefined
      ),
    };

    setPlans((prev) =>
      prev.map((pl, idx) => (idx === activePlanIndex ? updatedPlan : pl))
    );
  };

  const handleSwapStopWithAlternative = (
    stopIndex: number,
    replacementPlace: SavedPlace
  ) => {
    if (!activePlan) return;
    const currentStop = activePlan.stops[stopIndex];
    const oldPlace = currentStop.place;

    const nextAlternatives = [
      {
        place: oldPlace,
        distance_from_prev_meters: currentStop.distance_meters_from_prev,
        travel_mins_from_prev: currentStop.travel_mins_from_prev,
        open_status_note: '原排程店家（可隨時換回）',
      },
      ...currentStop.alternatives.filter(
        (alt) => alt.place.id !== replacementPlace.id
      ),
    ];

    const nextStops = activePlan.stops.map((st, idx) =>
      idx === stopIndex
        ? {
            ...st,
            place: replacementPlace,
            stay_mins: replacementPlace.estimated_stay_mins || st.stay_mins,
            ai_reason: `🔀 已替換為順路同類型店家「${replacementPlace.name}」！`,
            alternatives: nextAlternatives,
          }
        : st
    );

    recalculateActivePlanStops(nextStops);
    setOpenSwapStopIndex(null);
  };

  const usedOnOtherDays = new Set<string>();
  for (const d of trip.days) {
    if (!activeDay || d.dayIndex === activeDay.dayIndex) continue;
    d.plans[d.activePlanIndex]?.stops.forEach((s) =>
      usedOnOtherDays.add(s.place.id)
    );
  }

  const handleQuickRejectAndSwap = (stopIndex: number) => {
    if (!activePlan || !activeDay) return;
    const currentStop = activePlan.stops[stopIndex];
    const rejectedId = currentStop.place.id;
    const nextSkipped = [...sessionSkippedIds, rejectedId];
    setSessionSkippedIds(nextSkipped);

    const alt = currentStop.alternatives.find(
      (a) => !usedOnOtherDays.has(a.place.id) && !nextSkipped.includes(a.place.id)
    );
    if (alt) {
      handleSwapStopWithAlternative(stopIndex, alt.place);
    } else {
      regenerateDay(activeDay.dayIndex, nextSkipped);
    }
  };

  const handleRemoveStop = (stopIndex: number) => {
    if (!activePlan || activePlan.stops.length <= 1) return;
    const nextStops = activePlan.stops.filter((_, idx) => idx !== stopIndex);
    recalculateActivePlanStops(nextStops);
  };

  const handleTimelineCheckIn = (stopIndex: number, newStatus: VisitStatus) => {
    if (!activePlan) return;
    const targetStop = activePlan.stops[stopIndex];
    updatePlaceInline(targetStop.place.id, { visit_status: newStatus });

    const nextStops = activePlan.stops.map((st, idx) =>
      idx === stopIndex
        ? { ...st, place: { ...st.place, visit_status: newStatus } }
        : st
    );
    setPlans((prev) =>
      prev.map((pl, idx) =>
        idx === activePlanIndex ? { ...pl, stops: nextStops } : pl
      )
    );
  };

  // -------------------------------------------------------------------------
  // Trip settings handlers
  // -------------------------------------------------------------------------
  const updateTrip = (patch: Partial<TripState>) =>
    setTrip((t) => ({ ...t, ...patch }));

  const handleSelectCity = (nextCity: string) => {
    const matchedPreset =
      PRESET_DESTINATIONS.find((d) => d.city === nextCity) ||
      PRESET_DESTINATIONS[0];
    setTrip((t) => ({
      ...t,
      destId: matchedPreset.id,
      city: nextCity,
      hotel: defaultHotelForDest(matchedPreset.id, nextCity),
      customHotels: [],
      arrivalStationId: '',
      departureStationId: '',
    }));
  };

  const handleSelectHotel = (hotelId: string) => {
    const h = hotelOptions.find((x) => x.id === hotelId);
    if (h) updateTrip({ hotel: h });
  };

  const handleAddCustomHotel = async () => {
    const name = customHotelInput.trim();
    if (!name) return;
    setIsLookingUpHotel(true);
    const draft: TripAnchor = {
      id: `custom-${name}`,
      name: `🏨 ${name}`,
      anchor_type: 'hotel',
      latitude: dest.latitude,
      longitude: dest.longitude,
      needsGeocode: true,
    };
    const located = await geocodeHotel(draft, activeCity);
    setTrip((t) => ({
      ...t,
      hotel: located,
      customHotels: [
        ...t.customHotels.filter((c) => c.id !== located.id),
        located,
      ],
    }));
    setCustomHotelInput('');
    setIsLookingUpHotel(false);
  };

  const handleIntentTextChange = (newText: string) => {
    setIntentText(newText);
    if (newText.trim()) {
      setTrip((t) => applyParsedToTrip(t, parseTripFromText(newText, places)));
    }
  };

  const applyFullSentence = (text: string) => {
    const fresh = tripFromText(text, trip.destId, trip.travelMode, places);
    setIntentText(text);
    setSessionSkippedIds([]);
    generateAllDays(fresh, text, []);
  };

  // -------------------------------------------------------------------------
  // Voice input
  // -------------------------------------------------------------------------
  const handleToggleVoiceInput = () => {
    setErrorMsg(null);

    if (isListening) {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {}
      }
      setIsListening(false);
      return;
    }

    const SpeechRecognitionAPI =
      typeof window !== 'undefined'
        ? // eslint-disable-next-line @typescript-eslint/no-explicit-any
          (window as any).SpeechRecognition ||
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          (window as any).webkitSpeechRecognition
        : null;

    if (!SpeechRecognitionAPI) {
      setErrorMsg(
        '此瀏覽器不支援直接語音辨識，請點選輸入框後按手機鍵盤上的「🎤 麥克風」說話！'
      );
      document.getElementById('planner-large-dialog')?.focus();
      return;
    }

    try {
      const recognition = new SpeechRecognitionAPI();
      recognition.lang = 'zh-TW';
      recognition.continuous = true;
      recognition.interimResults = true;

      latestTranscriptRef.current = '';
      setIntentText('');
      setVoiceStatusMsg(
        '🎙️ 請直接說想去哪（例如：「明天去台北玩一日行程，中午在美觀園吃飯」）'
      );

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      recognition.onresult = (event: any) => {
        let fullText = '';
        for (let i = 0; i < event.results.length; i++) {
          fullText += event.results[i][0].transcript;
        }
        const cleaned = fullText.trim();
        latestTranscriptRef.current = cleaned;
        handleIntentTextChange(cleaned);
      };

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      recognition.onerror = (event: any) => {
        setIsListening(false);
        if (event.error === 'not-allowed') {
          setErrorMsg(
            '請允許麥克風權限，或點選輸入框用手機鍵盤上的「🎤 麥克風」說話。'
          );
        } else if (event.error !== 'aborted') {
          setVoiceStatusMsg('語音辨識已結束，可再次點擊說話');
        }
      };

      recognition.onend = () => {
        setIsListening(false);
        const finalSpoken = latestTranscriptRef.current.trim();
        if (finalSpoken) {
          setVoiceStatusMsg('✅ 已聽懂需求，正在安排順路行程...');
          applyFullSentence(finalSpoken);
        } else {
          setVoiceStatusMsg(null);
        }
      };

      recognitionRef.current = recognition;
      recognition.start();
      setIsListening(true);
    } catch {
      setErrorMsg('無法啟動麥克風，請改用手機鍵盤語音輸入');
      setIsListening(false);
    }
  };

  const handleAddEatNowPlace = (placeToAdd: SavedPlace) => {
    if (!activePlan) {
      handleSelectCity(placeToAdd.city || activeCity);
      setIntentText((prev) =>
        prev.includes(placeToAdd.name)
          ? prev
          : `${prev ? prev + '，' : ''}想順路吃「${placeToAdd.name}」`
      );
      return;
    }

    if (activePlan.stops.some((s) => s.place.id === placeToAdd.id)) {
      return;
    }

    const lastStop = activePlan.stops[activePlan.stops.length - 1];
    const fromLat = lastStop ? lastStop.place.latitude : activePlan.origin.latitude;
    const fromLng = lastStop ? lastStop.place.longitude : activePlan.origin.longitude;
    const fromDep = lastStop ? lastStop.departure_time : activePlan.start_time;

    const distM = calculateDistanceMeters(
      fromLat,
      fromLng,
      placeToAdd.latitude,
      placeToAdd.longitude
    );
    const travelMins = estimateTravelMins(distM, activePlan.travel_mode);
    const arrival = addMinutesToTime(fromDep, travelMins);
    const stayMins = placeToAdd.estimated_stay_mins || 60;
    const departure = addMinutesToTime(arrival, stayMins);
    const openCheck = checkPlaceOpenAtTime(
      placeToAdd.opening_hours_json,
      placeToAdd.business_status,
      arrival,
      activeDay?.dayOfWeek
    );

    const newStop: ItineraryStop = {
      stop_order: activePlan.stops.length + 1,
      place: placeToAdd,
      arrival_time: arrival,
      departure_time: departure,
      stay_mins: stayMins,
      travel_mins_from_prev: travelMins,
      distance_meters_from_prev: Math.round(distM),
      is_open_at_arrival: openCheck.isOpen,
      open_status_note: openCheck.note,
      ai_reason: '🍽️ 由「現在想吃什麼」即時加入的順路美食站點',
      alternatives: [],
    };

    const nextStops = [...activePlan.stops, newStop];
    const nextPlan: ItineraryPlan = {
      ...activePlan,
      stops: nextStops,
      total_distance_meters:
        activePlan.total_distance_meters + Math.round(distM),
      total_travel_mins: activePlan.total_travel_mins + travelMins,
      total_duration_mins:
        activePlan.total_duration_mins + travelMins + stayMins,
      google_maps_nav_url: buildGoogleMapsDirUrl(
        activePlan.origin,
        nextStops.map((s) => s.place),
        activePlan.travel_mode,
        activePlan.end_anchor
      ),
    };

    setPlans((prev) =>
      prev.map((pl, idx) => (idx === activePlanIndex ? nextPlan : pl))
    );
  };

  const hasAdvancedConfigured =
    Boolean(trip.arrivalStationId) ||
    Boolean(trip.departureStationId) ||
    isMultiDay ||
    trip.singleDayEnd !== 'none';

  return (
    <div className="space-y-4 w-full max-w-full min-w-0">
      {/* ==================== 🍽️ 現在想吃什麼？（依目前行政區快速找吃） ==================== */}
      <EatNowWidget
        defaultCity={activeCity}
        defaultDistrict="ALL"
        activeDayOfWeek={activeDay?.dayOfWeek}
        onAddPlaceToItinerary={handleAddEatNowPlace}
        onOpenSettingsModal={onOpenSettingsModal}
      />

      {/* ==================== ✨ 極簡直覺排行程（免填一堆表單！） ==================== */}
      <section className="rounded-3xl border-2 border-amber-400/80 bg-white p-3.5 sm:p-6 shadow-sm space-y-3.5 min-w-0">
        {/* 標題列 ＋ 語音／範例／清空（自動換行，絕不超出手機畫面！） */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <span className="inline-flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-2xl bg-amber-500 text-white shadow-xs shrink-0">
              <Sparkles className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h2 className="text-base sm:text-xl font-extrabold text-stone-900 leading-snug">
                ✨ 簡單排順路行程
              </h2>
              <p className="text-xs font-bold text-stone-500 truncate">
                選城市直接排，或說一句話指定想吃的店
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto min-w-0">
            <button
              id="btn-voice-dictation"
              type="button"
              onClick={handleToggleVoiceInput}
              className={`flex-1 min-w-[120px] sm:flex-initial inline-flex items-center justify-center gap-1 rounded-xl px-3 py-2 text-xs sm:text-sm font-extrabold shadow-xs transition-all cursor-pointer bg-rose-600 text-white hover:bg-rose-700 ${
                isListening ? 'animate-pulse ring-4 ring-rose-200' : ''
              }`}
            >
              {isListening ? (
                <>
                  <MicOff className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">🔴 聽取中（點此完成）</span>
                </>
              ) : (
                <>
                  <Mic className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">🎤 用說的</span>
                </>
              )}
            </button>

            <select
              aria-label="載入範例行程"
              value=""
              disabled={isGenerating}
              onChange={(e) => {
                if (e.target.value) {
                  applyFullSentence(e.target.value);
                }
              }}
              className="w-20 sm:w-24 rounded-xl border-2 border-stone-300 bg-stone-50 px-2 py-2 text-xs sm:text-sm font-extrabold text-stone-700 hover:bg-stone-100 cursor-pointer shrink-0"
            >
              <option value="">💡 範例</option>
              {QUICK_DIALOG_PRESETS.map((preset, i) => (
                <option key={i} value={preset.text}>
                  {preset.badge}
                </option>
              ))}
            </select>

            {intentText && (
              <button
                type="button"
                onClick={() => {
                  setIntentText('');
                  setVoiceStatusMsg(null);
                }}
                title="清空輸入框"
                className="inline-flex items-center gap-1 rounded-xl border-2 border-stone-300 bg-stone-50 px-2.5 py-2 text-xs sm:text-sm font-extrabold text-stone-600 hover:bg-stone-100 cursor-pointer shrink-0"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>清空</span>
              </button>
            )}
          </div>
        </div>

        {/* 步驟 1：最直覺的 3 個快選（去哪玩 ＋ 哪一天 ＋ 幾天／交通） */}
        <div className="grid grid-cols-2 gap-2 min-w-0">
          <label className="space-y-1 min-w-0">
            <span className="block text-xs font-extrabold text-stone-600">
              📍 去哪玩
            </span>
            <select
              aria-label="選擇旅遊城市"
              value={activeCity}
              onChange={(e) => handleSelectCity(e.target.value)}
              className="w-full min-w-0 truncate rounded-xl border-2 border-stone-300 bg-stone-50 px-2.5 py-2 text-sm sm:text-base font-extrabold text-stone-900 focus:border-amber-600 focus:bg-white focus:outline-none cursor-pointer"
            >
              {cityOptions.savedCities.length > 0 && (
                <optgroup label="⭐ 已收藏地點的城市">
                  {cityOptions.savedCities.map((c) => (
                    <option key={c.city} value={c.city}>
                      {c.city} ({c.count}間)
                    </option>
                  ))}
                </optgroup>
              )}
              {cityOptions.otherCities.length > 0 && (
                <optgroup label="其他城市">
                  {cityOptions.otherCities.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </label>

          <label className="space-y-1 min-w-0">
            <span className="block text-xs font-extrabold text-stone-600 truncate">
              🗓️ 日期（{formatShortDateWithWeekday(trip.startDate)}）
            </span>
            <input
              type="date"
              value={trip.startDate || ''}
              onChange={(e) => {
                const nextDate = e.target.value || getLocalDateStr(1);
                setTrip((prev) => ({
                  ...prev,
                  startDate: nextDate,
                  days: prev.days.map((d, idx) => {
                    const dateStr = addDaysToDateStr(nextDate, idx);
                    return {
                      ...d,
                      dateStr,
                      dayOfWeek: getDayOfWeekFromDateStr(dateStr),
                    };
                  }),
                }));
              }}
              className="w-full min-w-0 rounded-xl border-2 border-stone-300 bg-stone-50 px-2 py-1.5 text-sm sm:text-base font-extrabold text-stone-900 focus:border-amber-600 focus:bg-white focus:outline-none"
            />
          </label>
        </div>

        {/* 天數快選 ＋ 交通方式（單點切換、完全免填字） */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 min-w-0">
          {/* 玩幾天 */}
          <div className="grid grid-cols-4 gap-1 rounded-xl border border-stone-200 bg-stone-100 p-1 min-w-0">
            {[
              { days: 1, label: '一日遊' },
              { days: 2, label: '2天1夜' },
              { days: 3, label: '3天2夜' },
            ].map((opt) => (
              <button
                key={opt.days}
                type="button"
                onClick={() => updateTrip({ numDays: opt.days })}
                className={`min-w-0 truncate rounded-lg py-1.5 px-1 text-xs sm:text-sm font-extrabold transition-all cursor-pointer ${
                  trip.numDays === opt.days
                    ? 'bg-stone-900 text-white shadow-2xs'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                {opt.label}
              </button>
            ))}

            {trip.numDays > 3 ? (
              <div className="flex items-center justify-between rounded-lg bg-stone-900 text-white px-1 py-1 min-w-0">
                <button
                  type="button"
                  onClick={() => updateTrip({ numDays: trip.numDays - 1 })}
                  className="p-0.5 cursor-pointer"
                  aria-label="減少天數"
                >
                  <Minus className="h-3 w-3" />
                </button>
                <span className="text-xs font-extrabold">{trip.numDays}天</span>
                <button
                  type="button"
                  onClick={() =>
                    updateTrip({ numDays: Math.min(7, trip.numDays + 1) })
                  }
                  className="p-0.5 cursor-pointer"
                  aria-label="增加天數"
                >
                  <Plus className="h-3 w-3" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => updateTrip({ numDays: 4 })}
                className="min-w-0 truncate rounded-lg py-1.5 px-1 text-xs sm:text-sm font-extrabold text-stone-600 hover:text-stone-900 cursor-pointer"
              >
                4天+
              </button>
            )}
          </div>

          {/* 交通工具 */}
          <div className="grid grid-cols-3 gap-1 rounded-xl border border-stone-200 bg-stone-100 p-1 min-w-0">
            {MODE_OPTIONS.map((m) => (
              <button
                key={m.mode}
                type="button"
                onClick={() => updateTrip({ travelMode: m.mode })}
                className={`min-w-0 truncate rounded-lg py-1.5 px-1 text-xs sm:text-sm font-extrabold transition-all cursor-pointer ${
                  trip.travelMode === m.mode
                    ? 'bg-amber-600 text-white shadow-2xs'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        {/* 語音提示列 */}
        {voiceStatusMsg && (
          <div
            className={`rounded-2xl px-3.5 py-2 text-xs sm:text-sm font-extrabold flex flex-wrap items-center justify-between gap-2 ${
              isListening
                ? 'bg-rose-50 border-2 border-rose-300 text-rose-900'
                : 'bg-emerald-50 border border-emerald-300 text-emerald-900'
            }`}
          >
            <span className="min-w-0 break-words">{voiceStatusMsg}</span>
            {isListening && (
              <button
                type="button"
                onClick={handleToggleVoiceInput}
                className="rounded-xl bg-rose-600 px-3 py-1 text-xs font-extrabold text-white shrink-0"
              >
                說完了・開始排
              </button>
            )}
          </div>
        )}

        {/* 選填一句話願望框（支援「排整天行程」或「單間推薦」！） */}
        <textarea
          id="planner-large-dialog"
          rows={2}
          value={intentText}
          onChange={(e) => handleIntentTextChange(e.target.value)}
          placeholder="選填：想排行程（例：中午要在美觀園吃飯），或直接問單間推薦（例：推薦一間在嘉義的咖啡廳給我）！"
          className={`w-full min-w-0 rounded-2xl border-2 p-3 text-sm sm:text-base font-bold text-stone-900 placeholder:text-stone-400 focus:outline-none leading-snug transition-colors ${
            isListening
              ? 'border-rose-500 bg-rose-50/40'
              : liveSingleIntent
              ? 'border-teal-500 bg-teal-50/30 focus:border-teal-600 focus:bg-white'
              : 'border-stone-200 bg-stone-50/70 focus:border-amber-600 focus:bg-white'
          }`}
        />

        {/* 一鍵主按鈕（自動切換「單間推薦」或「順路排程」） */}
        <button
          id="btn-generate-itinerary"
          type="button"
          disabled={isGenerating}
          onClick={() => {
            setSessionSkippedIds([]);
            generateAllDays(trip, intentText, []);
          }}
          className={`w-full min-w-0 inline-flex items-center justify-center gap-2 rounded-2xl px-4 py-3 text-base sm:text-lg font-black text-white shadow-sm disabled:opacity-50 transition-all cursor-pointer ${
            liveSingleIntent
              ? 'bg-teal-600 hover:bg-teal-700'
              : 'bg-amber-600 hover:bg-amber-700'
          }`}
        >
          {isGenerating ? (
            <>
              <Loader2 className="h-5 w-5 animate-spin shrink-0" />
              <span className="truncate">
                正在安排第 {(generatingDay ?? 0) + 1} 天順路行程...
              </span>
            </>
          ) : liveSingleIntent ? (
            <>
              <Sparkles className="h-5 w-5 shrink-0" />
              <span className="truncate">
                ✨ 推薦 1 間「{liveSingleIntent.cityQuery || activeCity}・
                {liveSingleIntent.keywordLabel}」
              </span>
            </>
          ) : (
            <>
              <Sparkles className="h-5 w-5 shrink-0" />
              <span className="truncate">
                ✨{' '}
                {isMultiDay
                  ? `一鍵排出 ${activeCity} ${nightsLabel(trip.numDays)}行程`
                  : `一鍵排 ${activeCity} 順路行程`}
              </span>
            </>
          )}
        </button>

        {/* 選填進階設定（預設完全收合，有要設飯店／高鐵火車時間才打開！） */}
        <div className="pt-1 border-t border-stone-100">
          <button
            type="button"
            onClick={() => setShowAdvancedOptions((v) => !v)}
            className="w-full flex items-center justify-between gap-2 rounded-xl px-2 py-1.5 text-xs sm:text-sm font-bold text-stone-500 hover:bg-stone-50 hover:text-stone-800 cursor-pointer min-w-0"
          >
            <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
              <Settings2 className="h-3.5 w-3.5 text-stone-400 shrink-0" />
              <span className="truncate">
                選填進階：指定出發時間、高鐵／火車或住宿飯店
                {hasAdvancedConfigured && !showAdvancedOptions ? '（已設定）' : ''}
              </span>
            </span>
            <span className="shrink-0 text-amber-700 font-extrabold">
              {showAdvancedOptions ? '收起 ▲' : '展開 ▼'}
            </span>
          </button>

          {showAdvancedOptions && (
            <div className="mt-2.5 rounded-2xl bg-stone-50 border border-stone-200 p-3 space-y-3 min-w-0">
              {/* 出發車站與時間 */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <label className="space-y-1 min-w-0">
                  <span className="text-xs font-extrabold text-stone-600">
                    🛬 出發點（選填）
                  </span>
                  <select
                    value={trip.arrivalStationId}
                    onChange={(e) =>
                      updateTrip({ arrivalStationId: e.target.value })
                    }
                    className="w-full min-w-0 truncate rounded-xl border border-stone-300 bg-white px-2.5 py-2 text-xs sm:text-sm font-extrabold text-stone-900"
                  >
                    <option value="">自動從收藏熱區出發</option>
                    {stations.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1 min-w-0">
                  <span className="text-xs font-extrabold text-stone-600">
                    ⏰ 幾點開始玩
                  </span>
                  <input
                    type="time"
                    value={trip.arrivalTime}
                    onChange={(e) =>
                      updateTrip({ arrivalTime: e.target.value })
                    }
                    className="w-full min-w-0 rounded-xl border border-stone-300 bg-white px-2.5 py-1.5 text-sm font-extrabold text-stone-900"
                  />
                </label>
              </div>

              {/* 多日或回飯店選項 */}
              {!isMultiDay && (
                <div className="space-y-1">
                  <span className="text-xs font-extrabold text-stone-600">
                    🏁 行程結束點（選填）
                  </span>
                  <div className="grid grid-cols-3 gap-1 rounded-xl border border-stone-300 bg-white p-1">
                    {(
                      [
                        { key: 'none', label: '自由結束' },
                        { key: 'hotel', label: '🏨 回飯店' },
                        { key: 'station', label: '🚄 趕車回程' },
                      ] as const
                    ).map((o) => (
                      <button
                        key={o.key}
                        type="button"
                        onClick={() =>
                          updateTrip({
                            singleDayEnd: o.key,
                            departureStationId:
                              o.key === 'station' && !trip.departureStationId
                                ? stations[0]?.id || ''
                                : trip.departureStationId,
                          })
                        }
                        className={`min-w-0 truncate rounded-lg py-1.5 px-1 text-xs font-extrabold cursor-pointer ${
                          trip.singleDayEnd === o.key
                            ? 'bg-stone-900 text-white'
                            : 'text-stone-600'
                        }`}
                      >
                        {o.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {(isMultiDay || trip.singleDayEnd === 'hotel') && (
                <div className="space-y-1.5 min-w-0">
                  <span className="text-xs font-extrabold text-stone-600">
                    🏨 住宿飯店
                  </span>
                  <select
                    value={trip.hotel.id}
                    onChange={(e) => handleSelectHotel(e.target.value)}
                    className="w-full min-w-0 truncate rounded-xl border border-stone-300 bg-white px-2.5 py-2 text-xs sm:text-sm font-extrabold text-stone-900"
                  >
                    {hotelOptions.map((h) => (
                      <option key={h.id} value={h.id}>
                        {h.name}
                      </option>
                    ))}
                  </select>
                  <div className="flex flex-wrap gap-1.5 min-w-0">
                    <input
                      type="text"
                      value={customHotelInput}
                      onChange={(e) => setCustomHotelInput(e.target.value)}
                      placeholder="其他飯店名稱（例：煙波大飯店）"
                      className="flex-1 min-w-[140px] rounded-xl border border-stone-300 bg-white px-2.5 py-1.5 text-xs sm:text-sm font-bold text-stone-900"
                    />
                    <button
                      type="button"
                      disabled={!customHotelInput.trim() || isLookingUpHotel}
                      onClick={handleAddCustomHotel}
                      className="rounded-xl bg-stone-800 px-3 py-1.5 text-xs font-extrabold text-white disabled:opacity-40 cursor-pointer shrink-0"
                    >
                      {isLookingUpHotel ? '查詢中...' : '套用'}
                    </button>
                  </div>
                </div>
              )}

              {(isMultiDay || trip.singleDayEnd === 'station') && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <label className="space-y-1 min-w-0">
                    <span className="text-xs font-extrabold text-stone-600">
                      🚄 回程車站
                    </span>
                    <select
                      value={trip.departureStationId}
                      onChange={(e) =>
                        updateTrip({ departureStationId: e.target.value })
                      }
                      className="w-full min-w-0 truncate rounded-xl border border-rose-300 bg-white px-2.5 py-2 text-xs sm:text-sm font-extrabold text-rose-900"
                    >
                      <option value="">不指定（不用趕車）</option>
                      {stations.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="space-y-1 min-w-0">
                    <span className="text-xs font-extrabold text-stone-600">
                      發車時間
                    </span>
                    <input
                      type="time"
                      value={trip.departureTime}
                      disabled={!trip.departureStationId}
                      onChange={(e) =>
                        updateTrip({ departureTime: e.target.value })
                      }
                      className="w-full min-w-0 rounded-xl border border-rose-300 bg-white px-2.5 py-1.5 text-sm font-extrabold text-rose-900 disabled:opacity-40"
                    />
                  </label>
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      {errorMsg && (
        <div className="rounded-2xl border-2 border-red-200 bg-red-50 p-3.5 text-sm sm:text-base font-bold text-red-700 break-words">
          {errorMsg}
        </div>
      )}

      {/* ==================== ✨ 單間精選推薦結果（不排整天行程） ==================== */}
      {singlePick && (() => {
        const total = singlePick.candidates.length;
        const picked =
          total > 0 ? singlePick.candidates[singlePickIndex % total] : null;
        const gmapsMoreUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
          `${singlePick.cityLabel} ${singlePick.intent.keywordLabel}`
        )}`;
        const pickedDow = getDayOfWeekFromDateStr(trip.startDate);
        const hoursInfo = picked
          ? formatSingleRecommendHours(picked, pickedDow)
          : null;
        const pickedCatLabel = picked
          ? categoryConfigs.find((c) => c.sub_category === picked.sub_category)
              ?.sub_label || picked.sub_category
          : '';
        const navUrl = picked
          ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(
              `${picked.name} ${picked.formatted_address || picked.city}`
            )}`
          : '';

        return (
          <section className="rounded-3xl border-2 border-teal-500 bg-white p-4 sm:p-5 shadow-sm space-y-3.5 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                <span className="inline-flex items-center gap-1 rounded-full bg-teal-600 px-3 py-1 text-xs sm:text-sm font-black text-white">
                  ✨ 單間推薦
                </span>
                <span className="text-xs sm:text-sm font-extrabold text-teal-900">
                  {singlePick.cityLabel}・{singlePick.intent.keywordLabel}
                </span>
                {total > 0 && (
                  <span className="rounded-full bg-teal-50 border border-teal-200 px-2 py-0.5 text-xs font-bold text-teal-800">
                    第 {(singlePickIndex % total) + 1} / {total} 間
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={() => setSinglePick(null)}
                className="inline-flex items-center gap-1 rounded-xl border border-stone-200 bg-stone-50 px-2.5 py-1 text-xs font-extrabold text-stone-600 hover:bg-stone-100 cursor-pointer shrink-0"
              >
                <X className="h-3.5 w-3.5" />
                <span>關閉</span>
              </button>
            </div>

            {picked ? (
              <div className="rounded-2xl border-2 border-amber-300/80 bg-gradient-to-br from-amber-50/40 via-white to-teal-50/40 p-4 space-y-3 min-w-0">
                <div className="flex items-start justify-between gap-2 min-w-0">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded-full bg-stone-100 px-2.5 py-0.5 text-xs font-bold text-stone-700">
                        📍 {picked.city}
                        {picked.district ? `・${picked.district}` : ''}
                      </span>
                      <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-extrabold text-amber-900">
                        🏷️ {pickedCatLabel}
                      </span>
                      {singlePick.usedFallbackCategory && (
                        <span className="rounded-full bg-teal-50 px-2 py-0.5 text-[11px] font-bold text-teal-800">
                          同類型推薦
                        </span>
                      )}
                    </div>
                    <h3 className="text-xl sm:text-2xl font-black text-stone-900 leading-snug break-words">
                      {picked.name}
                    </h3>
                  </div>

                  {typeof picked.rating === 'number' && (
                    <span className="shrink-0 rounded-xl bg-amber-50 border border-amber-200 px-2.5 py-1 text-sm font-black text-amber-800">
                      ★ {picked.rating.toFixed(1)}
                    </span>
                  )}
                </div>

                {hoursInfo && (
                  <p
                    className={`inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold ${
                      hoursInfo.isClosed ? 'text-rose-600' : 'text-stone-600'
                    }`}
                  >
                    <Clock className="h-4 w-4 shrink-0 text-amber-600" />
                    <span>
                      {hoursInfo.isClosed
                        ? `🚫 ${hoursInfo.text}`
                        : hoursInfo.text}
                    </span>
                  </p>
                )}

                {picked.formatted_address && (
                  <p className="text-xs sm:text-sm font-medium text-stone-500 break-words">
                    📮 {picked.formatted_address}
                  </p>
                )}

                {picked.user_notes && (
                  <p className="rounded-xl bg-white/90 border border-stone-200 px-3 py-2 text-xs sm:text-sm font-bold text-stone-700 leading-relaxed break-words">
                    {picked.user_notes}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <a
                    href={navUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 min-w-[130px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2.5 text-sm font-extrabold text-white hover:bg-teal-800 transition-colors"
                  >
                    <Navigation className="h-4 w-4 shrink-0" />
                    <span>導航去這裡</span>
                    <ExternalLink className="h-3.5 w-3.5 shrink-0 opacity-80" />
                  </a>

                  {total > 1 && (
                    <button
                      type="button"
                      onClick={() => setSinglePickIndex((idx) => (idx + 1) % total)}
                      className="flex-1 min-w-[120px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-amber-600 px-3.5 py-2.5 text-sm font-extrabold text-white hover:bg-amber-700 transition-colors cursor-pointer"
                    >
                      <Repeat className="h-4 w-4 shrink-0" />
                      <span>換一間推薦</span>
                    </button>
                  )}

                  <a
                    href={gmapsMoreUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-1 rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-xs sm:text-sm font-extrabold text-stone-700 hover:bg-stone-50 transition-colors"
                  >
                    <span>在 Google Maps 找更多</span>
                    <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                  </a>
                </div>
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-stone-300 bg-stone-50/80 p-5 text-center space-y-3">
                <p className="text-sm sm:text-base font-extrabold text-stone-700">
                  您的收藏清單中，在「{singlePick.cityLabel}」目前還沒有「
                  {singlePick.intent.keywordLabel}」店家
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <a
                    href={gmapsMoreUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-extrabold text-white hover:bg-teal-800 transition-colors"
                  >
                    <span>
                      🗺️ 直接到 Google Maps 找「{singlePick.cityLabel}{' '}
                      {singlePick.intent.keywordLabel}」
                    </span>
                    <ExternalLink className="h-4 w-4 shrink-0" />
                  </a>
                </div>
              </div>
            )}
          </section>
        );
      })()}

      {/* ==================== 多日頁籤（僅多天行程時顯示） ==================== */}
      {!singlePick && trip.days.length > 1 && (
        <div className="sticky top-[96px] sm:top-28 z-20 -mx-1 px-1 py-1 bg-[#FAF8F5]/95 backdrop-blur-sm max-w-full">
          <div className="flex gap-2 overflow-x-auto pb-1 max-w-full">
            {trip.days.map((d) => {
              const isActive = activeDay?.dayIndex === d.dayIndex;
              const stopsCount = d.plans[d.activePlanIndex]?.stops.length || 0;
              return (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => {
                    updateTrip({ activeDayIndex: d.dayIndex });
                    setOpenSwapStopIndex(null);
                  }}
                  className={`shrink-0 rounded-2xl border-2 px-3 py-2 text-left transition-all cursor-pointer ${
                    isActive
                      ? 'border-amber-600 bg-amber-600 text-white shadow-sm'
                      : 'border-stone-200 bg-white text-stone-800 hover:border-amber-400'
                  }`}
                >
                  <div className="text-sm font-extrabold whitespace-nowrap">
                    第 {d.dayIndex + 1} 天・
                    {formatShortDateWithWeekday(d.dateStr, d.dayOfWeek)}
                  </div>
                  <div
                    className={`text-xs font-bold whitespace-nowrap ${
                      isActive ? 'text-amber-50' : 'text-stone-500'
                    }`}
                  >
                    {generatingDay === d.dayIndex ? (
                      <span className="inline-flex items-center gap-1">
                        <Loader2 className="h-3 w-3 animate-spin" /> 排程中
                      </span>
                    ) : d.error ? (
                      '⚠️ 未排出'
                    ) : (
                      `${DAY_KIND_LABEL[d.kind]}・${stopsCount} 站`
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {!singlePick && activeDay?.error && generatingDay !== activeDay.dayIndex && (
        <div className="rounded-2xl border-2 border-amber-200 bg-amber-50 p-3.5 text-sm sm:text-base font-bold text-amber-900 break-words">
          ⚠️ {activeDay.error}
        </div>
      )}

      {!singlePick && sessionSkippedIds.length > 0 && activeDay && (
        <button
          type="button"
          onClick={() => {
            setSessionSkippedIds([]);
            regenerateDay(activeDay.dayIndex, []);
          }}
          className="inline-flex items-center gap-1.5 rounded-xl border border-stone-300 bg-stone-100 px-3 py-1.5 text-xs sm:text-sm font-bold text-stone-700 hover:bg-stone-200 cursor-pointer"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          復原換掉的店 ({sessionSkippedIds.length})
        </button>
      )}

      {/* ==================== 排程結果：互動地圖 ＋ 順路時間軸 ==================== */}
      {!singlePick && activePlan && activeDay && (
        <section className="space-y-4 min-w-0">
          <div className="rounded-2xl border border-stone-200 bg-white p-3.5 sm:p-5 shadow-xs space-y-3 min-w-0">
            {/* 路線切換 ＋ 重排 ＋ 開啟 Google Maps 導航 */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                {plans.map((pl, idx) => (
                  <button
                    key={pl.id}
                    type="button"
                    onClick={() => {
                      setActivePlanIndex(idx);
                      setOpenSwapStopIndex(null);
                    }}
                    className={`min-w-0 truncate rounded-xl px-3 py-1.5 text-xs sm:text-sm font-extrabold transition-all cursor-pointer ${
                      activePlanIndex === idx
                        ? 'bg-stone-900 text-white shadow-xs'
                        : 'bg-stone-100 text-stone-700 hover:bg-stone-200'
                    }`}
                  >
                    {pl.title}
                  </button>
                ))}

                <button
                  type="button"
                  disabled={isGenerating}
                  onClick={() =>
                    regenerateDay(activeDay.dayIndex, sessionSkippedIds)
                  }
                  className="inline-flex items-center gap-1 rounded-xl border border-amber-400 bg-amber-50 px-2.5 py-1.5 text-xs sm:text-sm font-extrabold text-amber-900 hover:bg-amber-100 disabled:opacity-50 cursor-pointer"
                >
                  {generatingDay === activeDay.dayIndex ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RotateCcw className="h-3.5 w-3.5" />
                  )}
                  <span>重排這天</span>
                </button>
              </div>

              <a
                href={activePlan.google_maps_nav_url}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2.5 text-sm sm:text-base font-extrabold text-white shadow-xs hover:bg-teal-800 transition-colors"
              >
                <Navigation className="h-4 w-4 shrink-0" />
                <span className="truncate">
                  {trip.days.length > 1
                    ? `第 ${activeDay.dayIndex + 1} 天 Google Maps 導航`
                    : '開啟 Google Maps 全程導航'}
                </span>
                <ExternalLink className="h-3.5 w-3.5 shrink-0" />
              </a>
            </div>

            {activePlan.excluded_closed_places?.some((ex) =>
              /公休|歇業|暫停營業/.test(ex.reason)
            ) && (
              <div className="rounded-xl border border-rose-200 bg-rose-50/80 px-3 py-2 text-xs font-bold text-rose-800 break-words">
                🚫 已自動避開當天公休／未營業店家：
                {activePlan.excluded_closed_places
                  .filter((ex) => /公休|歇業|暫停營業/.test(ex.reason))
                  .slice(0, 5)
                  .map(
                    (ex) =>
                      `${ex.name}（${ex.reason.replace(
                        /，自動排除以免撲空|，自動排除/,
                        ''
                      )}）`
                  )
                  .join('、')}
              </div>
            )}

            {activePlan.time_fit_note && (
              <div className="rounded-xl border border-teal-300 bg-teal-50/80 px-3.5 py-2.5 text-xs sm:text-sm font-extrabold text-teal-950 flex flex-wrap items-center justify-between gap-2">
                <span className="min-w-0 break-words">
                  {activePlan.time_fit_note}
                </span>
                {activePlan.must_arrive_by && (
                  <span className="rounded-lg bg-rose-100 border border-rose-300 px-2.5 py-1 text-xs font-extrabold text-rose-900 shrink-0">
                    🎯 最晚進站：{activePlan.must_arrive_by}
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6 items-start min-w-0">
            <div className="lg:col-span-5 lg:sticky lg:top-32 min-w-0">
              <RouteVisualizerMap
                origin={activePlan.origin}
                candidates={places.filter((p) => p.city === activeCity)}
                activePlan={activePlan}
              />
            </div>

            <div className="lg:col-span-7 space-y-3.5 min-w-0">
              {activePlan.stops.map((stop, idx) => (
                <div
                  key={`${stop.place.id}-${idx}`}
                  className="rounded-2xl border-2 border-stone-200 bg-white p-3.5 sm:p-5 shadow-xs space-y-2.5 min-w-0"
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                      <span className="rounded-xl bg-amber-600 px-2.5 py-1 text-xs sm:text-sm font-extrabold text-white">
                        第 {stop.stop_order} 站・{stop.place.district || activeCity}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-xl bg-stone-100 px-2.5 py-1 text-xs sm:text-sm font-extrabold text-stone-900">
                        <Clock className="h-3.5 w-3.5 text-amber-700 shrink-0" />
                        {stop.arrival_time} – {stop.departure_time}
                      </span>
                    </div>
                    <span className="rounded-xl bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-xs font-extrabold text-emerald-800">
                      移動 {stop.travel_mins_from_prev} 分・停留 {stop.stay_mins} 分
                    </span>
                  </div>

                  <h3 className="text-lg sm:text-2xl font-extrabold text-stone-900 break-words leading-snug">
                    {stop.place.name}
                  </h3>

                  <div className="rounded-xl bg-amber-50/70 border border-amber-200/80 px-3 py-2 text-xs sm:text-sm font-bold text-stone-800 break-words">
                    {stop.ai_reason}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-stone-100 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                      <button
                        type="button"
                        onClick={() => handleQuickRejectAndSwap(idx)}
                        className="inline-flex items-center gap-1 rounded-xl bg-amber-600 px-2.5 sm:px-3.5 py-1.5 text-xs sm:text-sm font-extrabold text-white hover:bg-amber-700 transition-colors cursor-pointer"
                      >
                        🔀 換下一間
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setOpenSwapStopIndex(
                            openSwapStopIndex === idx ? null : idx
                          )
                        }
                        className="inline-flex items-center gap-1 rounded-xl border border-teal-600 bg-teal-50 px-2.5 sm:px-3 py-1.5 text-xs sm:text-sm font-extrabold text-teal-900 hover:bg-teal-100 transition-colors cursor-pointer"
                      >
                        <Repeat className="h-3.5 w-3.5 shrink-0" />
                        <span>
                          自選 (
                          {
                            stop.alternatives.filter(
                              (a) => !usedOnOtherDays.has(a.place.id)
                            ).length
                          }
                          )
                        </span>
                      </button>

                      {activePlan.stops.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleRemoveStop(idx)}
                          className="inline-flex items-center gap-1 rounded-xl border border-stone-300 bg-stone-50 px-2.5 py-1.5 text-xs sm:text-sm font-bold text-stone-600 hover:bg-stone-100 cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5 shrink-0" />
                          <span>略過</span>
                        </button>
                      )}
                    </div>

                    <div className="inline-flex rounded-xl bg-stone-100 p-1 gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          handleTimelineCheckIn(idx, 'visited_revisit')
                        }
                        className={`rounded-lg px-2 sm:px-3 py-1 text-xs sm:text-sm font-extrabold cursor-pointer ${
                          stop.place.visit_status === 'visited_revisit'
                            ? 'bg-amber-600 text-white'
                            : 'text-stone-600 hover:text-stone-900'
                        }`}
                      >
                        ❤️ 再訪
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleTimelineCheckIn(idx, 'visited_skip')
                        }
                        className={`rounded-lg px-2 sm:px-3 py-1 text-xs sm:text-sm font-extrabold cursor-pointer ${
                          stop.place.visit_status === 'visited_skip'
                            ? 'bg-stone-700 text-white'
                            : 'text-stone-600 hover:text-stone-900'
                        }`}
                      >
                        🚫 不推
                      </button>
                    </div>
                  </div>

                  {openSwapStopIndex === idx && (
                    <div className="rounded-xl border-2 border-teal-300 bg-teal-50/50 p-3 space-y-2 min-w-0">
                      <div className="text-xs sm:text-sm font-extrabold text-teal-950">
                        點選下方同類型店家即可立即替換：
                      </div>
                      {stop.alternatives.filter(
                        (a) => !usedOnOtherDays.has(a.place.id)
                      ).length === 0 ? (
                        <div className="text-xs sm:text-sm text-stone-500">
                          附近無其他同分類備選店家（或已排在其他天）
                        </div>
                      ) : (
                        <div className="space-y-1.5">
                          {stop.alternatives
                            .filter((a) => !usedOnOtherDays.has(a.place.id))
                            .map((alt) => (
                              <button
                                key={alt.place.id}
                                type="button"
                                onClick={() =>
                                  handleSwapStopWithAlternative(idx, alt.place)
                                }
                                className="w-full min-w-0 flex items-center justify-between gap-2 rounded-xl border border-stone-200 bg-white px-3 py-2.5 text-left hover:border-teal-600 transition-colors cursor-pointer"
                              >
                                <div className="min-w-0">
                                  <div className="text-sm sm:text-base font-extrabold text-stone-900 truncate">
                                    {alt.place.name}
                                  </div>
                                  <div className="text-xs text-stone-600 truncate">
                                    📍 {alt.place.district} · 距上一站{' '}
                                    {alt.distance_from_prev_meters}m（約{' '}
                                    {alt.travel_mins_from_prev} 分）
                                  </div>
                                </div>
                                <span className="rounded-xl bg-teal-700 px-2.5 py-1.5 text-xs font-extrabold text-white shrink-0">
                                  換這家
                                </span>
                              </button>
                            ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}

              {/* 終點卡片：回飯店 or 搭車 */}
              {activePlan.end_anchor && (
                <div
                  className={`rounded-2xl border-2 p-3.5 sm:p-5 shadow-xs space-y-2 min-w-0 ${
                    activePlan.end_anchor.anchor_type === 'hotel'
                      ? 'border-indigo-400 bg-indigo-50/90'
                      : 'border-rose-500 bg-rose-50/90'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span
                      className={`inline-flex items-center gap-1 rounded-xl px-3 py-1 text-xs sm:text-sm font-extrabold text-white ${
                        activePlan.end_anchor.anchor_type === 'hotel'
                          ? 'bg-indigo-600'
                          : 'bg-rose-600'
                      }`}
                    >
                      {activePlan.end_anchor.anchor_type === 'hotel' ? (
                        '🌙 今日終點・回飯店休息'
                      ) : (
                        <>
                          <Train className="h-3.5 w-3.5" />
                          🏁 搭車回程
                        </>
                      )}
                    </span>
                    <span className="rounded-xl bg-white border border-stone-300 px-2.5 py-0.5 text-xs font-extrabold text-stone-800">
                      約 {activePlan.end_anchor.travel_mins_from_last_stop} 分鐘抵達
                    </span>
                  </div>
                  <div className="text-base sm:text-xl font-extrabold text-stone-950 break-words">
                    {activePlan.end_anchor.arrival_time} 抵達｜
                    {activePlan.end_anchor.name}
                  </div>
                  {activePlan.end_anchor.anchor_type !== 'hotel' &&
                    activePlan.end_anchor.return_departure_time && (
                      <div className="text-xs sm:text-sm font-bold text-emerald-900 bg-emerald-100/90 border border-emerald-300 rounded-xl px-3 py-2">
                        🎫 班次 {activePlan.end_anchor.return_departure_time}{' '}
                        發車，預計提早{' '}
                        <strong>
                          {activePlan.end_anchor.buffer_mins_remaining} 分鐘
                        </strong>{' '}
                        抵達，不用趕車！
                      </div>
                    )}
                  {activePlan.end_anchor.anchor_type === 'hotel' &&
                    activeDay.dayIndex + 1 < trip.days.length && (
                      <button
                        type="button"
                        onClick={() =>
                          updateTrip({ activeDayIndex: activeDay.dayIndex + 1 })
                        }
                        className="text-sm font-extrabold text-indigo-800 underline cursor-pointer"
                      >
                        看第 {activeDay.dayIndex + 2} 天行程 ➔
                      </button>
                    )}
                </div>
              )}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
