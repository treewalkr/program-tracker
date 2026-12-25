/** Where the browser tests run: their own ports and their own database, never the dev ones. */
export const DATABASE_NAME = "program_tracker_e2e_test";
export const DATABASE_URL = `postgres://pt:pt_dev_password@localhost:5433/${DATABASE_NAME}`;
export const API_PORT = 4110;
export const API_ORIGIN = `http://127.0.0.1:${API_PORT}`;
export const WEB_PORT = 5310;
export const WEB_ORIGIN = `http://localhost:${WEB_PORT}`;
/** The member's zone, on the phone and on the API. The machine's own never matters (CI is on UTC). */
export const TIME_ZONE = "Asia/Bangkok";
