import { redirect } from 'next/navigation';

// The section has no page of its own: "Contas" is its first one.
export default function PlatformIndexPage(): never {
  redirect('/dashboard/platform/accounts');
}
