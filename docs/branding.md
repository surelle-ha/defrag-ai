# Defrag AI charcoal portrait

## Research

IDA's painted portrait represents Madame de Maintenon. Hex-Rays describes how she became the product's face and distinguishes the historic portrait from the younger interpretation introduced alongside IDA 9.0. This is an early-modern painted-portrait reference rather than a Leonardo drawing.

Sources: [Hex-Rays: Madame de Maintenon and the IDA identity](https://hex-rays.com/blog/mme-maintenon-ida9-subscriptions-more), [official IDA 8.1 edition icons](https://docs.hex-rays.com/9.0/release-notes/8_1).

## Design

Defrag AI uses an original fictional scholar, tightly cropped to the face and collar. Large illuminated facial planes stand out from charcoal hair and background, keeping the portrait recognizable at small Windows icon sizes. The palette is neutral black, gray, and chalk white. Soft oil-paint brushwork and canvas texture give it the requested painted quality.

The sidebar displays a larger 42-pixel portrait with a soft radial CSS mask so the edges blend into the sidebar. Windows receives a separate large taskbar icon, and the installer refreshes only shortcuts targeting Defrag AI with an explicit portrait ICO resource.

Generated using the built-in OpenAI image_gen tool, with no image inputs. The generated master was copied into the repository and platform sizes were exported with Tauri's icon generator. The original generated master is retained.

- Master and web asset: `public/icon.png`.
- Reusable in-app image: `app/components/BrandIcon.vue`.
- Platform icons, including Windows ICO: `src-tauri/icons/`.
- Regenerate: `pnpm tauri icon public/icon.png`.

## Final generation prompt

Use case: stylized-concept. Asset type: final square desktop application icon for Defrag AI, an offline assistant. Create an ORIGINAL historical painted portrait, not an existing logo or a copy of any known portrait. A thoughtful young adult scholar with androgynous delicate features, loose dark wavy hair, a simple dark Renaissance doublet and a small soft white linen collar. Refined Renaissance/early Baroque oil-painting technique, sfumato, visible restrained painterly brushwork and aged canvas texture, convincing hand-painted anatomy rather than photography, charcoal and chalk-like tonal modeling. Tight square crop of the head and upper neck: the face fills roughly 75 percent of the image, forehead and hair reach close to the top edge, face centered slightly left, shoulders mostly cropped off. Calm intelligent direct gaze with a slight three-quarter turn. Strong chiaroscuro from upper left, a bright ivory-gray face emerging from a deep charcoal-black backdrop, dark hair blending into the background. Strict neutral grayscale only: black, charcoal, silver gray and chalk white, absolutely no warm brown, sepia, blue, green or other color. Design the large simple light-and-shadow silhouette to remain legible at 24 and 32 pixels, not an intricate scene. Full-bleed opaque square artwork, no outer margins, no frame, no rounded-corner mockup, no devices. No letters, initials, words, watermark, circuit patterns, neon, geometric logos, extra props or hands. Single finished icon, not a grid or a presentation sheet.
