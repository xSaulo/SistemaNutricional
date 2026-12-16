import { customType } from 'drizzle-orm/pg-core';

/** citext: texto que no distingue mayúsculas (correos, slugs). */
export const citext = customType<{ data: string }>({
  dataType() {
    return 'citext';
  },
});

export const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return 'bytea';
  },
});

export const inet = customType<{ data: string }>({
  dataType() {
    return 'inet';
  },
});
