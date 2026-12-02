# Manufacturing ERP Web App

GitHub-ready vanilla HTML/CSS/JS frontend for the Manufacturing ERP database.

## Setup
1. Create a Supabase project and run the SQL package previously supplied (`ALL_IN_ONE.sql`).
2. Copy `src/config.example.js` to `src/config.js`.
3. Put only the Supabase Project URL and ANON/PUBLIC key in `src/config.js`.
4. Never put the Supabase service-role key in the browser.
5. Deploy the repository with GitHub Pages, Netlify, Vercel, or another static host.
6. Enable Email/Password authentication in Supabase.
7. Create the first administrator through Supabase Dashboard or the included Edge Function.

## Important
Frontend permission checks improve the UI only. Database RLS remains the security boundary.
The admin-create-user Edge Function requires the Supabase service-role key only in Edge Function secrets.

## Included modules
Login, dashboard, administration, customers, products, forecast, customer orders,
production planning, daily production, production entry, stock, delivery, dispatch,
approvals, reports and audit.

## Local run
Use any static web server. Example:
`python -m http.server 8080 -d src`

Then open `http://localhost:8080`.
