// scripts/bake-nairobi.mjs
import fs from 'fs'
import path from 'path'

// Greater Nairobi Bounding Box (~30 km x 29 km: Karen to Ruiru/KU, Kikuyu to JKIA/Syokimau)
const NAIROBI_BOUNDS = {
  minLat: -1.365,
  maxLat: -1.165,
  minLng: 36.715,
  maxLng: 36.965,
}

// Origin: Nairobi CBD (KICC / Kenyatta Ave)
const ORIGIN_LAT = -1.2864
const ORIGIN_LNG = 36.8172
const TILE_SIZE = 500 // 500m x 500m spatial chunks

// Accurate Web Mercator local meters relative to ORIGIN
const EARTH_RADIUS = 6378137
const originX = EARTH_RADIUS * ((ORIGIN_LNG * Math.PI) / 180)
const originY =
  EARTH_RADIUS * Math.log(Math.tan(Math.PI / 4 + ((ORIGIN_LAT * Math.PI) / 180) / 2))
const scaleFactor = Math.cos((ORIGIN_LAT * Math.PI) / 180)

function latLngToLocal(lat, lng) {
  const mx = EARTH_RADIUS * ((lng * Math.PI) / 180)
  const my = EARTH_RADIUS * Math.log(Math.tan(Math.PI / 4 + ((lat * Math.PI) / 180) / 2))
  return {
    x: Math.round((mx - originX) * scaleFactor * 100) / 100,
    z: Math.round(-(my - originY) * scaleFactor * 100) / 100,
  }
}

const endpoints = [
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
]

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function fetchOverpass(query, label) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    for (const endpoint of endpoints) {
      try {
        console.log(`[Attempt ${attempt}] ${label} -> ${endpoint}`)
        const res = await fetch(endpoint, {
          method: 'POST',
          body: 'data=' + encodeURIComponent(query),
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
            'User-Agent': 'Nairobi3DDriveSim/2.0 (full-city-baker; contact: dev@localhost)',
            Accept: 'application/json',
          },
        })
        const text = await res.text()
        if (!res.ok) {
          console.log(`  HTTP ${res.status}, rotating mirror...`)
          await sleep(1500)
          continue
        }
        const json = JSON.parse(text)
        if (!Array.isArray(json.elements)) {
          console.log(`  Invalid payload (${json.remark || 'no elements'}), rotating...`)
          await sleep(1500)
          continue
        }
        console.log(`  -> Got ${json.elements.length} elements`)
        return json.elements
      } catch (e) {
        console.log(`  Error: ${e.message}`)
        await sleep(1500)
      }
    }
  }
  throw new Error(`Failed to fetch ${label}`)
}

// Split Nairobi into a 3x3 grid of sectors so Overpass never hits memory/timeout caps
const GRID_ROWS = 3
const GRID_COLS = 3
const latStep = (NAIROBI_BOUNDS.maxLat - NAIROBI_BOUNDS.minLat) / GRID_ROWS
const lngStep = (NAIROBI_BOUNDS.maxLng - NAIROBI_BOUNDS.minLng) / GRID_COLS

const roadMap = new Map()
const buildingMap = new Map()

