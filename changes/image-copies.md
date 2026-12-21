---
audience: sites
kind: feature
---

`paidia precompute` writes the images of pixels among a playground's outputs to `paidia-images/` at the site's root, and the page's static copy shows them with scripts off and before the element mounts; a policy with an `img-src` needs `'self'` in it for them. `itemsToHtml` and `renderStatic` take `imageUrl(image)` for the same, and without it write the image's text alternative; `words.imageTooLarge` is the sentence under that of an image with too many pixels.
