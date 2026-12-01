# Workspace scope

Make implementation changes only in this Auto Navigator library workspace. The user integrates the package into each consuming host app themselves. Do not edit, install packages into, configure, or restart a host app or its services. Provide host-side integration instructions instead.

# Package updates

For each shipped Auto Navigator library update, bump the version in `projects/auto-navigator/package.json` and keep the tarball names in `README.md` and `docs/host-integration.md` in sync. Build both the Angular 21.2 and Angular 19.2 compatibility tarballs when possible. Include the exact `npm.cmd install` command for each supported Angular version in the handoff so the user can update their host app.