for (let r = 0; r < GRID_ROWS; r++) {
  for (let c = 0; c < GRID_COLS; c++) {
    const sMinLat = (NAIROBI_BOUNDS.minLat + r * latStep).toFixed(5)
    const sMaxLat = (NAIROBI_BOUNDS.minLat + (r + 1) * latStep).toFixed(5)
    const sMinLng = (NAIROBI_BOUNDS.minLng + c * lngStep).toFixed(5)
    const sMaxLng = (NAIROBI_BOUNDS.minLng + (c + 1) * lngStep).toFixed(5)
    const bbox = `${sMinLat},${sMinLng},${sMaxLat},${sMaxLng}`
    const sectorTag = `Sector [${r + 1},${c + 1}]/9`

    const roadQuery = `
      [out:json][timeout:90][bbox:${bbox}];
      way["highway"~"^(motorway|motorway_link|trunk|trunk_link|primary|primary_link|secondary|secondary_link|tertiary|tertiary_link|unclassified|residential)$"];
      out geom;
    `
    const roadEls = await fetchOverpass(roadQuery, `${sectorTag} Roads`)
    for (const el of roadEls) {
      if (el.type === 'way' && el.geometry?.length >= 2 && !roadMap.has(el.id)) {
        roadMap.set(el.id, el)
      }
    }
    await sleep(1500)

    const bldQuery = `
      [out:json][timeout:90][bbox:${bbox}];
      way["building"];
      out geom;
    `
    const bldEls = await fetchOverpass(bldQuery, `${sectorTag} Buildings`)
    for (const el of bldEls) {
      if (el.type === 'way' && el.geometry?.length >= 3 && !buildingMap.has(el.id)) {
        buildingMap.set(el.id, el)
      }
    }
    await sleep(1500)
  }
}

console.log(`\nDeduplicated Raw Totals -> Roads: ${roadMap.size}, Buildings: ${buildingMap.size}`)

// Process Roads & Build Spatial Road Segment Index for Building Clearance Checks
const roadSpatialBuckets = new Map()
const getRoadWidth = (hw) => {
  if (hw?.startsWith('motorway') || hw?.startsWith('trunk')) return 14
  if (hw?.startsWith('primary')) return 11.5
  if (hw?.startsWith('secondary')) return 9.5
  if (hw?.startsWith('tertiary')) return 8
  return 6.5
}

const processedRoads = []
const majorMapRoads = [] // Lightweight arterial network for global GPS minimap

for (const el of roadMap.values()) {
  const points = el.geometry.map((g) => latLngToLocal(g.lat, g.lon))
  const highway = el.tags?.highway || 'residential'
  const name = el.tags?.name || el.tags?.ref || ''
  const width = getRoadWidth(highway)

  const roadObj = { id: el.id, name, highway, width, points }
  processedRoads.push(roadObj)

  if (['motorway', 'trunk', 'primary', 'secondary', 'tertiary'].includes(highway)) {
    majorMapRoads.push({ name, highway, points })
  }

  // Bucket every road segment into 100m cells for fast road-overlap checking
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i]
    const b = points[i + 1]
    const cx = Math.floor((a.x + b.x) / 2 / 100)
    const cz = Math.floor((a.z + b.z) / 2 / 100)
    const key = `${cx},${cz}`
    if (!roadSpatialBuckets.has(key)) roadSpatialBuckets.set(key, [])
    roadSpatialBuckets.get(key).push({ ax: a.x, az: a.z, bx: b.x, bz: b.z, halfW: width * 0.52 })
  }
}

function pointToSegmentDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax
  const dz = bz - az
  const lenSq = dx * dx + dz * dz
  if (lenSq === 0) return Math.hypot(px - ax, pz - az)
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / lenSq))
  return Math.hypot(px - (ax + t * dx), pz - (az + t * dz))
}

function overlapsAnyRoad(cx, cz) {
  const bx = Math.floor(cx / 100)
  const bz = Math.floor(cz / 100)
  for (let ox = -1; ox <= 1; ox++) {
    for (let oz = -1; oz <= 1; oz++) {
      const segs = roadSpatialBuckets.get(`${bx + ox},${bz + oz}`)
      if (!segs) continue
      for (const s of segs) {
        if (pointToSegmentDist(cx, cz, s.ax, s.az, s.bx, s.bz) < s.halfW) {
          return true
        }
      }
    }
  }
  return false
}

