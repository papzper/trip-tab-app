// @googlemaps/js-api-loader v2 dropped the old `Loader` class in favour of a
// functional API: setOptions() configures the bootstrap once, importLibrary()
// lazy-loads each library and attaches its classes onto window.google.maps.
import { setOptions, importLibrary } from '@googlemaps/js-api-loader'

const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY

const looksReal = (v) => Boolean(v) && !/PASTE|XXXX|YOUR_KEY/i.test(v)
export const mapsConfigured = looksReal(apiKey)

if (mapsConfigured) setOptions({ key: apiKey, v: 'weekly' })

let loadPromise = null
// Resolves once the "maps" and "places" libraries are attached to window.google.maps.
export function loadGoogleMaps() {
  if (!mapsConfigured) return Promise.reject(new Error('Google Maps API key missing'))
  if (!loadPromise) loadPromise = Promise.all([importLibrary('maps'), importLibrary('places')])
  return loadPromise
}

// A small numbered, coloured circle to match a trip day's colour -- used as a
// google.maps.Marker icon so pins read the same way the old Leaflet divIcons did.
export function pinIcon(color, number) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28">
    <circle cx="14" cy="14" r="12" fill="${color}" stroke="#fff" stroke-width="2"/>
    <text x="14" y="18" text-anchor="middle" font-size="12" font-weight="700" font-family="sans-serif" fill="#fff">${number}</text>
  </svg>`
  return {
    url: 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(svg),
    scaledSize: new google.maps.Size(28, 28),
    anchor: new google.maps.Point(14, 14)
  }
}
