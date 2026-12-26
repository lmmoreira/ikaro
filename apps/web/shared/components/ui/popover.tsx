'use client';

import * as React from 'react';
import * as PopoverPrimitive from '@radix-ui/react-popover';
import { cn } from '@/shared/utils/cn';

const Popover = PopoverPrimitive.Root;
const PopoverTrigger = PopoverPrimitive.Trigger;
const PopoverAnchor = PopoverPrimitive.Anchor;

// A popover content is a dialog: axe fails one with no accessible name. The type makes the name
// part of the contract: an `aria-label`, an `aria-labelledby`, or the `menu` role (a menu of links
// is named by its trigger).
type PopoverContentName =
  | { readonly 'aria-label': string }
  | { readonly 'aria-labelledby': string }
  | { readonly role: 'menu' };

type PopoverContentProps = React.ComponentPropsWithoutRef<typeof PopoverPrimitive.Content> &
  PopoverContentName & {
    readonly container?: HTMLElement | null;
  };

const PopoverContent = React.forwardRef<
  React.ComponentRef<typeof PopoverPrimitive.Content>,
  PopoverContentProps
>(({ className, align = 'center', sideOffset = 4, container, ...props }, ref) => (
  <PopoverPrimitive.Portal container={container ?? undefined}>
    <PopoverPrimitive.Content
      ref={ref}
      align={align}
      sideOffset={sideOffset}
      className={cn(
        'z-[70] rounded-md border border-border bg-popover p-4 text-popover-foreground shadow-lg outline-hidden',
        className,
      )}
      {...props}
    />
  </PopoverPrimitive.Portal>
));
PopoverContent.displayName = PopoverPrimitive.Content.displayName;

export { Popover, PopoverAnchor, PopoverContent, PopoverTrigger };
