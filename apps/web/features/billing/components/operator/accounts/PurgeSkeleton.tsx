export function PurgeSkeleton(): React.JSX.Element {
  return (
    <div
      aria-busy="true"
      data-testid="purge-skeleton"
      className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]"
    >
      <div className="h-72 animate-pulse rounded-lg bg-gray-100" />
      <div className="hidden h-32 animate-pulse rounded-lg bg-gray-100 lg:block" />
    </div>
  );
}
