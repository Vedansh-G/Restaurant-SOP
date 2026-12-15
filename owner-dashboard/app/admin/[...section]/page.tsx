import { notFound } from 'next/navigation';
import { findSection } from '@/config/navigation';
import { SectionPlaceholder } from '@/features/workspace/WorkspaceScreens';

/** Only sections in this role's navigation exist; anything else is a 404. */
export default async function Page({ params }: { params: Promise<{ section: string[] }> }) {
  const { section } = await params;
  const item = findSection('ADMIN', section);
  if (!item || !item.section || section.length > 1) notFound();
  return <SectionPlaceholder role="ADMIN" section={item.section} />;
}
