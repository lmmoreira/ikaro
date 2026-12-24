import { compositeOver, contrastRatio, parseColor, toHex } from './color';

describe('colour maths', () => {
  it('measures black on white at 21:1 and a colour on itself at 1:1', () => {
    expect(contrastRatio(parseColor('#000000'), parseColor('#ffffff'))).toBeCloseTo(21, 5);
    expect(
      contrastRatio(
        parseColor('oklch(54.6% 0.245 262.881)'),
        parseColor('oklch(54.6% 0.245 262.881)'),
      ),
    ).toBe(1);
  });

  it('matches the published ratio of the body text colour on white', () => {
    expect(contrastRatio(parseColor('#0f172a'), parseColor('#ffffff'))).toBeCloseTo(17.85, 1);
  });

  it('converts the Tailwind v4 oklch palette steps to the sRGB values Tailwind documents', () => {
    expect(toHex(parseColor('oklch(54.6% 0.245 262.881)'))).toBe('#155dfc');
    expect(toHex(parseColor('oklch(100% 0 0)'))).toBe('#ffffff');
    expect(toHex(parseColor('oklch(0% 0 0)'))).toBe('#000000');
  });

  it('reads the three-digit hex form', () => {
    expect(toHex(parseColor('#fff'))).toBe('#ffffff');
  });

  it('blends a translucent colour over its backdrop in encoded sRGB', () => {
    const fifth = compositeOver(parseColor('#000000'), 0.2, parseColor('#ffffff'));
    expect(toHex(fifth)).toBe('#cccccc');
  });

  it('refuses a colour form it cannot read instead of guessing', () => {
    expect(() => parseColor('rgb(1, 2, 3)')).toThrow(/Unsupported colour/);
  });
});
