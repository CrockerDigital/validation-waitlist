# Validation Waitlist API

Shared Netlify Function that collects waitlist signups from all validation sites and writes them to a Google Sheet.

## Architecture

```
┌─────────────┐  ┌─────────────┐  ┌─────────────┐
│  Site A      │  │  Site B      │  │  Site C      │
│  (form POST) │  │  (form POST) │  │  (form POST) │
└──────┬───────┘  └──────┬───────┘  └──────┬───────┘
       │                 │                 │
       └────────┬────────┴────────┬────────┘
                │                 │
        ┌───────▼─────────────────▼───────┐
        │  validation-waitlist.netlify.app │
        │  /.netlify/functions/waitlist    │
        │  ─────────────────────────       │
        │  • validates email               │
        │  • honeypot check                │
        │  • dedupes per product           │
        │  • appends to Google Sheet       │
        │  • hidden field: product_name    │
        │  • returns JSON success/error    │
        └──────────────┬──────────────────┘
                       │
               ┌───────▼───────┐
               │ Google Sheet  │
               │ "Waitlist"    │
               │ ───────────── │
               │ timestamp     │
               │ email         │
               │ product       │
               │ source_url    │
               └───────────────┘
```

## One-Time Setup

### 1. Create the Google Sheet

1. Go to Google Sheets → Create new spreadsheet
2. Name it "Validation Waitlist"
3. Add headers in row 1: `timestamp | email | product | source`
4. Copy the spreadsheet ID from the URL: `https://docs.google.com/spreadsheets/d/[THIS-PART]/edit`
5. Save the ID — you'll need it for the environment variable

### 2. Create a Google Service Account

1. Go to [Google Cloud Console](https://console.cloud.google.com/)
2. Create a new project (or use existing): "Validation Waitlist"
3. Enable the **Google Sheets API**:
   - APIs & Services → Library → Search "Google Sheets API" → Enable
4. Create a service account:
   - APIs & Services → Credentials → Create Credentials → Service Account
   - Name: "waitlist-writer"
   - Role: none needed (Sheet access is granted by sharing)
   - Click "Done"
5. Create a key:
   - Click the service account → Keys tab → Add Key → Create New Key → JSON
   - Download the JSON file
6. Share the Google Sheet with the service account:
   - Open the Sheet → Share → paste the service account email (from the JSON file, `client_email` field)
   - Give "Editor" access

### 3. Deploy to Netlify

```bash
# Clone this directory (or create a new repo with these files)
cd waitlist-api

# Install dependencies
npm install

# Test locally
netlify dev

# Deploy
netlify deploy --prod
```

### 4. Set Environment Variables in Netlify

Go to Netlify → Site settings → Environment variables. Add:

| Variable | Value | Notes |
|----------|-------|-------|
| `GOOGLE_SHEET_ID` | The spreadsheet ID from step 1 | |
| `GOOGLE_SERVICE_ACCOUNT_EMAIL` | `client_email` from the JSON key file | |
| `GOOGLE_PRIVATE_KEY` | `private_key` from the JSON key file | Include the `-----BEGIN/END-----` lines. Netlify handles newlines. |
| `ALLOWED_ORIGINS` | Comma-separated list of allowed domains | e.g., `https://gas-safety-tracker.co.uk,https://another-site.co.uk` |

### 5. Update CORS Origins

When you add a new validation site, add its domain to `ALLOWED_ORIGINS` in Netlify env vars. The function allows `*.netlify.app` by default so sites work before custom domains are set up.

### 6. Set Up Cron Job for Build Hook (Optional)

This repo doesn't need scheduled builds — it's a function, not a content site. But if you want it to auto-deploy when you push:
- Netlify auto-deploys on push by default
- No cron job needed for this repo

## Form Template

Add this form to each validation site (in the WaitlistForm component):

```html
<form action="https://validation-waitlist.netlify.app/.netlify/functions/waitlist" method="POST">
  <input type="email" name="email" placeholder="you@company.co.uk" required />
  <input type="hidden" name="product" value="[PRODUCT-NAME]" />
  <input type="hidden" name="source" value="" id="waitlist-source" />
  <!-- Honeypot — hidden from real users -->
  <div style="position:absolute;left:-9999px" aria-hidden="true">
    <input type="text" name="website" tabindex="-1" autocomplete="off" />
  </div>
  <button type="submit">Join the waitlist</button>
</form>
<script>document.getElementById('waitlist-source').value = window.location.pathname;</script>
```

Replace `[PRODUCT-NAME]` with the lowercase, hyphenated product name.

## Waitlist Counts API

A read-only endpoint that returns signup counts per product. Used by the ops dashboard at build time.

```
GET /.netlify/functions/waitlist-counts

Response: { "product-a": 5, "product-b": 12 }
```

No additional setup needed — it uses the same Google Sheets credentials as the main waitlist function. The ops dashboard fetches this via the `WAITLIST_API_URL` env var (set to `https://validation-waitlist.netlify.app`).

## Monitoring

- **Google Sheet:** Open the "Validation Waitlist" sheet. Filter by product column to see signups per site.
- **Netlify Function logs:** Netlify → Functions tab → waitlist → see invocation logs for errors.
- **Ops dashboard:** Shows waitlist counts per site, fetched from the counts endpoint above.
- **V-03 prompt** reads this data for monthly traction reviews.

## Troubleshooting

| Problem | Fix |
|---------|-----|
| CORS error in browser | Add the site's domain to `ALLOWED_ORIGINS` env var |
| "Service account" error | Check `GOOGLE_SERVICE_ACCOUNT_EMAIL` and `GOOGLE_PRIVATE_KEY` are set correctly |
| Duplicate emails not blocked | The function dedupes by email+product combo. Check Sheet for duplicates — they shouldn't exist |
| Form submits but no row in Sheet | Check Netlify function logs for errors. Most likely: Sheet not shared with service account |
