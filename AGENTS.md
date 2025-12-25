# Repository Guidelines

## Project Structure & Module Organization
- `app/` contains the Next.js App Router entry points, layouts, API routes (`app/api`), and UI composition (notably `app/ui`).
- `src/` holds core application logic and shared modules: `ai/`, `lib/`, `policy/`, `tools/`, `validators/`, and maintenance scripts in `src/scripts`.
- `data/` is local runtime state (config, ledger, logs, state). Treat it as generated data, not source.
- `invoices/` contains sample XML invoice fixtures for local use.
- Global styling and UI config live in `app/globals.css`, `tailwind.config.ts`, and `components.json`.

## Build, Test, and Development Commands
This repo uses Bun (see `package.json`).
- `bun install` — install dependencies.
- `bun run dev` — start the local Next.js dev server.
- `bun run build` — production build.
- `bun run start` — run the production server after a build.
- `bun run test` — run `tsx` tests in `src/**/*.test.ts`.
- `bun run typecheck` — run `tsgo` type checks.
- `bun run lint` — run `oxlint`.
- `bun run data:wipe` / `bun run data:wipe:all` — reset local data stores.

## Coding Style & Naming Conventions
- TypeScript + React (Next.js). Follow existing formatting: 2‑space indentation, semicolons, and double quotes.
- Component files are typically `PascalCase.tsx` (for example, `app/ui/GeminianoApp.tsx`); utility modules use `camelCase` or lowercase file names.
- Respect Next.js route conventions (`page.tsx`, `layout.tsx`) under `app/`.
- Use Tailwind utility classes and existing helpers (`clsx`, `tailwind-merge`) rather than custom CSS unless needed.

## Testing Guidelines
- Tests run via `tsx --test` and should live under `src/` with the `*.test.ts` suffix.
- If you add new logic in `src/lib` or `src/validators`, include focused unit tests alongside or in a nearby folder.
- No explicit coverage target is enforced; prioritize critical paths and data transformations.

## Commit & Pull Request Guidelines
- Commit history favors short, lowercase, present‑tense messages (e.g., “fix lint”, “refactor”, “better UI”). Keep them concise and scope‑free.
- PRs should include a clear summary, verification steps, and linked issues. Add screenshots/GIFs for UI changes.
- Call out data‑schema changes or new environment variables explicitly.

## Security & Configuration Tips
- Store local secrets in `.env.local` and avoid committing them.
- If you change any AI provider keys or endpoints, document the new variables in the PR description.
