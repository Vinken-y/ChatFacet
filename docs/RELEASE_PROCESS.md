# Release checks

1. Build from a reviewed commit following [the build instructions](../CONTRIBUTING.md). Run host tests, isolated installation checks and package verification.
2. Inspect distributable files, embedded resources, examples and metadata for private information. Keep third-party licenses and verify dependency integrity. Keep runtime configuration, service keys and test profiles out of release assets.
3. Use a separate tag for each app, such as browser-v1.7.1, codex-v0.2.1 or antigravity-v0.4.9. Attach only the selected package and its SHA256SUMS.txt. Record supported systems, limitations and checks performed.
4. Confirm both README files point to the intended assets. Download each published file and compare SHA-256. Preserve existing release tags and assets.
