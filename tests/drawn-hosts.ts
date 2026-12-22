/**
 * Where a reader sees the characters of a link's host (docs/plan.md D115). The DOM holds them in
 * their order whatever the bidirectional algorithm makes of the words around them, so only their
 * places on the line show a host drawn backwards or taken apart.
 */
import type { Locator } from "@playwright/test";

/** Each `(host)` under `example.org` or `example.com` in the element, as drawn from left to right. */
export function drawnHosts(element: Locator): Promise<string[]> {
  return element.evaluate((el) => {
    const range = document.createRange();
    const texts = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const hosts: string[] = [];
    for (let text = texts.nextNode(); text; text = texts.nextNode())
      for (const { 0: host, index } of (text.nodeValue ?? "").matchAll(
        /\((?:\w+\.)?example\.(?:com|org)\)/g,
      ))
        hosts.push(
          Array.from(host, (char, i) => {
            range.setStart(text, index + i);
            range.setEnd(text, index + i + 1);
            return { char, left: range.getBoundingClientRect().left };
          })
            .sort((a, b) => a.left - b.left)
            .map(({ char }) => char)
            .join(""),
        );
    return hosts;
  });
}
