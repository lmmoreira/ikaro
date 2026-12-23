import type { GlobalProvider } from '@ladle/react';
import '../app/globals.css';
import { Providers, makeClient } from '../spike/harness';
export const Provider: GlobalProvider = ({ children }) => (
  <Providers client={makeClient()}>{children}</Providers>
);
