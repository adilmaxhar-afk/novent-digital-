# NOVENT AI (by NOVENT DIGITAL)

Separate Cloudflare Worker from the homepage in the repository root.

## Run on your computer (Node 22+)
    cd app
    npm install
    npm run db:local
    npm run dev          # http://localhost:8787
    npm test             # in a second terminal, while dev is running

## Put it online
    npx wrangler login
    npx wrangler d1 create novent-ai     # copy the database_id into wrangler.jsonc
    npm run db:remote
    npm run deploy

Password hashing is CPU-heavy. The Workers Free plan allows 10 ms CPU per request, so sign-up
may fail there with "exceeded resource limits"; the Workers Paid plan avoids that.
This has not been tested on a live Cloudflare account.

## Done (stage 1)
Sign-up, login, logout, password change, login rate limiting, dashboard, create/rename/duplicate/
delete websites, private per-user storage, starter draft from a form, page and device preview.

## Not done yet
Section library and 10 templates; visual editor (drag and drop, undo, autosave); Gemini generation;
publishing; SEO, navigation, contact forms, media, analytics, custom branding; email
verification and forgotten-password reset (needs an email service).
