import { HomeRedirect } from '@/features/auth/HomeRedirect';

/** `/` sends a signed-in user to their role's home page, otherwise to /login (ARCHITECTURE.md §3). */
export default function Page() {
  return <HomeRedirect />;
}
