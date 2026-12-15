import type { Metadata } from 'next';
import { ToastProvider } from '@/components/ui/Toast';
import { AccessProvider } from '@/features/auth/AccessProvider';
import './globals.css';

export const metadata: Metadata = {
  title: 'SOP Compliance — Operations',
  description: 'SOP compliance for Owners, Admins and Supervisors.',
};

/** Each area brings its own frame: /login is bare, role areas use RoleShell. */
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <AccessProvider>
          <ToastProvider>{children}</ToastProvider>
        </AccessProvider>
      </body>
    </html>
  );
}
