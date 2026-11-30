# وثاق | Wethaq ERP — Frontend

React 19 + TypeScript + Vite frontend for Wethaq. For the full system description see the root `README.md`; for API details see `docs/03-as-is/api-reference.md`.

## Development

```powershell
npm install
npm run dev     # http://localhost:5173
npm run build   # tsc -b, then production build
npm run lint
```

Configure the backend root with `VITE_API_BASE_URL` (see `.env.example`). The default is `http://127.0.0.1:9000/api`.

## Structure

- `src/App.tsx`: route definitions.
- `src/app/`: layout, protected routes, Zustand auth store.
- `src/features/`: one folder per screen with its API client and types.
- `src/lib/api/`: Axios client (`axios.ts`) and endpoint constants (`endpoints.ts`). On HTTP 401 the client refreshes the token once, retries, and redirects to `/login` if refresh fails.
- `src/components/`: layout and shared UI.
