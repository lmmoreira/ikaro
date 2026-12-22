// One titled block of a billing confirmation card ("Quando termina", "O que será apagado"), separated
// from the one above by a hairline. Shared by the cancel and the discard pages.
export function ConfirmBlock({
  title,
  children,
}: Readonly<{ title: string; children: React.ReactNode }>): React.JSX.Element {
  return (
    <section className="space-y-1.5 border-t border-gray-100 pt-4">
      <h3 className="text-[0.8125rem] font-semibold text-gray-900">{title}</h3>
      <div className="text-sm leading-6 text-gray-700">{children}</div>
    </section>
  );
}

// The `<strong>` of a rich translation of a confirmation page.
export function renderConfirmStrong(chunks: React.ReactNode): React.JSX.Element {
  return <strong className="font-semibold text-gray-900">{chunks}</strong>;
}
