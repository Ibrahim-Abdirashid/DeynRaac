This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

### Integration-first architecture

DeynRaac connects directly to accounting systems; statement uploads remain a fallback only. Each
tenant can have multiple branches and multiple encrypted ERP connections. The first native connector
supports Odoo 19 JSON-2 and legacy Odoo JSON-RPC APIs. Configure `INTEGRATION_ENCRYPTION_KEY` before
creating a connection, then use:

- `POST /api/integrations` to authenticate, discover Odoo companies/branches, and save a connection.
- `POST /api/integrations/:id/test` to verify credentials and permissions.
- `POST /api/integrations/:id/sync` to synchronize customers, invoices, and payments idempotently.
- `GET /api/integrations` to monitor connection and sync health without exposing credentials.
- `POST /api/cron/integrations` (Bearer `CRON_SECRET`) every five minutes to run connections that are due.

ERP credentials are AES-256-GCM encrypted at rest. Use a dedicated, least-privilege Odoo bot user.

Initialize PostgreSQL before starting the application locally:

```bash
npm run db:push
npm run db:seed
```

Docker deployments apply the checked-in Prisma schema automatically when the
application container starts. Existing Docker volumes are preserved.

### Docker development

Start the hot-reloading development stack with:

```bash
docker compose -f docker-compose.dev.yml up
```

The workspace is bind-mounted into the app container, so edits under `src/`,
`prisma/`, and other project directories are available immediately without an
image rebuild. Dependencies are installed from `package-lock.json` into a
Docker-managed volume whenever the app container starts.

To stop the stack:

```bash
docker compose -f docker-compose.dev.yml down
```

### Headless WhatsApp statement delivery

Set these values in `.env` before starting the stack:

```dotenv
DEMO_MODE=false
WHATSAPP_PROVIDER=baileys
BAILEYS_SERVICE_URL=http://whatsapp:3101
BAILEYS_API_TOKEN=replace-with-a-long-random-secret
```

Start the development stack, then follow the WhatsApp service logs for the
one-time QR code:

```bash
docker compose -f docker-compose.dev.yml up -d
docker compose -f docker-compose.dev.yml logs -f whatsapp
```

Scan that QR code from WhatsApp's **Linked devices** screen. Credentials are
stored in the `dev_baileys_auth` Docker volume, so subsequent restarts connect
headlessly without opening WhatsApp Web. The service health endpoint is
`http://localhost:3101/health`. In production, use the regular compose file;
its `baileys_auth` volume persists the same session state.

The Send Center continues to create one BullMQ job per customer. Each worker
job sends its generated statement PDF to the private Baileys service and moves
through `pending`, `sending`, `sent`, or `failed` in the Message Queue UI.

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
