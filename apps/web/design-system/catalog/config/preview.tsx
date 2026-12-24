import { useMemo } from 'react';
import type { Decorator, Preview } from '@storybook/nextjs-vite';
import '../../../app/globals.css';
import { Providers, makeQueryClient } from '../../shells/harness';

// Every story renders with the providers a real screen has (pt-BR messages, formatting, tenant,
// query client), the same harness the shell generator uses.
function WithProviders({ children }: { readonly children: React.ReactNode }): React.JSX.Element {
  const client = useMemo(() => makeQueryClient(), []);
  return <Providers client={client}>{children}</Providers>;
}

const withProviders: Decorator = (Story) => (
  <WithProviders>
    <Story />
  </WithProviders>
);

const preview: Preview = {
  decorators: [withProviders],
  parameters: {
    nextjs: { appDirectory: true, navigation: { pathname: '/dashboard' } },
    viewport: {
      options: {
        mobile: { name: 'Mobile 390', styles: { width: '390px', height: '844px' }, type: 'mobile' },
        desktop: {
          name: 'Desktop 1280',
          styles: { width: '1280px', height: '800px' },
          type: 'desktop',
        },
      },
    },
  },
};

export default preview;
