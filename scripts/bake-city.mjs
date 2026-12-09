// scripts/bake-city.mjs
import fs from 'fs'
import path from 'path'

const centerLat = -1.263
const centerLng = 36.808
const bounds = { minLat: -1.28, maxLat: -1.245, minLng: 36.785, maxLng: 36.83 }

function latLngToLocal(lat, lng) {
  const metersPerDegLat = 110540
  const metersPerDegLng = 111320 * Math.cos((centerLat * Math.PI) / 180)
  return {
    x: (lng - centerLng) * metersPerDegLng,
    z: -(lat - centerLat) * metersPerDegLat,
  }
}

const endpoints = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
]

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function fetchOverpass(query, label) {
  for (let attempt = 1; attempt <= 2; attempt++) {
    for (const endpoint of endpoints) {
      try {
        console.log(`[Attempt ${attempt}] Fetching ${label} from ${endpoint}...`)
        const res = await fetch(endpoint, {
          method: 'POST',
          body: 'data=' + encodeURIComponent(query),
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
            'User-Agent': 'Westlands3DDriveSim/1.0 (local-dev-city-baker; contact: dev@localhost)',
            Accept: 'application/json',
          },
        })

        const text = await res.text()
        if (!res.ok) {
          console.log(`  -> HTTP ${res.status}: ${text.slice(0, 160).replace(/\s+/g, ' ')}`)
          await sleep(1500)
          continue
        }

        let json
        try {
          json = JSON.parse(text)
        } catch {
          console.log(`  -> Non-JSON response: ${text.slice(0, 160).replace(/\s+/g, ' ')}`)
          await sleep(1500)
          continue
        }

        if (!Array.isArray(json.elements) || json.elements.length === 0) {
          console.log(`  -> Empty elements (remark: ${json.remark || 'none'})`)
          await sleep(1500)
          continue
        }

        console.log(`  -> Success! Got ${json.elements.length} elements`)
        return json
      } catch (e) {
        console.log(`  -> Network error on ${endpoint}: ${e.message}`)
        await sleep(1500)
      }
    }
  }
  throw new Error(`All Overpass mirrors failed for ${label}`)
}

const bbox = `${bounds.minLat},${bounds.minLng},${bounds.maxLat},${bounds.maxLng}`

const roadQuery = `
[out:json][timeout:90][bbox:${bbox}];
way["highway"~"^(motorway|motorway_link|trunk|trunk_link|primary|primary_link|secondary|secondary_link|tertiary|tertiary_link|unclassified|residential|service)$"];
out geom;
`

const buildingQuery = `
[out:json][timeout:90][bbox:${bbox}];
way["building"];
out geom;
`

const roadData = await fetchOverpass(roadQuery, 'roads')
// Pause 2s between queries so mirrors don't rate-limit back-to-back heavy requests
await sleep(2000)
const buildingData = await fetchOverpass(buildingQuery, 'buildings')

const roads = []
const buildings = []

for (const el of roadData.elements) {
  if (el.type !== 'way' || !el.geometry || el.geometry.length < 2) continue
  const points = el.geometry.map((g) => latLngToLocal(g.lat, g.lon))
  let len = 0
  for (let i = 0; i < points.length - 1; i++) {
    len += Math.hypot(points[i + 1].x - points[i].x, points[i + 1].z - points[i].z)
  }
  if (len < 15) continue
  roads.push({
    id: el.id,
    name: el.tags?.name || '',
    highway: el.tags?.highway,
    points,
  })
}

for (const el of buildingData.elements) {
  if (el.type !== 'way' || !el.geometry || el.geometry.length < 3) continue
  const points = el.geometry.map((g) => latLngToLocal(g.lat, g.lon))
  let minX = Infinity,
    maxX = -Infinity,
    minZ = Infinity,
    maxZ = -Infinity
  for (const p of points) {
    minX = Math.min(minX, p.x)
    maxX = Math.max(maxX, p.x)
    minZ = Math.min(minZ, p.z)
    maxZ = Math.max(maxZ, p.z)
  }
  const w = Math.max(6, maxX - minX)
  const d = Math.max(6, maxZ - minZ)
  if (w > 120 || d > 120) continue
  const levels = parseInt(el.tags?.['building:levels'] || '3', 10)
  const h = Math.min(65, Math.max(7, (Number.isNaN(levels) ? 3 : levels) * 3.4))
  buildings.push({
    id: el.id,
    name: el.tags?.name || '',
    center: { x: (minX + maxX) / 2, z: (minZ + maxZ) / 2 },
    w,
    d,
    h,
    points,
  })
}

const out = { city: 'westlands', centerLat, centerLng, roads, buildings }
const outDir = path.join(process.cwd(), 'public', 'tiles')
fs.mkdirSync(outDir, { recursive: true })
fs.writeFileSync(path.join(outDir, 'westlands.json'), JSON.stringify(out))
console.log('Saved public/tiles/westlands.json')
console.log('Roads:', roads.length, 'Buildings:', buildings.length)