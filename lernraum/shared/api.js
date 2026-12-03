// SPDX-License-Identifier: LicenseRef-AMPL-1.0 OR AGPL-3.0-or-later
//
// Shared helpers for talking to the local server. Every module imports from here:
//   import { getJson, sendJson, WRITE_HEADERS } from "/lernraum/shared/api.js";
// The server refuses writes without the X-Lernraum header (see server/security.py).

export const WRITE_HEADERS = { "X-Lernraum": "1" };

async function parse(response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || `HTTP ${response.status}`);
  }
  return data;
}

/** GET a JSON document. Throws an Error with the server's message on failure. */
export async function getJson(url) {
  return parse(await fetch(url, { headers: { Accept: "application/json" } }));
}

/** Send a JSON body with PUT/POST/PATCH. Returns the parsed JSON answer. */
export async function sendJson(method, url, payload) {
  const options = { method, headers: { ...WRITE_HEADERS } };
  if (payload !== undefined) {
    options.headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(payload);
  }
  return parse(await fetch(url, options));
}
