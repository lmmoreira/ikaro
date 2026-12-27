import { describe, expect, it } from 'vitest';
import { hardCodedHex, inlineStyleViolations, scrubTokenReferences } from './inline-style-rule';

const violations = (style: string): string[] => inlineStyleViolations(`<p style="${style}">x</p>`);

describe('the inline style rule of the generated catalog HTML', () => {
  it('accepts a tenant token, with a fallback chain, on a colour property', () => {
    expect(violations('background-color: var(--ba-secondary);')).toEqual([]);
    expect(violations('color: var(--ba-secondary-text, var(--ba-text));')).toEqual([]);
    expect(violations('border-color: var(--ba-secondary-divider, rgba(17,24,39,0.12));')).toEqual(
      [],
    );
    expect(violations('color: var(--ba-primary,#1d4ed8);')).toEqual([]);
  });

  it('accepts a keyword, a length and a layout declaration', () => {
    expect(violations('color: transparent;')).toEqual([]);
    expect(
      violations('background-color: transparent; border: 1px solid var(--ba-divider);'),
    ).toEqual([]);
    expect(violations('padding: 2.5rem 1.5rem; text-align: center; opacity: 0.85;')).toEqual([]);
    expect(violations('font-weight: var(--ba-heading-weight, 700);')).toEqual([]);
  });

  it('holds radius and font family to a tenant token, and lets layout geometry be a length', () => {
    expect(
      violations('border-radius: var(--ba-radius); font-family: var(--ba-heading-font);'),
    ).toEqual([]);
    expect(violations('border-radius: var(--ba-btn-radius, var(--ba-radius));')).toEqual([]);
    expect(violations('width: 28px; height: 1.75rem; font-size: 13px; gap: 8px;')).toEqual([]);
    expect(violations('border-radius: 8px;')).not.toEqual([]);
    expect(violations('border-top-left-radius: 50%;')).not.toEqual([]);
    expect(violations('font-family: Georgia, serif;')).not.toEqual([]);
    expect(violations('border-radius: 0;')).toEqual([]);
  });

  it('rejects a hex, a colour function and a named colour (negative controls)', () => {
    expect(violations('color: #fff;')).not.toEqual([]);
    expect(violations('background-color: rgb(1, 2, 3);')).not.toEqual([]);
    expect(violations('border-color: red;')).not.toEqual([]);
    expect(violations('background: var(--ba-secondary) url(x.png) red;')).not.toEqual([]);
    expect(violations('box-shadow: 0 1px 2px rgba(0,0,0,0.2);')).not.toEqual([]);
  });

  it('rejects a dashboard token, also inside a fallback (negative control)', () => {
    expect(violations('color: var(--primary);')).not.toEqual([]);
    expect(violations('background-color: var(--ba-secondary, var(--muted));')).not.toEqual([]);
    expect(violations('font-family: var(--font-sans);')).not.toEqual([]);
  });

  it('rejects a mixed declaration list: one bad declaration fails the whole style', () => {
    expect(violations('color: var(--ba-text); background-color: #fff;')).toHaveLength(1);
  });

  it('accepts a border width keyword, never a border colour literal', () => {
    expect(violations('border: medium; background: transparent;')).toEqual([]);
    expect(violations('border: medium red;')).not.toEqual([]);
  });

  it('accepts the fixed feedback colours of the branded pages and nothing near them', () => {
    expect(violations('color: rgb(185, 28, 28); background-color: rgb(255, 255, 255);')).toEqual(
      [],
    );
    expect(violations('color: #b91c1c;')).toEqual([]);
    expect(
      violations('box-shadow: 0 0 0 1px rgb(31, 41, 55), 0 1px 3px rgba(0, 0, 0, 0.25);'),
    ).toEqual([]);
    expect(violations('color: rgb(185, 28, 29);')).not.toEqual([]);
    expect(violations('box-shadow: 0 1px 3px rgba(0, 0, 0, 0.25);')).not.toEqual([]);
    expect(violations('background-color: rgb(37, 211, 102);')).toEqual([]);
    expect(violations('background-color: rgba(255, 255, 255, 0.9);')).toEqual([]);
    expect(violations('border: 1px solid rgba(128, 128, 128, 0.25);')).toEqual([]);
    expect(violations('box-shadow: 0 1px 2px rgba(37, 99, 235, 0.18);')).toEqual([]);
    expect(violations('background-color: rgb(37, 211, 103);')).not.toEqual([]);
    expect(violations('border: 1px solid rgba(128, 128, 128, 0.3);')).not.toEqual([]);
    expect(hardCodedHex('<i data-x="#b91c1c"></i>')).toBeUndefined();
    expect(hardCodedHex('<i data-x="#b91c1d"></i>')).toBe('#b91c1d');
  });

  it('removes a balanced var(--ba-*) and reports a foreign var', () => {
    expect(scrubTokenReferences('a var(--ba-x, var(--ba-y, #fff)) b').text).toBe('a  b');
    expect(scrubTokenReferences('var(--ba-x, var(--muted))').foreignVars).toEqual(['var(--muted)']);
  });

  it('finds a hex outside a tenant fallback and ignores a field value', () => {
    expect(hardCodedHex('<i class="text-[var(--ba-primary,#1d4ed8)]"></i>')).toBeUndefined();
    expect(hardCodedHex('<input value="#2563eb" placeholder="#fff">')).toBeUndefined();
    expect(hardCodedHex('<i class="text-[#1d4ed8]"></i>')).toBe('#1d4ed8');
    expect(hardCodedHex('<p>#abc123</p>')).toBe('#abc123');
  });
});
