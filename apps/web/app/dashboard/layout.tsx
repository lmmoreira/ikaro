interface DashboardLayoutProps {
  readonly children: React.ReactNode;
}

// Passthrough — each section's own layout (e.g. bookings/, services/, settings/) provides its
// shell wrapper; login/ and suspended/ render without one.
export default function DashboardLayout({ children }: DashboardLayoutProps): React.JSX.Element {
  return <>{children}</>;
}
