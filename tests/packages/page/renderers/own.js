// Draws the markup it is given, as a package's own renderer (docs/protocol.md §5.4).
export function render(data, element) {
  element.innerHTML = data;
}
