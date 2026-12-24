# Feedback from anyone

Date: 2026-12-23. Status: approved in chat.

- A Feedback button on the home page and on each board. No sign-in.
- Text plus up to 5 files of any type, each under 10 MB.
- The browser uploads files with signed links, because Vercel cuts off request bodies at 4.5 MB. The link fixes the file size.
- Text and files go to R2 under `feedback/<day>/`. Crow never serves them.
- After the reply, crow makes one `CROW` task in sparrow with one-shot off and attaches the files. One try, no retry.
- Limit: 100 stored objects a day for all viewers together, so a stranger cannot fill the bucket.
- Sparrow is only on the tailnet. Tailscale Funnel opens `/api/tasks` to Vercel, and `SPARROW_SERVICE_TOKEN` can only add `CROW` tasks and files.
