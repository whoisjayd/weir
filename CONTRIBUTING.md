# Contributing

Thanks for helping. Small, focused changes are easiest to review.

## Set up

You need Node.js 22 or newer.

```sh
git clone https://github.com/whoisjayd/weir.git
cd weir
npm ci
npm --prefix cli ci
```

Copy `.dev.vars.example` to `.dev.vars` and set `ADMIN_TOKEN` to a random string of at least 24
characters. `.dev.vars` is ignored by git.

## Run and check

```sh
npm run dev        # dashboard dev server
npm run check      # lint and typecheck
npm test           # unit and worker tests
npm run build      # build the dashboard
node scripts/check-bundle-size.mjs   # after build: dashboard budget is 250 KiB gzipped
npm --prefix cli test
```

Git hooks run `npm run check` before each commit and check your commit message. Never skip them
with `--no-verify`.

## Commit messages

One line, no body: `type(scope): summary`.

- Types: `feat`, `fix`, `docs`, `test`, `refactor`, `perf`, `build`, `ci`, `chore`.
- Lowercase, imperative, no trailing period, at most 72 characters.
- Example: `fix(replay): block ipv4-mapped private addresses`

## Pull requests

- Keep one logical change per pull request and explain why in the description.
- Add or update tests for behaviour changes.
- If you change a limit, route, error code or setting, update `docs/` in the same pull request.
- Add a line to `CHANGELOG.md` for user-visible changes, in a new section for the next version above the latest one.
- Do not add runtime dependencies, third-party requests, analytics or telemetry. Weir must keep
  working on the Cloudflare Free plan.

## Work on the docs

The docs use [Mintlify](https://mintlify.com/docs). Mintlify needs Node 20.17 to 24.

```sh
cd docs
npx mint dev            # preview at http://localhost:3000
npx mint validate       # check the build
npx mint broken-links   # check links
```

## Security issues

Do not open a public issue. See [SECURITY.md](SECURITY.md).

## License

Weir is licensed under the GNU General Public License, version 3 or later. By sending a pull request you agree that your contribution is licensed under the same terms.
