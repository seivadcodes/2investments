// scripts/bake-city.mjs
import fs from 'fs'
import path from 'path'

const centerLat = -1.263
const centerLng = 36.808
const bounds = { minLat: -1.28, maxLat: -1.245, minLng: 36.785, maxLng: 36.83 }

function latLngToLocal(lat, lng) {
  const metersPerDegLat = 110540
  const metersPerDegLng = 111320 * Math.cos((centerLat * Math.PI) / 180)
  return { x: (lng - centerLng) * metersPerDegLng, z: -(lat - centerLat) * metersPerDegLat }
}

const query = `
[out:json][timeout:60];
(
  way["highway"~"^(primary|secondary|tertiary|unclassified|residential|service|trunk|motorway|motorway_link|primary_link|secondary_link|tertiary_link)$"](${bounds.minLat},${bounds.minLng},${bounds.maxLat},${bounds.maxLng});
  way["building"](${bounds.minLat},${bounds.minLng},${bounds.maxLat},${bounds.maxLng});
);
out geom;
`

console.log('Fetching Westlands from Overpass...')
const res = await fetch('https://overpass-api.de/api/interpreter', {
  method: 'POST',
  body: query,
  headers: { 'Content-Type': 'text/plain' },
})
if (!res.ok) throw new Error('Overpass failed: ' + res.status)
const data = await res.json()
console.log('Got elements:', data.elements.length)

const roads = []
const buildings = []

for (const el of data.elements) {
  if (el.type !== 'way' || !el.geometry || el.geometry.length < 2) continue
  if (el.tags?.highway) {
    const points = el.geometry.map(g => latLngToLocal(g.lat, g.lon))
    // Skip tiny fragments
    let len = 0
    for (let i = 0; i < points.length - 1; i++) len += Math.hypot(points[i+1].x - points[i].x, points[i+1].z - points[i].z)
    if (len < 15) continue
    roads.push({ id: el.id, name: el.tags.name || '', highway: el.tags.highway, points })
  }
  if (el.tags?.building) {
    const points = el.geometry.map(g => latLngToLocal(g.lat, g.lon))
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity
    for (const p of points) {
      minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x)
      minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z)
    }
    const w = Math.max(6, maxX - minX)
    const d = Math.max(6, maxZ - minZ)
    if (w > 80 || d > 80) continue
    const levels = parseInt(el.tags['building:levels'] || '3', 10)
    const h = Math.min(45, Math.max(7, levels * 3.2))
    buildings.push({
      id: el.id,
      center: { x: (minX + maxX) / 2, z: (minZ + maxZ) / 2 },
      w, d, h, points
    })
  }
}

const out = { city: 'westlands', centerLat, centerLng, roads, buildings }
const outDir = path.join(process.cwd(), 'public', 'tiles')
fs.mkdirSync(outDir, { recursive: true })
fs.writeFileSync(path.join(outDir, 'westlands.json'), JSON.stringify(out))
console.log('Saved public/tiles/westlands.json')
console.log('Roads:', roads.length, 'Buildings:', buildings.length)