import type { CaptureLocation, Outlet } from '../types/domain';
import { distanceMeters, offsetPoint } from '../utils/geo';

/**
 * SIMULATED location. Returns the outlet's coordinates plus random jitter; roughly 1 in 8
 * captures lands outside the geofence so that state can be seen.
 *
 * Later this becomes real GPS (navigator.geolocation / expo-location) and the geofence decision
 * moves to the server — a client can always lie about its position.
 */
export const locationService = {
  async getCaptureLocation(outlet: Outlet): Promise<CaptureLocation> {
    const outside = Math.random() < 0.125;
    const meters = outside
      ? outlet.geofenceRadiusM + 40 + Math.random() * 300
      : Math.random() * outlet.geofenceRadiusM * 0.6;
    const gps = offsetPoint(outlet.location, meters, Math.random() * 360);
    const distance = distanceMeters(gps, outlet.location);
    return {
      gps,
      accuracyM: Math.round(8 + Math.random() * 20),
      distanceFromOutletM: distance,
      geofence: distance <= outlet.geofenceRadiusM ? 'INSIDE' : 'OUTSIDE',
      simulated: true,
    };
  },
};
