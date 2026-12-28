# Run the frontend with the backend

The frontend is a separate app: `docker compose` starts the backend and the database, not this UI. To see the connected pages (sign-in, Sales, Purchases, Inventory, Accounting) you need three things.

1. **Start the backend** (from the repository root, see the root `README.md` and `docs/06-dev/dev-environment.md`):

   ```bash
   cp .env.example .env     # set DB_PASSWORD and SECRET_KEY
   docker compose up -d --build
   curl http://localhost:9000/health/
   ```

2. **Check the allowed origin (CORS).** With `DEBUG=True` the backend accepts `http://localhost:5173`, the port this app uses, and so does the shared server. With `DEBUG=False` (Docker Compose), or if your `.env` lists another port, set it and restart the backend:

   ```text
   CORS_ALLOWED_ORIGINS=http://localhost:5173
   ```

   To use the shared backend instead of your own, set `VITE_API_BASE=http://wethaq-server:8000/api` in `frontend/.env`.

3. **Create a user and some data.** There is no seed user. Make the first system admin with `python manage.py createsuperuser` (in Docker: `docker compose exec backend python manage.py createsuperuser`). Sign in on the web app, add a company with its company admin on the page System administration, then sign in as that company admin. The pages show what is in your own database, so an empty one shows the empty states. Instead, you can generate synthetic data (see `docs/04-design/synthetic-data-generator.md` at the repository root). Users created for local testing live only in your own database. Never commit passwords.

Then run the UI:

```bash
cd frontend
cp .env.example .env     # optional in development: VITE_API_BASE defaults to http://localhost:9000/api
npm install
npm run dev              # http://localhost:5173 opens the welcome page; sign in at /login
```

If the page shows its error state, check that the backend is up and that `CORS_ALLOWED_ORIGINS` contains `http://localhost:5173` (the browser console shows a CORS error when it does not). A 401 from the API signs you out and returns you to `/login`.
