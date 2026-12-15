import type { Outlet } from '@/types/domain';

/** How well an outlet tends to perform. Drives the mock generator only. */
export type PerformanceProfile = 'excellent' | 'good' | 'average' | 'poor' | 'critical';

export interface OutletSeed extends Outlet {
  profile: PerformanceProfile;
}

const o = (
  n: number,
  name: string,
  area: string,
  city: string,
  address: string,
  lat: number,
  lng: number,
  managerName: string,
  profile: PerformanceProfile,
): OutletSeed => ({
  id: `out-${String(n).padStart(2, '0')}`,
  name,
  area,
  city,
  address,
  location: { lat, lng },
  geofenceRadiusM: 100,
  managerName,
  profile,
});

export const OUTLET_SEEDS: OutletSeed[] = [
  o(1, 'Spice Route', 'Bandra West', 'Mumbai', '14 Hill Road, Bandra West, Mumbai 400050', 19.0544, 72.8402, 'Neha Kulkarni', 'excellent'),
  o(2, 'Spice Route', 'Powai', 'Mumbai', 'Hiranandani Gardens, Powai, Mumbai 400076', 19.1176, 72.906, 'Rohan Desai', 'good'),
  o(3, 'Spice Route', 'Andheri East', 'Mumbai', 'Chakala, Andheri East, Mumbai 400099', 19.1136, 72.8697, 'Farhan Shaikh', 'average'),
  o(4, 'Masala Mandi', 'Koregaon Park', 'Pune', 'Lane 6, Koregaon Park, Pune 411001', 18.5362, 73.894, 'Aditi Joshi', 'good'),
  o(5, 'Tandoor Tales', 'Koramangala', 'Bengaluru', '80 Feet Road, Koramangala 4th Block, Bengaluru 560034', 12.9352, 77.6245, 'Karthik Rao', 'excellent'),
  o(6, 'Tandoor Tales', 'Indiranagar', 'Bengaluru', '100 Feet Road, Indiranagar, Bengaluru 560038', 12.9784, 77.6408, 'Sneha Hegde', 'average'),
  o(7, 'Tandoor Tales', 'Whitefield', 'Bengaluru', 'ITPL Main Road, Whitefield, Bengaluru 560066', 12.9698, 77.75, 'Manoj Gowda', 'poor'),
  o(8, 'Dilli Darbar', 'Connaught Place', 'New Delhi', 'Block N, Connaught Place, New Delhi 110001', 28.6315, 77.2167, 'Ritu Malhotra', 'good'),
  o(9, 'Biryani Junction', 'Banjara Hills', 'Hyderabad', 'Road No. 12, Banjara Hills, Hyderabad 500034', 17.4126, 78.4392, 'Syed Ahmed', 'average'),
  o(10, 'Biryani Junction', 'Gachibowli', 'Hyderabad', 'DLF Cyber City, Gachibowli, Hyderabad 500032', 17.4401, 78.3489, 'Venkat Reddy', 'critical'),
  o(11, 'Dilli Darbar', 'Cyber Hub', 'Gurugram', 'DLF Cyber Hub, Sector 24, Gurugram 122002', 28.495, 77.0895, 'Gaurav Khanna', 'excellent'),
  o(12, 'Dilli Darbar', 'Sector 18', 'Noida', 'Atta Market, Sector 18, Noida 201301', 28.5708, 77.326, 'Pooja Saxena', 'poor'),
  o(13, 'Coastal Curry', 'T. Nagar', 'Chennai', 'Usman Road, T. Nagar, Chennai 600017', 13.0418, 80.2341, 'Lakshmi Iyer', 'good'),
  o(14, 'Coastal Curry', 'Velachery', 'Chennai', 'Velachery Main Road, Chennai 600042', 12.9815, 80.218, 'Senthil Kumar', 'average'),
  o(15, 'Masala Mandi', 'Navrangpura', 'Ahmedabad', 'CG Road, Navrangpura, Ahmedabad 380009', 23.0365, 72.5611, 'Hardik Patel', 'good'),
  o(16, 'Masala Mandi', 'Baner', 'Pune', 'Baner Road, Baner, Pune 411045', 18.559, 73.7868, 'Shruti Deshpande', 'excellent'),
  o(17, 'Spice Route', 'Park Street', 'Kolkata', '22 Park Street, Kolkata 700016', 22.553, 88.352, 'Arijit Bose', 'average'),
  o(18, 'Spice Route', 'Salt Lake', 'Kolkata', 'Sector V, Salt Lake, Kolkata 700091', 22.5867, 88.417, 'Debashish Ghosh', 'critical'),
  o(19, 'Coastal Curry', 'Jubilee Hills', 'Hyderabad', 'Road No. 36, Jubilee Hills, Hyderabad 500033', 17.4326, 78.4071, 'Kavya Menon', 'good'),
  o(20, 'Tandoor Tales', 'HSR Layout', 'Bengaluru', '27th Main, HSR Layout, Bengaluru 560102', 12.9116, 77.6474, 'Naveen Shetty', 'poor'),
];

export const PROFILE_RELIABILITY: Record<PerformanceProfile, number> = {
  excellent: 0.97,
  good: 0.9,
  average: 0.8,
  poor: 0.68,
  critical: 0.52,
};
