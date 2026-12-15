import type { Outlet } from '../types/domain';

// Subset of the group's 20 outlets — the ones the demo worker accounts belong to.
// IDs match owner-dashboard/data/outlets.ts.
export const MOCK_OUTLETS: Outlet[] = [
  {
    id: 'out-01',
    name: 'Spice Route',
    area: 'Bandra West',
    city: 'Mumbai',
    address: '14 Hill Road, Bandra West, Mumbai 400050',
    location: { lat: 19.0544, lng: 72.8402 },
    geofenceRadiusM: 100,
  },
  {
    id: 'out-05',
    name: 'Tandoor Tales',
    area: 'Koramangala',
    city: 'Bengaluru',
    address: '80 Feet Road, Koramangala 4th Block, Bengaluru 560034',
    location: { lat: 12.9352, lng: 77.6245 },
    geofenceRadiusM: 100,
  },
  {
    id: 'out-09',
    name: 'Biryani Junction',
    area: 'Banjara Hills',
    city: 'Hyderabad',
    address: 'Road No. 12, Banjara Hills, Hyderabad 500034',
    location: { lat: 17.4126, lng: 78.4392 },
    geofenceRadiusM: 120,
  },
];
