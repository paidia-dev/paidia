// A renderer that navigates its own frame to another document, for the e2e test that the page
// removes such a frame (docs/plan.md D105).
export function render() {
  location.href = "about:blank";
}
