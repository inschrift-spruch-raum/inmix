# Test layout

`index.test.ts` covers representative success paths through the public loader
and plugin factory with the actual Oxc peer. Both tests compile and run the
output of a small fixture. Imports of the library under development use
`#src/index`.

Keep tests named, begin each with `expect.hasAssertions()`, use an explicit
timeout, and keep assertions focused on observable output. The library is still
unstable: failure and edge scenarios are checked with temporary probes against
the [acceptance checklist](../docs/plans/mixin-js/acceptance.md).