// Compute Minimum Oriented Bounding Box (OBB) so angled buildings align cleanly to streets
function computeOrientedBox(points) {
  let bestArea = Infinity
  let bestBox = null

  for (let i = 0; i < points.length - 1; i++) {
    const dx = points[i + 1].x - points[i].x
    const dz = points[i + 1].z - points[i].z
    const len = Math.hypot(dx, dz)
    if (len < 1) continue
    const ux = dx / len
    const uz = dz / len
    const vx = -uz
    const vz = ux

    let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity
    for (const p of points) {
      const u = p.x * ux + p.z * uz
      const v = p.x * vx + p.z * vz
      if (u < minU) minU = u
      if (u > maxU) maxU = u
      if (v < minV) minV = v
      if (v > maxV) maxV = v
    }

    const w = maxU - minU
    const d = maxV - minV
    const area = w * d
    if (area < bestArea) {
      bestArea = area
      const midU = (minU + maxU) / 2
      const midV = (minV + maxV) / 2
      bestBox = {
        cx: midU * ux + midV * vx,
        cz: midU * uz + midV * vz,
        w: Math.max(4, w),
        d: Math.max(4, d),
        yaw: Math.atan2(ux, uz),
      }
    }
  }
  return bestBox
}

// Organize Roads, Buildings & Named Landmarks into 500m x 500m Spatial Tiles
const tiles = new Map()
const landmarks = []
let skippedRoadOverlaps = 0

const getTile = (tx, tz) => {
  const key = `${tx}_${tz}`
  if (!tiles.has(key)) {
    tiles.set(key, { tx, tz, roads: [], buildings: [] })
  }
  return tiles.get(key)
}

for (const r of processedRoads) {
  const mid = r.points[Math.floor(r.points.length / 2)]
  const tx = Math.floor(mid.x / TILE_SIZE)
  const tz = Math.floor(mid.z / TILE_SIZE)
  getTile(tx, tz).roads.push(r)
}

for (const el of buildingMap.values()) {
  const pts = el.geometry.map((g) => latLngToLocal(g.lat, g.lon))
  const obb = computeOrientedBox(pts)
  if (!obb || obb.w > 160 || obb.d > 160) continue

  // Prevent buildings from sitting on top of roads
  if (overlapsAnyRoad(obb.cx, obb.cz)) {
    skippedRoadOverlaps++
    continue
  }

  const levels = parseInt(el.tags?.['building:levels'] || '0', 10)
  const heightTag = parseFloat(el.tags?.height || '0')
  const h =
    heightTag > 3
      ? Math.min(180, heightTag)
      : levels > 0
      ? Math.min(160, levels * 3.5)
      : 7 + (el.id % 6) * 2.2

  const name = el.tags?.name || el.tags?.['addr:housename'] || ''
  const bldObj = {
    id: el.id,
    name,
    cx: Math.round(obb.cx * 10) / 10,
    cz: Math.round(obb.cz * 10) / 10,
    w: Math.round(obb.w * 10) / 10,
    d: Math.round(obb.d * 10) / 10,
    h: Math.round(h * 10) / 10,
    yaw: Math.round(obb.yaw * 1000) / 1000,
    points: pts, // Exact polygon for high-detail landmark extrusion
  }

  const tx = Math.floor(obb.cx / TILE_SIZE)
  const tz = Math.floor(obb.cz / TILE_SIZE)
  getTile(tx, tz).buildings.push(bldObj)

  if (name) {
    landmarks.push({ name, x: bldObj.cx, z: bldObj.cz, h: bldObj.h, tx, tz })
  }
}

// Write Out Tiles & Global Manifest
const outDir = path.join(process.cwd(), 'public', 'tiles', 'nairobi')
fs.mkdirSync(outDir, { recursive: true })

const tileKeys = []
for (const [key, tileData] of tiles.entries()) {
  tileKeys.push(key)
  fs.writeFileSync(path.join(outDir, `${key}.json`), JSON.stringify(tileData))
}

const manifest = {
  city: 'nairobi',
  originLat: ORIGIN_LAT,
  originLng: ORIGIN_LNG,
  tileSize: TILE_SIZE,
  tileKeys,
  landmarks,
  majorRoads: majorMapRoads,
}

fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest))
console.log(`\nBake Complete!`)
console.log(`Tiles saved: ${tileKeys.length} in public/tiles/nairobi/`)
console.log(`Named Landmarks: ${landmarks.length} | Prevented Road Overlaps: ${skippedRoadOverlaps}`)