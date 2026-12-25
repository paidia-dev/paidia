/** JSON as the text of a `<template>`: nothing the HTML parser reads as markup. */
export const templateJson = (value: unknown): string =>
  JSON.stringify(value)
    .replaceAll("<", "\\u003c")
    .replaceAll(">", "\\u003e")
    .replaceAll("&", "\\u0026");
