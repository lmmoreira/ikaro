import {
  RESOURCE_SELECTION_QUERY_MAX_ITEMS,
  encodeResourceSelectionsQuery,
  parseResourceSelectionsQuery,
} from './resource-selection-query';

const item = (n: number) => ({
  serviceId: `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  requirementId: `20000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  resourceId: `30000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
});

describe('resource selection query codec', () => {
  it('encodes <serviceId>:<requirementId>:<resourceId> items, comma-joined, in order', () => {
    const [a, b] = [item(1), item(2)];

    expect(encodeResourceSelectionsQuery([a, b])).toBe(
      `${a.serviceId}:${a.requirementId}:${a.resourceId},${b.serviceId}:${b.requirementId}:${b.resourceId}`,
    );
  });

  it('recovers every item it encoded, two same-service requirements included', () => {
    const picks = [item(1), { ...item(1), requirementId: item(2).requirementId }, item(3)];

    expect(parseResourceSelectionsQuery(encodeResourceSelectionsQuery(picks))).toEqual(picks);
  });

  it('accepts exactly the item cap and rejects one more', () => {
    const atCap = Array.from({ length: RESOURCE_SELECTION_QUERY_MAX_ITEMS }, (_, i) => item(i));

    expect(parseResourceSelectionsQuery(encodeResourceSelectionsQuery(atCap))).toHaveLength(
      RESOURCE_SELECTION_QUERY_MAX_ITEMS,
    );
    expect(
      parseResourceSelectionsQuery(encodeResourceSelectionsQuery([...atCap, item(999)])),
    ).toBeNull();
  });

  it.each([
    ['an empty string', ''],
    ['a trailing comma', `${encodeResourceSelectionsQuery([item(1)])},`],
    ['a two-part item', 'a:b'],
    ['a four-part item (the removed by-type grammar)', 'a:-:ROOM:b'],
    ['an item with an empty part', 'a::c'],
    ['a good item followed by a malformed one', `${encodeResourceSelectionsQuery([item(1)])},x:y`],
  ])('rejects %s', (_label, raw) => {
    expect(parseResourceSelectionsQuery(raw)).toBeNull();
  });
});
