/**
 * Every table of the `customer` schema, in the order a tenant purge erases them (UC-132, M27-S07):
 * children before parents. Today the schema holds one table and no foreign key enters or leaves it,
 * so the order is trivial; the list is data so a second table is one entry here, and the
 * schema-completeness integration test fails until it is added.
 */
export const CUSTOMER_PURGE_TABLES = ['customers'] as const;

export type CustomerPurgeTable = (typeof CUSTOMER_PURGE_TABLES)[number];
