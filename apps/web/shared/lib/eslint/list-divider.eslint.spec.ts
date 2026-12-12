import { resolve } from 'node:path';
import { Linter } from 'eslint';

const webRoot = resolve(__dirname, '../../..');
// Load the real flat config rather than copying its selectors, like secondary-surface.eslint.spec.ts.
// eslint-disable-next-line @typescript-eslint/no-require-imports -- load the real CommonJS flat config in this ESLint regression test
const productionConfig = require(resolve(webRoot, 'eslint.config.js')) as Linter.Config[];

const LIST_PATH = 'features/booking/components/dashboard/example/ExampleList.tsx';
const HOTSITE_PATH = 'shells/hotsite/components/Example.tsx';

describe('bare divider ban', () => {
  const eslint = new Linter({ configType: 'flat' });

  function dividerMessages(source: string, filePath: string) {
    return eslint
      .verify(source, productionConfig, filePath)
      .filter(
        (message) =>
          message.ruleId === 'no-restricted-syntax' &&
          message.message.includes('divide-y/divide-x with no colour'),
      );
  }

  describe('flags a divider that names no colour', () => {
    it.each([
      ['a className string', 'export const A = () => <div className="divide-y" />;'],
      ['a divide-x', 'export const A = () => <div className="flex divide-x" />;'],
      [
        'a divide-y-reverse is still bare',
        'export const A = () => <div className="divide-y divide-y-reverse" />;',
      ],
      ['a value inside cn()', "export const A = () => <div className={cn('divide-y', extra)} />;"],
      [
        'a conditional value',
        "export const A = ({ on }: { on: boolean }) => <div className={on ? 'divide-y' : ''} />;",
      ],
      ['a template literal', 'export const A = () => <div className={`divide-y`} />;'],
      ['a class among others', 'export const A = () => <ul className="mt-2 divide-y text-sm" />;'],
    ])('%s', (_name, source) => {
      for (const path of [LIST_PATH, HOTSITE_PATH]) {
        expect(dividerMessages(source, path)).toHaveLength(1);
      }
    });

    it('flags a folder the rule has never heard of (it fails closed)', () => {
      const messages = dividerMessages(
        'export const A = () => <div className="divide-y" />;',
        'features/staff/components/brand-new-folder/example.tsx',
      );

      expect(messages).toHaveLength(1);
    });
  });

  describe('NEGATIVE: leaves everything else alone', () => {
    it.each([
      ['a gap utility', 'export const A = () => <div className="flex gap-y-2 space-y-3" />;'],
      [
        'a border with a colour',
        'export const A = () => <div className="border-b border-border" />;',
      ],
      ['a word that only contains the class', 'export const A = () => <p>{"sub-divide-year"}</p>;'],
    ])('%s', (_name, source) => {
      expect(dividerMessages(source, LIST_PATH)).toHaveLength(0);
    });
  });
});
