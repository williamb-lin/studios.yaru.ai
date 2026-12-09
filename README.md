# Yaru Studio — studios.yaru.ai

Hourly booking for the four Yaru studios, paid through Beam (the same merchant account as start.yaru.ai).

## Files
- `studios.js`: studio names, rates (THB/hour), minimum hours, gear, photos, opening hours, booking rules. **Prices only ever come from here.**
- `server.js`: Express server. Availability, holds, Beam payment links, webhook, admin.
- `public/`: the site (`index.html` + `app.js` + `i18n.js` for Thai/English copy, `booking.html` confirmation page, `style.css`).

## How booking works
1. The customer picks a studio, day and hours. `/api/availability` returns the hours already taken.
2. `/api/book` holds those hours for 20 min, with one row per studio/date/hour in `slots` under a unique key, so two people can never hold the same hour. It then creates a Beam payment link that expires when the hold does.
3. Beam calls `/api/beam/webhook` → booking becomes **paid**. `/booking?ref=…` also asks Beam directly in case the webhook is late.
4. Unpaid holds expire and their hours go back on the calendar. A payment that lands after its hold expired takes the hours back if they're still free. Otherwise the booking is marked **conflict**, which means rebook or refund it by hand.

## Admin
`/admin` (password = `ADMIN_PASSWORD`; any username). It has a day grid for all four studios, a form to **block** hours (walk-ins, maintenance), **cancel**/unblock buttons, and a CSV export.
Cancelling frees the hours but does **not** refund. Refund in Beam.

## Run locally
```
npm install && PORT=3100 ADMIN_PASSWORD=localtest node server.js
```
Without `DATABASE_URL`, bookings save to `data/bookings.local.json`. Without Beam keys, a fake "simulate payment" button replaces Beam. Neither works when deployed.

## Replit secrets
`DATABASE_URL` (Replit Postgres), `BEAM_ENV=production`, `BEAM_MERCHANT_ID`, `BEAM_API_KEY`, `BEAM_WEBHOOK_HMAC_KEY`, `ADMIN_PASSWORD`, `PUBLIC_BASE_URL=https://studios.yaru.ai`.
Beam webhook URL: `https://studios.yaru.ai/api/beam/webhook` (events: payment_link.paid, charge.succeeded, refund.succeeded).
