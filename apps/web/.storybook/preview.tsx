import type { Preview } from '@storybook/nextjs-vite';
import '../app/globals.css';
import { Providers, makeClient } from '../spike/harness';

function WithProviders({ children }: { readonly children: React.ReactNode }): React.JSX.Element {
  return <Providers client={makeClient()}>{children}</Providers>;
}

const preview: Preview = {
  decorators: [
    (Story: React.ComponentType): React.JSX.Element => (
      <WithProviders>
        <Story />
      </WithProviders>
    ),
  ],
  parameters: { nextjs: { appDirectory: true, navigation: { pathname: '/dashboard/resources' } } },
};
export default preview;
