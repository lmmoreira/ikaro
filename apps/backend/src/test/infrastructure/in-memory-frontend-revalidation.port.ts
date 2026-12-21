import { IFrontendRevalidationPort } from '../../contexts/platform/application/ports/frontend-revalidation.port';

export class InMemoryFrontendRevalidationPort implements IFrontendRevalidationPort {
  readonly revalidatedSlugs: string[] = [];
  rejectWith: Error | null = null;

  async revalidate(slug: string): Promise<void> {
    if (this.rejectWith) {
      throw this.rejectWith;
    }
    this.revalidatedSlugs.push(slug);
  }

  /** Fails the next `n` strict calls (then succeeds), for a retry scenario; `revalidate` is unaffected. */
  failStrictTimes = 0;
  readonly strictRevalidatedSlugs: string[] = [];

  async revalidateOrThrow(slug: string): Promise<void> {
    if (this.failStrictTimes > 0) {
      this.failStrictTimes -= 1;
      throw new Error(`revalidation failed for ${slug}`);
    }
    this.strictRevalidatedSlugs.push(slug);
  }
}
