/**
 * What a server's Markdown says in the markup switch's table (`packages/sandbox/markup/
 * expected.json`, docs/plan.md D122): each row is what the `roles` package's language server
 * answers a hover with (a document that starts with `md:`), and `tests/markup.spec.ts` reads
 * what the page makes of it. `tests/prepare.ts` writes a playground for each row.
 */
export const ROWS: Record<string, string> = {
  "bold and emphasis": "**bold** and _em_",
  "a link": "[docs](https://example.org/x)",
  "an image with a handler": '![x](https://evil.example/p.png "t") <img src=x onerror=alert(1)>',
  "raw script and style": "<script>alert(1)</script><style>*{}</style>words",
  "a javascript link": "[go](javascript:alert(1))",
};
