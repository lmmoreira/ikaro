import Link from 'next/link';
import { Button } from '@/shared/components/ui/button';

interface TopbarCreateButtonProps {
  readonly href: string;
  readonly label: string;
}

// The create action a section layout puts in the topbar. Below `lg` the floating button replaces it.
export function TopbarCreateButton({ href, label }: TopbarCreateButtonProps): React.JSX.Element {
  return (
    <Button asChild size="sm" className="hidden lg:inline-flex">
      <Link href={href}>+ {label}</Link>
    </Button>
  );
}
