// Colour maths for the contrast spec: the CSS colour forms globals.css uses (hex and oklch) to
// WCAG relative luminance. Channels are linear sRGB in 0..1; a value outside the sRGB gamut is
// clamped, which is what a browser's gamut mapping approximates for the near-neutral tokens here.
export type LinearRgb = readonly [number, number, number];

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
const OKLCH = /^oklch\(\s*([\d.]+)%\s+([\d.]+)\s+([\d.]+|none)\s*\)$/i;

function decode(channel: number): number {
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

function encode(channel: number): number {
  const value = Math.min(1, Math.max(0, channel));
  return value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055;
}

function parseHex(hex: string): LinearRgb {
  const digits =
    hex.length === 4 ? hex.slice(1).replaceAll(/./g, (digit) => digit + digit) : hex.slice(1);
  const channels = [0, 2, 4].map((start) =>
    decode(Number.parseInt(digits.slice(start, start + 2), 16) / 255),
  );
  return [channels[0], channels[1], channels[2]];
}

// Björn Ottosson's OKLab to linear sRGB matrices (https://bottosson.github.io/posts/oklab/).
function parseOklch(lightnessPercent: number, chroma: number, hueDegrees: number): LinearRgb {
  const hue = (hueDegrees * Math.PI) / 180;
  const lightness = lightnessPercent / 100;
  const a = chroma * Math.cos(hue);
  const b = chroma * Math.sin(hue);
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const clamp = (channel: number): number => Math.min(1, Math.max(0, channel));
  return [
    clamp(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    clamp(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    clamp(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
}

export function parseColor(value: string): LinearRgb {
  const text = value.trim();
  if (HEX.test(text)) return parseHex(text);
  const oklch = OKLCH.exec(text);
  if (oklch)
    return parseOklch(
      Number(oklch[1]),
      Number(oklch[2]),
      oklch[3] === 'none' ? 0 : Number(oklch[3]),
    );
  throw new Error(`Unsupported colour "${value}": the contrast spec reads hex and oklch only.`);
}

export function toHex(color: LinearRgb): string {
  return `#${color
    .map((channel) =>
      Math.round(encode(channel) * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
}

// A translucent colour over a backdrop, blended the way a browser does it (in encoded sRGB).
export function compositeOver(color: LinearRgb, alpha: number, backdrop: LinearRgb): LinearRgb {
  const mix = (index: number): number =>
    decode(encode(color[index]) * alpha + encode(backdrop[index]) * (1 - alpha));
  return [mix(0), mix(1), mix(2)];
}

export function relativeLuminance(color: LinearRgb): number {
  return 0.2126 * color[0] + 0.7152 * color[1] + 0.0722 * color[2];
}

// WCAG 2.x contrast ratio: https://www.w3.org/TR/WCAG22/#dfn-contrast-ratio
export function contrastRatio(first: LinearRgb, second: LinearRgb): number {
  const [lighter, darker] = [relativeLuminance(first), relativeLuminance(second)].sort(
    (x, y) => y - x,
  );
  return (lighter + 0.05) / (darker + 0.05);
}
