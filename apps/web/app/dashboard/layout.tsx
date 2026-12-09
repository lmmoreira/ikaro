import { DismissedBannersProvider } from '@/features/billing/components/DismissedBannersProvider';

interface DashboardLayoutProps {
  readonly children: React.ReactNode;
}

// Each section's own layout (e.g. bookings/, services/, settings/) provides its shell wrapper;
// login/ and suspended/ render without one. What this layout holds is the one thing that has to
// outlive a change of section: the banners the manager hid (each section remounts its shell, so
// state inside the shell would come back on every section change).
export default function DashboardLayout({ children }: DashboardLayoutProps): React.JSX.Element {
  return <DismissedBannersProvider>{children}</DismissedBannersProvider>;
}
