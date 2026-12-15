import type { ReactNode } from 'react';
import { RoleArea } from '@/features/workspace/RoleArea';

export default function Layout({ children }: { children: ReactNode }) {
  return <RoleArea role="SUPERVISOR">{children}</RoleArea>;
}
