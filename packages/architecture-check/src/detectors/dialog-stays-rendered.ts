import { Node, SyntaxKind, type JsxOpeningLikeElement, type Project } from 'ts-morph';
import type { Finding, ScanResult } from '../model';
import { sourceLine } from '../project';

export const DIALOG_STAYS_RENDERED_RULE = 'dialog-stays-rendered';

// A Radix dialog plays its exit animation only while its component stays in the tree with `open`
// false. A dialog component in this codebase is named for what it is (`CancelSheet`,
// `ScheduleRemovalDialog`, `IntakeVersionModal`) or is the primitive itself (`Dialog`,
// `AlertDialog`), and it is controlled through an `open` prop.
const DIALOG_TAG = /^(Dialog|AlertDialog|\w*(Sheet|Dialog|Modal))$/;
const DIALOG_PART_TAG = /^(Alert)?Dialog\w+$/;
const OPEN_PROP = 'open';
const WEB_SOURCE = /\/apps\/web\/.+\.tsx$/;
const NOT_PRODUCTION = /(\.spec\.tsx$|\.test\.tsx$|\.stories\.tsx$|\/e2e\/|\/design-system\/)/;
const ABSENT_BRANCH = new Set([SyntaxKind.NullKeyword, SyntaxKind.FalseKeyword]);

const FIX =
  'Render the dialog always and drive it with `open`; a dialog that is not rendered cannot play its exit (docs/ENGINEERING_RULES_FRONTEND.md § A dialog plays its exit only while its component stays rendered).';

/**
 * A dialog is never mounted only while its state is set (CLAUDE.md §7 trap list, TD78 Story 12). Three
 * shapes cut its exit animation and are visible in the source:
 *
 * 1. a dialog element is mounted only while the value that opens it holds: it sits in the right
 *    operand of `&&`, or in a branch of a ternary whose other branch is `null` or `false`, and its
 *    `open` is a bare `open`, `true` or built from an identifier the condition reads
 *    (`{target && <RemoveDialog open />}`). A condition on other state, such as a capability gate, is
 *    a different shape and not flagged;
 * 2. a dialog element's `key` reads every value its `open` reads, or is `open` itself (the key changes
 *    when the dialog closes, so a new, closed instance replaces the leaving one);
 * 3. a component that renders a dialog returns `null` when `!open`.
 *
 * What it cannot see, and a spec with the real dialog and a held exit covers instead
 * (`docs/ENGINEERING_RULES_TESTING.md` § A test of a dialog's exit): a parent whose early return, view
 * switch or tree position moves the dialog elsewhere. A dialog opened through another prop name than
 * `open` is out of reach too.
 *
 * `scannedTargets` counts the dialog elements that take `open` and the `!open` guards examined.
 */
export function checkDialogStaysRendered(web: Project): ScanResult {
  const findings: Finding[] = [];
  let scannedTargets = 0;

  for (const sourceFile of web.getSourceFiles()) {
    const path = sourceFile.getFilePath();
    if (!WEB_SOURCE.test(path) || NOT_PRODUCTION.test(path)) continue;

    for (const element of dialogElementsWithOpen(sourceFile)) {
      scannedTargets++;
      const problem = mountProblem(element) ?? keyProblem(element);
      if (problem) {
        findings.push(finding(path, sourceLine(sourceFile, element.getStart()), problem));
      }
    }

    for (const guard of sourceFile.getDescendantsOfKind(SyntaxKind.IfStatement)) {
      if (!returnsNullWhenNotOpen(guard)) continue;
      scannedTargets++;
      if (!rendersDialog(guard)) continue;
      findings.push(
        finding(
          path,
          sourceLine(sourceFile, guard.getStart()),
          'The component returns null when `!open`, so its dialog is not rendered while closed.',
        ),
      );
    }
  }

  return { rule: DIALOG_STAYS_RENDERED_RULE, scannedTargets, findings };
}

function finding(file: string, line: number, problem: string): Finding {
  return { rule: DIALOG_STAYS_RENDERED_RULE, file, line, message: `${problem} ${FIX}` };
}

