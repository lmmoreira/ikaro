import { checkDialogStaysRendered } from '../index';
import { expectScannedTargets, expectZeroTargets, fixtureProject } from '../testing/fixtures';

const FILE = '/repo/apps/web/features/booking/components/Demo.tsx';

function scan(body: string, file = FILE) {
  return checkDialogStaysRendered(fixtureProject({ [file]: body }));
}

describe('checkDialogStaysRendered', () => {
  it('flags a dialog mounted only while the value that opens it holds', () => {
    const result = scan(`
      export function Demo({ target }: { target: string | null }) {
        return <div>{target && <RemoveDialog open target={target} />}</div>;
      }
    `);
    expectScannedTargets(result, 1);
    expect(result.findings).toEqual([
      expect.objectContaining({
        rule: 'dialog-stays-rendered',
        line: 3,
        message: expect.stringContaining('RemoveDialog'),
      }),
    ]);
  });

  it('flags the same shape when open is built from the condition or is a literal true', () => {
    const result = scan(`
      export function Demo({ sheet, extra }: { sheet: { kind: string } | null; extra: boolean }) {
        return (
          <>
            {sheet && <CancelSheet open={sheet.kind === 'cancel'} />}
            {extra && <Dialog open={true} />}
          </>
        );
      }
    `);
    expectScannedTargets(result, 2);
    expect(result.findings).toHaveLength(2);
  });

  it('flags a ternary whose other branch renders nothing', () => {
    const result = scan(`
      export function Demo({ target }: { target: string | null }) {
        return target ? <RemoveSheet open={!!target} /> : null;
      }
    `);
    expect(result.findings).toEqual([
      expect.objectContaining({ message: expect.stringContaining('ternary') }),
    ]);
  });

  it('flags a key built from the same value as open, whatever it is called', () => {
    const result = scan(`
      export function Demo({ ui, sheetOpen }: { ui: { openingSheetOpen: boolean }; sheetOpen: boolean }) {
        return (
          <>
            <ReasonSheet key={sheetOpen} open={sheetOpen} />
            <OtherSheet key={String(ui.openingSheetOpen)} open={ui.openingSheetOpen} />
          </>
        );
      }
    `);
    expectScannedTargets(result, 2);
    expect(result.findings).toHaveLength(2);
  });

  it('flags a key that reads open together with stable data', () => {
    const result = scan(`
      export function Demo({ item, sheetOpen }: { item: { id: string }; sheetOpen: boolean }) {
        return <ReasonSheet key={\`\${item.id}-\${sheetOpen}\`} open={sheetOpen} />;
      }
    `);
    expect(result.findings).toHaveLength(1);
  });

  it('does not flag a gate whose open also reads an input the gate does not (closing may leave the gate true)', () => {
    const result = scan(`
      export function Demo({ target, enabled }: Props) {
        return <>{target && <RemoveDialog open={!!target && enabled} />}</>;
      }
    `);
    expectScannedTargets(result, 1);
    expect(result.findings).toEqual([]);
  });

  it('does not flag a key built from other state than open', () => {
    const result = scan(`
      export function Demo({ sheet }: { sheet: { kind: string; nonce: number } | null }) {
        return <ReassignSheet key={\`reassign-\${sheet?.nonce}\`} open={sheet?.kind === 'reassign'} />;
      }
    `);
    expect(result.findings).toEqual([]);
  });

  it('flags a key that contains open, on any dialog element', () => {
    const result = scan(`
      export function Demo({ open }: { open: boolean }) {
        return <ReasonSheet key={\`reason-\${open}\`} open={open} />;
      }
    `);
    expect(result.findings).toEqual([
      expect.objectContaining({ message: expect.stringContaining('`key`') }),
    ]);
  });

  it('flags a component that returns null when !open and renders a dialog', () => {
    const result = scan(`
      export function Demo({ open }: { open: boolean }) {
        if (!open) return null;
        return <Dialog open={open}><DialogContent /></Dialog>;
      }
    `);
    expect(result.findings).toEqual([
      expect.objectContaining({ message: expect.stringContaining('returns null') }),
    ]);
  });

  it('flags the guard when !open is one operand of an ||', () => {
    const result = scan(`
      export function Demo({ open, target }: { open: boolean; target: string | null }) {
        if (!open || !target) return null;
        return <ScheduleRemovalDialog open={open} target={target} />;
      }
    `);
    expect(result.findings).toEqual([
      expect.objectContaining({ message: expect.stringContaining('returns null') }),
    ]);
  });

  it('does not flag a dialog that is always rendered and driven by open', () => {
    const result = scan(`
      export function Demo({ target }: { target: string | null }) {
        return <RemoveDialog open={target !== null} target={target} />;
      }
    `);
    expectScannedTargets(result, 1);
    expect(result.findings).toEqual([]);
  });

  it('does not flag a condition on other state than the one that opens the dialog', () => {
    const result = scan(`
      export function Demo({ nav }: { nav: { hasSheet: boolean } }) {
        const [sheetOpen, setSheetOpen] = useState(false);
        return <>{nav.hasSheet && <MoreSheet open={sheetOpen} onClose={() => setSheetOpen(false)} />}</>;
      }
    `);
    expectScannedTargets(result, 1);
    expect(result.findings).toEqual([]);
  });

  it('does not flag another property of the same object, but flags one beneath the condition', () => {
    const result = scan(`
      export function Demo({ nav, ui }: { nav: { hasSheet: boolean; sheetOpen: boolean }; ui: { sheet: { kind: string } | null } }) {
        return (
          <>
            {nav.hasSheet && <MoreSheet open={nav.sheetOpen} />}
            {ui.sheet && <CancelSheet open={ui.sheet.kind === 'cancel'} />}
          </>
        );
      }
    `);
    expectScannedTargets(result, 2);
    expect(result.findings).toEqual([
      expect.objectContaining({ message: expect.stringContaining('CancelSheet') }),
    ]);
  });

  it('does not flag a dialog whose open or key also reads state the mount condition does not', () => {
    const result = scan(`
      export function Demo({ item, selectedId, ready, isOpen, nav }: Props) {
        return (
          <>
            <EditDialog key={item.id} open={selectedId === item.id} />
            {ready && <EditSheet open={ready && isOpen} />}
            {Boolean(nav.hasSheet) && <MoreSheet open={Boolean(nav.sheetOpen)} />}
          </>
        );
      }
    `);
    expectScannedTargets(result, 3);
    expect(result.findings).toEqual([]);
  });

  it('flags a condition and a key that go through a call such as Boolean() or String()', () => {
    const result = scan(`
      export function Demo({ target, shown }: Props) {
        return (
          <>
            {Boolean(target) && <RemoveDialog open={!!target} />}
            <ReasonSheet key={String(shown)} open={Boolean(shown)} />
          </>
        );
      }
    `);
    expect(result.findings).toHaveLength(2);
  });

  it('does not flag the retained-value pattern, whose condition is not the open state', () => {
    const result = scan(`
      export function Demo({ sheet }: { sheet: { kind: string } | null }) {
        const shown = useRetainedValue(sheet);
        return shown ? <ReassignSheet open={sheet?.kind === 'reassign'} /> : null;
      }
    `);
    expectScannedTargets(result, 1);
    expect(result.findings).toEqual([]);
  });

  it('does not flag a null guard in a component that renders no dialog', () => {
    const result = scan(`
      export function Demo({ open }: { open: boolean }) {
        if (!open) return null;
        return <Panel />;
      }
    `);
    expect(result.findings).toEqual([]);
  });

  it('ignores specs, stories, e2e files, the catalog and files outside apps/web', () => {
    const body = `export const A = ({ t }: { t: string | null }) => <div>{t && <XDialog open />}</div>;`;
    for (const file of [
      '/repo/apps/web/features/x/Demo.spec.tsx',
      '/repo/apps/web/features/x/Demo.stories.tsx',
      '/repo/apps/web/e2e/Demo.tsx',
      '/repo/apps/web/design-system/catalog/Demo.tsx',
      '/repo/apps/bff/src/Demo.tsx',
    ]) {
      expectZeroTargets(scan(body, file));
    }
  });
});
