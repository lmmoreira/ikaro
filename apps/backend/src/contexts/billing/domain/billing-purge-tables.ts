/**
 * The `billing` tables the tenant purge's BILLING step erases or anonymises, in the order it walks
 * them (UC-132, M27-S12). Nothing here is a parent of another: the order is free. The list is data
 * so a new table is one entry, and the schema-completeness integration test fails until every
 * `billing` table with a `tenant_id` column is either here or on its explicit kept list.
 *
 * - `signup_registrations`: deleted (frees the trial-farming rules, UC-127 A3).
 * - `billing_accounts`: personal columns set to NULL in place; the provider ids and terms version stay.
 * - `operator_audit`: payload blanked (`DELETE_TENANT` keeps only the fixed reason code); the rows stay.
 * - `charges`: payment link, its expiry and the receipt link set to NULL; every fiscal fact stays.
 */
export const BILLING_PURGE_TABLES = [
  'signup_registrations',
  'billing_accounts',
  'operator_audit',
  'charges',
] as const;

export type BillingPurgeTable = (typeof BILLING_PURGE_TABLES)[number];

/** The only reason code a retained `DELETE_TENANT` audit row may carry after the purge. */
export const DELETE_TENANT_RETAINED_REASON = 'OPERATOR_REQUEST';
