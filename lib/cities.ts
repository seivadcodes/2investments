// One config per city. Engine reads this, never hardcodes a city.

export interface CitySpawn {
  x: number
  z: number
  heading: number
}

export interface CityConfig {
  id: string
  name: string
  country: string
  trafficSide: 'left' | 'right'
  // Real world center, used for the bake and for lat/lng to meters
  centerLat: number
  centerLng: number
  // Bake bounds in real lat/lng
  bounds: {
    minLat: number
    maxLat: number
    minLng: number
    maxLng: number
  }
  // Where you start driving, in local meters
  spawn: CitySpawn
}

export const WESTLANDS: CityConfig = {
  id: 'westlands',
  name: 'Westlands',
  country: 'Kenya',
  trafficSide: 'left',
  centerLat: -1.263,
  centerLng: 36.808,
  bounds: {
    minLat: -1.28,
    maxLat: -1.245,
    minLng: 36.785,
    maxLng: 36.83,
  },
  spawn: {
    x: 0,
    z: -59.2,
    heading: Math.PI / 2,
  },
}

export const CITIES: Record<string, CityConfig> = {
  westlands: WESTLANDS,
}

// Convert real lat/lng to local meters, 0,0 is the city center
export function latLngToLocal(lat: number, lng: number, city: CityConfig) {
  const metersPerDegLat = 110540
  const metersPerDegLng = 111320 * Math.cos((city.centerLat * Math.PI) / 180)
  return {
    x: (lng - city.centerLng) * metersPerDegLng,
    z: -(lat - city.centerLat) * metersPerDegLat,
  }
}