// A renderer that navigates its own frame to the test's TCP server, for the e2e test that the
// navigation is refused (docs/plan.md D105).
export function render(data) {
  location.href = `http://${data.host}:${data.tcp}/navigate`;
}
