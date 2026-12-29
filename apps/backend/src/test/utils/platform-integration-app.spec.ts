import { createPlatformIntegrationApp } from './platform-integration-app';

describe('createPlatformIntegrationApp with real storage', () => {
  const original = process.env['NODE_OPTIONS'];

  afterEach(() => {
    if (original === undefined) delete process.env['NODE_OPTIONS'];
    else process.env['NODE_OPTIONS'] = original;
  });

  it('refuses to start without --experimental-vm-modules, before it touches the database', async () => {
    delete process.env['NODE_OPTIONS'];

    await expect(createPlatformIntegrationApp({ useRealStorage: true })).rejects.toThrow(
      /pnpm local:int backend/,
    );
  });
});
