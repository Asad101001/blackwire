# Blackwire Web (`web/`)

Next.js 15 (App Router) + MapLibre GL frontend deployed on Vercel.
Reads strictly from Supabase `gold.*` tables using the public anonymous key under read-only Row Level Security.

## Local Development

```cmd
cd web
npm install
npm run dev
```

Create `web/.env.local` (do not commit):

```env
NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your_public_anon_key
```

## Checks & Production Build

```cmd
npx tsc --noEmit
npm run build
```

## Vercel Deployment
- **Root Directory:** `web`
- **Environment Variables:** `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- Subsea cable routes are proxied server-side via `/api/cables` to avoid browser CORS issues.
