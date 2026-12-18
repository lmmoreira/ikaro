import { assignUnits, haveDisjointCandidates } from './resource-assignment-matching';

function assigned(result: ReturnType<typeof assignUnits>): Record<string, string> {
  if (!result.assigned)
    throw new Error(`expected an assignment, unit ${result.failedUnitKey} failed`);
  return Object.fromEntries(result.byUnitKey);
}

describe('assignUnits', () => {
  it('gives every unit its first choice when no candidate is shared', () => {
    const result = assignUnits([
      { key: 'kit', candidateIds: ['k2', 'k1'] },
      { key: 'camera', candidateIds: ['c1'] },
    ]);

    expect(assigned(result)).toEqual({ kit: 'k2', camera: 'c1' });
  });

  it('never gives one resource to two units of overlapping pools', () => {
    const result = assignUnits([
      { key: 'a', candidateIds: ['x', 'y', 'z'] },
      { key: 'b', candidateIds: ['x', 'y', 'z'] },
      { key: 'c', candidateIds: ['x', 'y', 'z'] },
    ]);

    expect(new Set(Object.values(assigned(result))).size).toBe(3);
  });

  it('keeps the earlier unit on its first choice when the later one has an alternative', () => {
    const result = assignUnits([
      { key: 'first', candidateIds: ['a', 'b'] },
      { key: 'second', candidateIds: ['a', 'b'] },
    ]);

    expect(assigned(result)).toEqual({ first: 'a', second: 'b' });
  });

  it('re-routes an earlier unit when the later one has no other choice (the greedy trap)', () => {
    const result = assignUnits([
      { key: 'x', candidateIds: ['a', 'b'] },
      { key: 'y', candidateIds: ['a'] },
    ]);

    expect(assigned(result)).toEqual({ x: 'b', y: 'a' });
  });

  it('reports the unit that cannot be served when the pools are too small', () => {
    const result = assignUnits([
      { key: 'x', candidateIds: ['a'] },
      { key: 'y', candidateIds: ['a'] },
    ]);

    expect(result).toEqual({ assigned: false, failedUnitKey: 'y' });
  });

  it('does not move a unit pinned to a single resource', () => {
    const result = assignUnits([
      { key: 'pinned', candidateIds: ['a'] },
      { key: 'auto', candidateIds: ['a', 'b'] },
    ]);

    expect(assigned(result)).toEqual({ pinned: 'a', auto: 'b' });
  });

  it('serves the units of a quantity-2 requirement and an overlapping one from a pool of three', () => {
    const result = assignUnits([
      { key: 'pool#0', candidateIds: ['a', 'b', 'c'] },
      { key: 'pool#1', candidateIds: ['a', 'b', 'c'] },
      { key: 'any', candidateIds: ['a', 'b', 'c'] },
    ]);

    expect(new Set(Object.values(assigned(result))).size).toBe(3);
  });

  it('solves 8 requirements over 200 shared candidates', () => {
    const candidates = Array.from({ length: 200 }, (_, index) => `r${index}`);
    const units = Array.from({ length: 8 }, (_, index) => ({
      key: `u${index}`,
      candidateIds: index % 2 === 0 ? candidates : [...candidates].reverse(),
    }));

    const result = assigned(assignUnits(units));

    expect(new Set(Object.values(result)).size).toBe(8);
  });

  it('assigns nothing for no units', () => {
    expect(assigned(assignUnits([]))).toEqual({});
  });
});

describe('haveDisjointCandidates', () => {
  it('is true when no resource appears in two groups', () => {
    expect(haveDisjointCandidates([['a', 'b'], ['c']])).toBe(true);
  });

  it('is false when a resource appears in two groups', () => {
    expect(
      haveDisjointCandidates([
        ['a', 'b'],
        ['b', 'c'],
      ]),
    ).toBe(false);
  });

  it('ignores a repeated id inside one group', () => {
    expect(haveDisjointCandidates([['a', 'a'], ['b']])).toBe(true);
  });
});
