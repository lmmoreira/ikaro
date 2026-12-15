import { CallExpression, Node, SyntaxKind } from 'ts-morph';

function isFunctionBoundary(node: Node): boolean {
  return [
    SyntaxKind.ArrowFunction,
    SyntaxKind.FunctionDeclaration,
    SyntaxKind.FunctionExpression,
    SyntaxKind.MethodDeclaration,
    SyntaxKind.GetAccessor,
    SyntaxKind.SetAccessor,
    SyntaxKind.Constructor,
  ].includes(node.getKind());
}

// The two application-facing transaction openers: the raw manager, and the admitted runner every
// tenant data writer uses since M27-S03c (it opens the same transaction after taking P-W1).
const TRANSACTION_OPENER_TYPES = new Set(['ITransactionManager', 'ITenantAdmittedTransaction']);

function isTransactionOpenerType(expression: Node): boolean {
  const symbolName = expression.getType().getSymbol()?.getName();
  return symbolName !== undefined && TRANSACTION_OPENER_TYPES.has(symbolName);
}

// The raw manager only: what the tenant-write-admission detector flags outside its registry.
export function isRawTransactionManagerRun(call: CallExpression): boolean {
  const expression = call.getExpression();
  if (!Node.isPropertyAccessExpression(expression) || expression.getName() !== 'run') return false;
  return expression.getExpression().getType().getSymbol()?.getName() === 'ITransactionManager';
}

export function isTransactionRun(call: CallExpression): boolean {
  const expression = call.getExpression();
  if (!Node.isPropertyAccessExpression(expression) || expression.getName() !== 'run') return false;
  return isTransactionOpenerType(expression.getExpression());
}

function isAfterCommitCallback(node: Node): boolean {
  const parent = node.getParent();
  if (!Node.isCallExpression(parent)) return false;

  const expression = parent.getExpression();
  if (parent.getArguments()[0] !== node) return false;

  if (Node.isPropertyAccessExpression(expression)) {
    return (
      expression.getName() === 'scheduleAfterCommit' &&
      isTransactionOpenerType(expression.getExpression())
    );
  }

  if (!Node.isIdentifier(expression) || expression.getText() !== 'scheduleAfterCommit')
    return false;
  const symbol = expression.getSymbol()?.getAliasedSymbol() ?? expression.getSymbol();
  return Boolean(
    symbol
      ?.getDeclarations()
      .some((declaration) =>
        declaration
          .getSourceFile()
          .getFilePath()
          .endsWith('apps/backend/src/shared/infrastructure/transaction-context.ts'),
      ),
  );
}

export function isDirectlyInsideTransactionCallback(call: CallExpression): boolean {
  let current: Node | undefined = call.getParent();
  while (current) {
    if (Node.isCallExpression(current) && isTransactionRun(current)) {
      // The work callback is the last argument: `run(work)` on the manager, `run(tenantId, work)` on
      // the admitted runner.
      const callback = current.getArguments().at(-1);
      if (!callback) return false;
      let descendant: Node | undefined = call;
      while (descendant && descendant !== current) {
        if (
          descendant !== callback &&
          isFunctionBoundary(descendant) &&
          isAfterCommitCallback(descendant)
        ) {
          return false;
        }
        if (descendant === callback) return true;
        descendant = descendant.getParent();
      }
    }
    current = current.getParent();
  }
  return false;
}
