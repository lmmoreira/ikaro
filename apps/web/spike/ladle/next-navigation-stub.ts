export const usePathname = (): string => '/dashboard/resources';
export const useRouter = () => ({
  push() {},
  replace() {},
  back() {},
  prefetch() {},
  refresh() {},
});
export const useSearchParams = (): URLSearchParams => new URLSearchParams();
export const useParams = (): Record<string, string> => ({});
export const redirect = (): never => {
  throw new Error('redirect');
};
export const notFound = (): never => {
  throw new Error('notFound');
};
