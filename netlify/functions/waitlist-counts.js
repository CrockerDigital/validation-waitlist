const { google } = require("googleapis");

/**
 * Returns waitlist signup counts per product.
 * Used by the ops dashboard at build time.
 *
 * GET /.netlify/functions/waitlist-counts
 * Response: { "product-a": 5, "product-b": 12 }
 */

const SHEET_ID = process.env.GOOGLE_SHEET_ID;
const SERVICE_ACCOUNT_EMAIL = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
const PRIVATE_KEY = (process.env.GOOGLE_PRIVATE_KEY || "").replace(/\\n/g, "\n");

async function getGoogleSheetsClient() {
  const auth = new google.auth.JWT(SERVICE_ACCOUNT_EMAIL, null, PRIVATE_KEY, [
    "https://www.googleapis.com/auth/spreadsheets.readonly",
  ]);
  await auth.authorize();
  return google.sheets({ version: "v4", auth });
}

exports.handler = async (event) => {
  const headers = {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Cache-Control": "public, max-age=3600",
  };

  if (event.httpMethod !== "GET") {
    return { statusCode: 405, headers, body: JSON.stringify({ error: "Method not allowed" }) };
  }

  if (!SHEET_ID || !SERVICE_ACCOUNT_EMAIL || !PRIVATE_KEY) {
    return { statusCode: 500, headers, body: JSON.stringify({ error: "Missing configuration" }) };
  }

  try {
    const sheets = await getGoogleSheetsClient();
    const response = await sheets.spreadsheets.values.get({
      spreadsheetId: SHEET_ID,
      range: "Sheet1!A:D",
    });

    const rows = response.data.values || [];
    const counts = {};

    // Skip header row (i=0), count by product column (index 2)
    for (let i = 1; i < rows.length; i++) {
      const product = (rows[i][2] || "").toLowerCase().trim();
      if (product) {
        counts[product] = (counts[product] || 0) + 1;
      }
    }

    return { statusCode: 200, headers, body: JSON.stringify(counts) };
  } catch (err) {
    console.error("Waitlist counts error:", err);
    return { statusCode: 500, headers, body: JSON.stringify({ error: "Failed to fetch counts" }) };
  }
};