function dialogElementsWithOpen(
  sourceFile: ReturnType<Project['getSourceFileOrThrow']>,
): JsxOpeningLikeElement[] {
  const elements = [
    ...sourceFile.getDescendantsOfKind(SyntaxKind.JsxSelfClosingElement),
    ...sourceFile.getDescendantsOfKind(SyntaxKind.JsxOpeningElement),
  ];
  return elements.filter(
    (element) =>
      DIALOG_TAG.test(element.getTagNameNode().getText()) && hasAttribute(element, OPEN_PROP),
  );
}

function hasAttribute(element: JsxOpeningLikeElement, name: string): boolean {
  return element
    .getAttributes()
    .some(
      (attribute) => Node.isJsxAttribute(attribute) && attribute.getNameNode().getText() === name,
    );
}

function mountProblem(element: JsxOpeningLikeElement): string | undefined {
  const tag = element.getTagNameNode().getText();
  const open = openValue(element);
  let child: Node = element;
  let node: Node | undefined = element.getParent();
  for (; node; node = node.getParent()) {
    if (Node.isFunctionLikeDeclaration(node) || Node.isSourceFile(node)) return undefined;
    if (Node.isBinaryExpression(node)) {
      const isAnd = node.getOperatorToken().getKind() === SyntaxKind.AmpersandAmpersandToken;
      if (isAnd && node.getRight() === child && openFollowsCondition(open, node.getLeft())) {
        return `<${tag} open> is mounted only while \`${node.getLeft().getText()}\` holds, the value that also opens it.`;
      }
    }
    if (Node.isConditionalExpression(node) && node.getCondition() !== child) {
      const other = node.getWhenTrue() === child ? node.getWhenFalse() : node.getWhenTrue();
      const condition = node.getCondition();
      if (ABSENT_BRANCH.has(unwrap(other).getKind()) && openFollowsCondition(open, condition)) {
        return `<${tag} open> is mounted only in one branch of a ternary on \`${condition.getText()}\`, the value that also opens it.`;
      }
    }
    child = node;
  }
  return undefined;
}

// The dialog's `open` is the thing the condition already decides when it is a bare `open`, a literal
// `true`, or built only from values the condition reads: the same access path or one beneath it
// (`{sheet && <Sheet open={sheet.kind === 'x'} />}`). A different property of the same object
// (`{nav.hasSheet && <MoreSheet open={nav.sheetOpen} />}`, a capability gate that does not change while
// the dialog is up) is a different shape and not flagged.
type AccessPath = readonly string[];
type OpenValue =
  { readonly alwaysOn: true } | { readonly alwaysOn: false; readonly paths: AccessPath[] };

function openValue(element: JsxOpeningLikeElement): OpenValue {
  const attribute = element
    .getAttributes()
    .find(
      (candidate) =>
        Node.isJsxAttribute(candidate) && candidate.getNameNode().getText() === OPEN_PROP,
    );
  if (!attribute || !Node.isJsxAttribute(attribute)) return { alwaysOn: false, paths: [] };
  const initializer = attribute.getInitializer();
  if (!initializer) return { alwaysOn: true };
  const expression = Node.isJsxExpression(initializer) ? initializer.getExpression() : undefined;
  if (expression?.getKind() === SyntaxKind.TrueKeyword) return { alwaysOn: true };
  return { alwaysOn: false, paths: accessPaths(expression) };
}

function openFollowsCondition(open: OpenValue, condition: Node): boolean {
  if (open.alwaysOn) return true;
  return dependsOnlyOn(open.paths, accessPaths(condition));
}

// `open` is decided by the condition only when every value it reads is one the condition reads: with
// another input (`open={selectedId === item.id}` under `item &&`, `open={ready && isOpen}` under
// `ready &&`) the dialog can close while the mount condition stays true, which is a valid dialog.
function dependsOnlyOn(values: AccessPath[], inputs: AccessPath[]): boolean {
  return values.length > 0 && values.every((value) => pathsRelated([value], inputs));
}

// Two values are the same state when one path is the other or sits beneath it: `sheet` and
// `sheet.kind`, never `nav.hasSheet` and `nav.sheetOpen`.
function pathsRelated(left: AccessPath[], right: AccessPath[]): boolean {
  return left.some((a) =>
    right.some((b) => {
      const shared = Math.min(a.length, b.length);
      return a.slice(0, shared).join('.') === b.slice(0, shared).join('.');
    }),
  );
}

