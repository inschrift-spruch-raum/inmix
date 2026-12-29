# Source layout

[index.ts](index.ts) is the only published entry. It explicitly re-exports the
public names; other source files are internal.

| Source                                                     | Responsibility                                                                                          |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| [markers.ts](markers.ts), [diagnostics.ts](diagnostics.ts) | Declarative marker types and the single diagnostic class.                                               |
| [plugin.ts](plugin.ts)                                     | Manifest reading, the two Oxc declaration passes, private loaded sets, and both plugin factory forms.   |
| [ast/](ast/)                                               | Syntax and traversal, value-binding snapshots, and synthetic node construction.                         |
| [declarations/](declarations/)                             | Decode literal rules and prepare handler references without executing the source.                       |
| [weave/](weave/)                                           | Index the original target, select points, bind and migrate handlers, then apply the complete edit plan. |

Use the existing `#src/*` alias across directories and direct relative imports
within a directory. Internal modules do not import the public entry. Source
reading is host-supplied; the library does not load target files or execute
Mixin declarations. The
[architecture](../docs/plans/mixin-js-split/design/architecture.md) details the
module ownership and the preserved edit sequence.
