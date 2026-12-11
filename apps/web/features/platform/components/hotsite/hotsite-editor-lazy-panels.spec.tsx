// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { OWNER_ONLY_HOTSITE_MODULE_TYPES } from '@ikaro/types';
import { MODULE_ORDER } from '@/features/platform/hotsite/default-layout';
import { HotsitePreview, MODULE_CONFIG_PANELS } from './hotsite-editor-lazy-panels';

describe('hotsite-editor-lazy-panels', () => {
  it('has a config panel entry for every module type in MODULE_ORDER', () => {
    for (const type of MODULE_ORDER) {
      expect(
        MODULE_CONFIG_PANELS[type],
        `missing MODULE_CONFIG_PANELS entry for ${type}`,
      ).toBeDefined();
    }
  });

  // The loop above follows MODULE_ORDER, which does not list the owner-only types: assert them too.
  it('has a config panel entry for every owner-only module type', () => {
    for (const type of OWNER_ONLY_HOTSITE_MODULE_TYPES) {
      expect(
        MODULE_CONFIG_PANELS[type],
        `missing MODULE_CONFIG_PANELS entry for ${type}`,
      ).toBeDefined();
    }
  });

  it('exports a lazy-loaded HotsitePreview', () => {
    expect(HotsitePreview).toBeDefined();
  });
});
