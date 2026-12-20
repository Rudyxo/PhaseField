// Server-authoritative visit location classification. DOM-free.
// The client only supplies raw readings. Distance and status are always recomputed here.
// Thresholds (conservative on purpose):
//   radius    250 m   a reading is "near" only if distance + accuracy <= 250 m
//   outside           a reading is "outside" only if distance - accuracy > 250 m
//   accuracy  <= 100 m  anything coarser is Unknown
//   freshness <= 5 min  older readings are Unknown (clock skew of 60 s into the future is tolerated)
// Anything else (boundary zone, missing coordinates, denied permission) is Unknown.
export const RADIUS_M = 250
export const MAX_ACCURACY_M = 100
export const MAX_AGE_MS = 5 * 60_000
export const MAX_FUTURE_MS = 60_000

export type LocationSource = 'device' | 'sample'
export interface RawLocation { lat: number; lng: number; accuracy: number; capturedAt: number; source: LocationSource }
export interface Classification {
  status: 'near' | 'outside' | 'unknown'; reason: string; distanceM: number | null; source: LocationSource | null
}

const rad = (d: number) => d * Math.PI / 180
export function haversine(aLat: number, aLng: number, bLat: number, bLng: number) {
  const R = 6371008.8
  const dLat = rad(bLat - aLat), dLng = rad(bLng - aLng)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)))
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

export function classifyLocation(raw: RawLocation | null, outlet: { lat: unknown; lng: unknown }, now: number): Classification {
  const unknown = (reason: string, source: LocationSource | null = raw?.source ?? null, distanceM: number | null = null): Classification =>
    ({ status: 'unknown', reason, distanceM, source })
  if (!raw) return unknown('No location was captured (permission denied, skipped or unavailable).', null)
  const sample = raw.source === 'sample'
  const subject = sample ? 'Sample coordinates (fictional, not device GPS)' : 'Device location'
  const verb = sample ? 'were' : 'was'
  if (raw.source !== 'device' && raw.source !== 'sample') return unknown('The location source was not recognised.', null)
  if (!finite(raw.lat) || !finite(raw.lng) || Math.abs(raw.lat) > 90 || Math.abs(raw.lng) > 180 ||
      !finite(raw.accuracy) || raw.accuracy < 0 || !finite(raw.capturedAt))
    return unknown('The captured location was incomplete or invalid.')
  if (!finite(outlet.lat) || !finite(outlet.lng) || (outlet.lat === 0 && outlet.lng === 0))
    return unknown('This outlet has no registered coordinates.')
  if (raw.capturedAt > now + MAX_FUTURE_MS) return unknown('The location timestamp is in the future, so it was not used.')
  if (now - raw.capturedAt > MAX_AGE_MS) return unknown(subject + ' ' + verb + ' captured more than 5 minutes before confirmation, so it is stale.')
  if (raw.accuracy > MAX_ACCURACY_M) return unknown(subject + ' ' + verb + ' too imprecise (±' + Math.round(raw.accuracy) + ' m; the limit is ' + MAX_ACCURACY_M + ' m).')
  const exact = haversine(raw.lat, raw.lng, outlet.lat, outlet.lng)
  const distance = Math.round(exact)
  if (exact + raw.accuracy <= RADIUS_M)
    return { status: 'near', distanceM: distance, source: raw.source,
      reason: subject + ' ' + verb + ' near the registered outlet (about ' + distance + ' m away, ±' + Math.round(raw.accuracy) + ' m, radius ' + RADIUS_M + ' m).' }
  if (exact - raw.accuracy > RADIUS_M)
    return { status: 'outside', distanceM: distance, source: raw.source,
      reason: subject + ' ' + verb + ' outside the ' + RADIUS_M + ' m radius of the registered outlet (about ' + distance + ' m away, ±' + Math.round(raw.accuracy) + ' m).' }
  return unknown(subject + ' ' + verb + ' too close to the ' + RADIUS_M + ' m boundary to classify for its accuracy (about ' + distance + ' m, ±' + Math.round(raw.accuracy) + ' m).', raw.source, distance)
}