// The values an expression reads, as access paths: `a.b?.c` is `a.b.c`, a bare `x` is `x`. A member
// name alone (`c` in `a.b.c`) is not a value, and a path is taken whole, never as its parts.
function accessPaths(node: Node | undefined): AccessPath[] {
  if (!node) return [];
  const candidates = [node, ...node.getDescendants()];
  const paths: AccessPath[] = [];
  for (const candidate of candidates) {
    const parent = candidate.getParent();
    const isCallee = Node.isCallExpression(parent) && parent.getExpression() === candidate;
    if (Node.isPropertyAccessExpression(candidate)) {
      const continues =
        Node.isPropertyAccessExpression(parent) && parent.getExpression() === candidate;
      const segments = candidate.getText().replace(/\?\./g, '.').split('.');
      // `x.items.filter(...)` reads `x.items`: the method name is not a value.
      if (!continues) paths.push(isCallee ? segments.slice(0, -1) : segments);
    } else if (Node.isIdentifier(candidate)) {
      const isMember =
        Node.isPropertyAccessExpression(parent) && parent.getNameNode() === candidate;
      const isRoot =
        Node.isPropertyAccessExpression(parent) && parent.getExpression() === candidate;
      // `Boolean(x)` and `String(x)` read `x`, not a value called `Boolean`.
      if (!isMember && !isRoot && !isCallee) paths.push([candidate.getText()]);
    }
  }
  return paths;
}

function unwrap(node: Node): Node {
  return Node.isParenthesizedExpression(node) ? unwrap(node.getExpression()) : node;
}

function keyProblem(element: JsxOpeningLikeElement): string | undefined {
  const key = element
    .getAttributes()
    .find(
      (attribute) => Node.isJsxAttribute(attribute) && attribute.getNameNode().getText() === 'key',
    );
  if (!key || !Node.isJsxAttribute(key)) return undefined;
  const keyPaths = accessPaths(key.getInitializer());
  const open = openValue(element);
  // When the key reads every value `open` reads, it changes whenever `open` does, so closing swaps in
  // a new instance. Extra inputs in the key (`${item.id}-${sheetOpen}`) do not change that.
  const keyReadsOpen = !open.alwaysOn && dependsOnlyOn(open.paths, keyPaths);
  return keyReadsOpen || mentionsOpen(keyPaths)
    ? `The \`key\` of <${element.getTagNameNode().getText()}> is built from the value that opens it, so closing swaps in a new instance and cuts the exit; key it with the count of openings (\`useOpenGeneration\`) instead.`
    : undefined;
}

function mentionsOpen(paths: AccessPath[]): boolean {
  return paths.some((path) => path.length === 1 && path[0] === OPEN_PROP);
}

function returnsNullWhenNotOpen(guard: Node): boolean {
  if (!Node.isIfStatement(guard) || !isNotOpen(guard.getExpression())) return false;
  const then = guard.getThenStatement();
  const statement =
    Node.isBlock(then) && then.getStatements().length === 1 ? then.getStatements()[0] : then;
  return (
    Node.isReturnStatement(statement) &&
    statement.getExpression()?.getKind() === SyntaxKind.NullKeyword
  );
}

// `!open`, alone or as an operand of `||` (`if (!open || !target) return null`).
function isNotOpen(condition: Node): boolean {
  if (Node.isParenthesizedExpression(condition)) return isNotOpen(condition.getExpression());
  if (Node.isBinaryExpression(condition)) {
    const isOr = condition.getOperatorToken().getKind() === SyntaxKind.BarBarToken;
    return isOr && (isNotOpen(condition.getLeft()) || isNotOpen(condition.getRight()));
  }
  return (
    Node.isPrefixUnaryExpression(condition) &&
    condition.getOperatorToken() === SyntaxKind.ExclamationToken &&
    condition.getOperand().getText() === OPEN_PROP
  );
}

function rendersDialog(guard: Node): boolean {
  const owner = guard.getFirstAncestor((ancestor) => Node.isFunctionLikeDeclaration(ancestor));
  if (!owner) return false;
  const tags = [
    ...owner.getDescendantsOfKind(SyntaxKind.JsxSelfClosingElement),
    ...owner.getDescendantsOfKind(SyntaxKind.JsxOpeningElement),
  ].map((element) => element.getTagNameNode().getText());
  return tags.some((tag) => DIALOG_TAG.test(tag) || DIALOG_PART_TAG.test(tag));
}
