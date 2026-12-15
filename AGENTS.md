# Workspace scope

Make implementation changes in this Auto Navigator library workspace. Keep Angular sources under `lib/src/lib/` and backend code under `server/`. When the user explicitly requests end-to-end host verification, Auto Navigator may also be installed into, built with, and run in the `EHR-Fork-Navigator` host application. Preserve the host's existing functionality, authentication, branding, environment files, secure backend configuration, and unrelated user changes. Do not copy credentials into the library or browser bundle.

# Package updates

For each shipped Auto Navigator library update, bump the version in `lib/package.json` and keep the tarball names in `README.md` and `docs/host-integration.md` in sync. Build both the Angular 21.2 and Angular 19.2 compatibility tarballs when possible. Include the exact `npm.cmd install` command for each supported Angular version in the handoff so the user can update their host app.
