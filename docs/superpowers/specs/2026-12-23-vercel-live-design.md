# Live crow on Vercel

Date: 2026-12-23. Status: approved in chat.

## Intent

Andrew arranges boards and saves them. Anyone can open a public board and move things around; a refresh puts everything back.

## Design

- Boards: one Neon table (`schema.sql`). `version` guards against lost updates. Boards start private.
- Media: a private R2 bucket. The browser uploads and downloads with signed links, so no file passes through Vercel.
- Admin: one secret, `CROW_TOKEN`. The web login turns it into a cookie; the CLI sends it as a bearer token. The server refuses every write without it.
- Viewers: no sign-in. They can pan, zoom, select, and move. They cannot add, edit, resize, connect, or delete. Nothing they do is sent to the server.
- Live reload: an open admin board polls every 5 seconds (this replaces the file watcher).
- Link previews: admin only, so strangers cannot make the server fetch pages.
- Removed: Authentik headers, per-user folders, quotas, feedback, the demo build, and the mini PC deploy.
  `deploy/authentik` stays because sparrow and budgie use it.

## Approaches

- R2 (picked): no download fees. Neon storage pauses the project past 5 GB of downloads a month on the free plan. Vercel Blob has a 10 GB limit.
- Signed links (picked) over a public bucket: private boards keep private media, and no DNS move is needed.
