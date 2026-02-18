const { google } = require("googleapis");

/**
 * Shared waitlist signup handler for all validation sites.
 *
 * Accepts POST with fields: email, product, source, website (honeypot).
 * Validates email, checks honeypot, deduplicates, and appends to Google Sheet.
 */

// ─── Configuration ──────────────────────────────────────────────────────────

const SHEET_ID = process.env.GOOGLE_SHEET_ID;
const SERVICE_ACCOUNT_EMAIL = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
const PRIVATE_KEY = (process.env.GOOGLE_PRIVATE_KEY || "").replace(/\\n/g, "\n");
const ALLOWED_ORIGINS_RAW = process.env.ALLOWED_ORIGINS || "";
const SHEET_RANGE = "Sheet1!A:D"; // timestamp | email | product | source

// ─── Helpers ────────────────────────────────────────────────────────────────

function getAllowedOrigin(requestOrigin) {
  if (!requestOrigin) return null;

  // Always allow *.netlify.app for pre-custom-domain testing
  if (requestOrigin.endsWith(".netlify.app")) return requestOrigin;

  // Check explicit allowed origins
  const allowed = ALLOWED_ORIGINS_RAW.split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  for (const origin of allowed) {
    if (requestOrigin === origin || requestOrigin === origin.replace(/\/$/, "")) {
      return requestOrigin;
    }
  }

  return null;
}

function isValidEmail(email) {
  // Basic email validation — not exhaustive, but catches obvious junk
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254;
}

function parseFormBody(body, isBase64) {
  const decoded = isBase64 ? Buffer.from(body, "base64").toString("utf-8") : body;
  const params = new URLSearchParams(decoded);
  return {
    email: (params.get("email") || "").trim().toLowerCase(),
    product: (params.get("product") || "").trim().toLowerCase(),
    source: (params.get("source") || "").trim(),
    website: (params.get("website") || "").trim(), // honeypot
  };
}

async function getGoogleSheetsClient() {
  const auth = new google.auth.JWT(SERVICE_ACCOUNT_EMAIL, null, PRIVATE_KEY, [
    "https://www.googleapis.com/auth/spreadsheets",
  ]);
  await auth.authorize();
  return google.sheets({ version: "v4", auth });
}

async function isDuplicate(sheets, email, product) {
  const response = await sheets.spreadsheets.values.get({
    spreadsheetId: SHEET_ID,
    range: SHEET_RANGE,
  });

  const rows = response.data.values || [];
  return rows.some(
    (row) =>
      row[1] && row[1].toLowerCase() === email && row[2] && row[2].toLowerCase() === product
  );
}

async function appendRow(sheets, email, product, source) {
  const timestamp = new Date().toISOString();
  await sheets.spreadsheets.values.append({
    spreadsheetId: SHEET_ID,
    range: SHEET_RANGE,
    valueInputOption: "RAW",
    requestBody: {
      values: [[timestamp, email, product, source]],
    },
  });
}

// ─── CORS headers ───────────────────────────────────────────────────────────

function corsHeaders(origin) {
  const allowed = getAllowedOrigin(origin);
  return {
    "Access-Control-Allow-Origin": allowed || "",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Content-Type": "application/json",
  };
}

// ─── Handler ────────────────────────────────────────────────────────────────

exports.handler = async (event) => {
  const origin = event.headers.origin || event.headers.Origin || "";
  const headers = corsHeaders(origin);

  // Handle CORS preflight
  if (event.httpMethod === "OPTIONS") {
    return { statusCode: 204, headers, body: "" };
  }

  // Only accept POST
  if (event.httpMethod !== "POST") {
    return {
      statusCode: 405,
      headers,
      body: JSON.stringify({ error: "Method not allowed" }),
    };
  }

  // Check CORS
  if (!getAllowedOrigin(origin)) {
    return {
      statusCode: 403,
      headers,
      body: JSON.stringify({ error: "Origin not allowed" }),
    };
  }

  try {
    // Parse form data
    const { email, product, source, website } = parseFormBody(
      event.body,
      event.isBase64Encoded
    );

    // Honeypot check — if filled, it's a bot
    if (website) {
      // Return success to the bot so it thinks it worked
      return {
        statusCode: 200,
        headers,
        body: JSON.stringify({ success: true }),
      };
    }

    // Validate email
    if (!email || !isValidEmail(email)) {
      return {
        statusCode: 400,
        headers,
        body: JSON.stringify({ error: "Please enter a valid email address." }),
      };
    }

    // Validate product name
    if (!product) {
      return {
        statusCode: 400,
        headers,
        body: JSON.stringify({ error: "Product name is required." }),
      };
    }

    // Check environment
    if (!SHEET_ID || !SERVICE_ACCOUNT_EMAIL || !PRIVATE_KEY) {
      console.error("Missing Google Sheets environment variables");
      return {
        statusCode: 500,
        headers,
        body: JSON.stringify({ error: "Server configuration error." }),
      };
    }

    // Connect to Google Sheets
    const sheets = await getGoogleSheetsClient();

    // Deduplicate
    const duplicate = await isDuplicate(sheets, email, product);
    if (duplicate) {
      // Return success — don't reveal that the email already exists
      return {
        statusCode: 200,
        headers,
        body: JSON.stringify({ success: true, message: "You're on the list!" }),
      };
    }

    // Append to sheet
    await appendRow(sheets, email, product, source);

    return {
      statusCode: 200,
      headers,
      body: JSON.stringify({ success: true, message: "You're on the list!" }),
    };
  } catch (err) {
    console.error("Waitlist function error:", err);
    return {
      statusCode: 500,
      headers,
      body: JSON.stringify({ error: "Something went wrong. Please try again." }),
    };
  }
};
