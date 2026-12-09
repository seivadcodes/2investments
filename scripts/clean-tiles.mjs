// scripts/clean-tiles.mjs
import fs from 'fs'
import path from 'path'

const tilesDir = path.join(process.cwd(), 'public', 'tiles', 'nairobi')
const manifestPath = path.join(tilesDir, 'manifest.json')
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))

const tileMap = new Map()
for (const key of manifest.tileKeys) {
  const filePath = path.join(tilesDir, `${key}.json`)
  if (fs.existsSync(filePath)) {
    tileMap.set(key, JSON.parse(fs.readFileSync(filePath, 'utf8')))
  }
}

function ptToSegDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax
  const dz = bz - az
  const l2 = dx * dx + dz * dz
  if (l2 === 0) return Math.hypot(px - ax, pz - az)
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2))
  return Math.hypot(px - (ax + t * dx), pz - (az + t * dz))
}

// 2D Line-Segment Intersection (catches long buildings bridging across a road!)
function segmentsIntersect(ax, az, bx, bz, cx, cz, dx, dz) {
  const ccw = (p1x, p1z, p2x, p2z, p3x, p3z) =>
    (p3z - p1z) * (p2x - p1x) > (p2z - p1z) * (p3x - p1x)
  return (
    ccw(ax, az, cx, cz, dx, dz) !== ccw(bx, bz, cx, cz, dx, dz) &&
    ccw(ax, az, bx, bz, cx, cz) !== ccw(ax, az, bx, bz, dx, dz)
  )
}

// Get the exact 4 world corners of the rendered 3D box (cx, cz, w, d, yaw)
function getBoxCorners(b) {
  const hw = b.w / 2
  const hd = b.d / 2
  const cos = Math.cos(b.yaw || 0)
  const sin = Math.sin(b.yaw || 0)
  const locals = [
    [-hw, -hd],
    [hw, -hd],
    [hw, hd],
    [-hw, hd],
  ]
  return locals.map(([lx, lz]) => ({
    x: b.cx + lx * cos - lz * sin,
    z: b.cz + lx * sin + lz * cos,
  }))
}

let removedTotal = 0

for (const [key, tile] of tileMap.entries()) {
  const neighborRoads = []
  for (let dx = -1; dx <= 1; dx++) {
    for (let dz = -1; dz <= 1; dz++) {
      const nt = tileMap.get(`${tile.tx + dx}_${tile.tz + dz}`)
      if (nt) neighborRoads.push(...nt.roads)
    }
  }

  const segs = []
  for (const r of neighborRoads) {
    // Full clearance: half road width + 1.1m sidewalk buffer
    const clearDist = (r.width || 7) * 0.5 + 1.1
    for (let i = 0; i < r.points.length - 1; i++) {
      segs.push({
        ax: r.points[i].x,
        az: r.points[i].z,
        bx: r.points[i + 1].x,
        bz: r.points[i + 1].z,
        clearDist,
      })
    }
  }

  const buildingOverlapsRoad = (b) => {
    const corners = getBoxCorners(b)
    // Sample center + 4 corners + 4 edge midpoints of the actual rendered box
    const samplePts = [{ x: b.cx, z: b.cz }, ...corners]
    for (let i = 0; i < 4; i++) {
      const c1 = corners[i]
      const c2 = corners[(i + 1) % 4]
      samplePts.push({ x: (c1.x + c2.x) / 2, z: (c1.z + c2.z) / 2 })
    }

    for (const s of segs) {
      // Quick broadphase skip
      const maxR = Math.max(b.w, b.d) + s.clearDist + 20
      if (
        Math.abs(b.cx - (s.ax + s.bx) / 2) > maxR + Math.abs(s.bx - s.ax) / 2 ||
        Math.abs(b.cz - (s.az + s.bz) / 2) > maxR + Math.abs(s.bz - s.az) / 2
      ) {
        continue
      }

      // 1. Any corner, midpoint, or center inside road + sidewalk buffer?
      for (const pt of samplePts) {
        if (ptToSegDist(pt.x, pt.z, s.ax, s.az, s.bx, s.bz) < s.clearDist) {
          return true
        }
      }

      // 2. Does the road centerline cut straight across any edge of the box?
      for (let i = 0; i < 4; i++) {
        const c1 = corners[i]
        const c2 = corners[(i + 1) % 4]
        if (segmentsIntersect(c1.x, c1.z, c2.x, c2.z, s.ax, s.az, s.bx, s.bz)) {
          return true
        }
      }
    }
    return false
  }

  const before = tile.buildings.length
  tile.buildings = tile.buildings.filter((b) => !buildingOverlapsRoad(b))
  removedTotal += before - tile.buildings.length

  fs.writeFileSync(path.join(tilesDir, `${key}.json`), JSON.stringify(tile))
}

console.log(`Done! Removed ${removedTotal} buildings overlapping or bridging roads across ${tileMap.size} tiles.`)