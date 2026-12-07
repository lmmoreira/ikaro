// Replaces next/link in the Vitest environment.
// The real module is a Server/Client hybrid with router integration — unusable in jsdom.
import React from 'react';

type MockLinkProps = Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> & {
  href: string;
  children?: React.ReactNode;
  // The real Link calls it for a client navigation, after `onClick`, unless the click is modified;
  // calling `preventDefault` cancels the navigation.
  onNavigate?: (event: { preventDefault: () => void }) => void;
};

const MockLink = ({ href, children, className, onClick, onNavigate, ...rest }: MockLinkProps) =>
  React.createElement(
    'a',
    {
      href,
      className,
      ...rest,
      onClick: (event: React.MouseEvent<HTMLAnchorElement>) => {
        onClick?.(event);
        if (event.defaultPrevented || !onNavigate) return;
        const modified = event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
        if (modified) return;
        // The real Link always prevents the browser's own navigation and drives the router itself;
        // the mock lets the click proceed unless a handler cancelled it.
        onNavigate({ preventDefault: () => event.preventDefault() });
      },
    },
    children,
  );

MockLink.displayName = 'NextLinkMock';

export default MockLink;
