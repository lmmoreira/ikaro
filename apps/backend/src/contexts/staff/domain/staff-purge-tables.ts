/**
 * Every table of the `staff` schema, in the order a tenant purge erases them (UC-132, M27-S08):
 * children before parents. Today the schema holds one table and no foreign key enters or leaves it,
 * so the order is trivial; the list is data so a second table is one entry here, and the
 * schema-completeness integration test fails until it is added.
 */
export const STAFF_PURGE_TABLES = ['staff'] as const;

export type StaffPurgeTable = (typeof STAFF_PURGE_TABLES)[number];
