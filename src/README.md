# Source layout

`index.ts` is the sole product entry point. It contains the declaration types,
static loader, and Oxc plugin. Source reading is host-supplied; the compiler
does not load target files or execute Mixin declarations.
