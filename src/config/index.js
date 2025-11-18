require('dotenv').config();

module.exports = {
  redis: {
    host: process.env.REDIS_HOST,
    port: Number(process.env.REDIS_PORT),
  },
  pg: {
    host: process.env.PG_HOST,
    port: Number(process.env.PG_PORT),
    user: process.env.PG_USER,
    password: process.env.PG_PASSWORD,
    database: process.env.PG_DATABASE,
  },
  sap: {
    url: process.env.SAP_ODATA_URL,
    user: process.env.SAP_ODATA_USER,
    password: process.env.SAP_ODATA_PASSWORD,
  },
  searates: {
    apiKey: process.env.SEARATES_API_KEY,
    baseUrl: 'https://tracking.searates.com/tracking',
  },
}; 