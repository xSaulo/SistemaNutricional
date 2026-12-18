/** Variables de entorno de las pruebas. Se pueden cambiar con TEST_PG_HOST, etc. */
const host = process.env.TEST_PG_HOST ?? 'localhost';
const port = process.env.TEST_PG_PORT ?? '5432';
export const TEST_DB = process.env.TEST_PG_DATABASE ?? 'sistema_nutricional_test';
export const ownerUrl = (db: string) => `postgres://sn_owner:${process.env.TEST_PG_OWNER_PASSWORD ?? 'sn_owner_dev'}@${host}:${port}/${db}`;
export const apiUrl = (db: string) => `postgres://sn_api:${process.env.TEST_PG_API_PASSWORD ?? 'sn_api_dev'}@${host}:${port}/${db}`;

export const TEST_ENV: Record<string, string> = {
  NODE_ENV: 'test',
  DEPLOYMENT_MODE: 'saas',
  DATABASE_URL: apiUrl(TEST_DB),
  DATABASE_OWNER_URL: ownerUrl(TEST_DB),
  JWT_SECRET: 'secreto-de-pruebas-con-mas-de-32-caracteres',
  WEB_URL_TEMPLATE: 'http://{slug}.localhost:5173',
  MAIL_TRANSPORT: 'memory',
  PUSH_TRANSPORT: 'memory',
  THROTTLE_DISABLED: 'true',
  COOKIE_SECURE: 'false',
  STORAGE_DRIVER: 'memory',
  PLATFORM_WEB_URL: 'http://localhost:5173',
  AI_PROVIDER: 'memory',
  AI_MONTHLY_LIMIT: '50',
  BILLING_NOTIFY_EMAIL: 'cobros@plataforma.test',
  BILLING_SINPE_PHONE: '8888-0000',
  BILLING_SINPE_NAME: 'Plataforma de prueba',
};
