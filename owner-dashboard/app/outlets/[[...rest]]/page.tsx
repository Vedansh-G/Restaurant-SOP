import { redirect } from 'next/navigation';

/**
 * The v1 outlet pages moved under /owner in Phase 3. Old links (/outlets, /outlets/:id,
 * /outlets/:id/workers[/...]) land on the matching Owner page; the Owner guard still applies there.
 */
export default async function Page({ params }: { params: Promise<{ rest?: string[] }> }) {
  const { rest = [] } = await params;
  const [outletId, sub] = rest;
  if (!outletId) redirect('/owner/outlets');
  const id = encodeURIComponent(outletId);
  redirect(sub === 'workers' ? `/owner/outlets/${id}?tab=workers` : `/owner/outlets/${id}`);
}
