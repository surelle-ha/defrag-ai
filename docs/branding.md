# Isaac Newton charcoal portrait

The icon is a grayscale adaptation of the public-domain [portrait of Isaac Newton after Godfrey Kneller’s 1689 painting](https://en.wikisource.org/wiki/File:GodfreyKneller-IsaacNewton-1689.jpg). The file identifies the copy as James Thornhill after Kneller and marks the underlying painting and faithful reproduction public domain. The IDA reference is its historical painted-head aesthetic; Defrag AI uses Newton’s likeness, not IDA’s artwork.

The built-in OpenAI image_gen tool edited the historical portrait reference. No CLI or Python image editing was used. The generated master is copied to `public/icon.png`; Tauri exports platform sizes to `src-tauri/icons/`. The sidebar uses a 35-pixel borderless portrait with a soft radial edge mask. Chat responses use the generic Lucide Sparkles icon. Windows receives explicit small/large window icons, and the installer updates only Defrag AI shortcuts to the bundled ICO.

Exact image edit prompt:

> Edit the supplied public-domain painted portrait of Isaac Newton into a square desktop application icon. Preserve Isaac Newton's recognizable face and the historical painting's likeness and brush texture exactly as closely as possible. Tight head crop: his face centered, complete crown and flowing curls visible, only a hint of dark coat at bottom, face and silver curls fill most of square. Strict black and white / neutral charcoal grayscale, luminous silver highlights, deep almost-black charcoal background #171717, gently fade the outer hair and shoulder edges into the background without a hard border. Elegant serious old-master painted head like a cropped fine-art portrait, strong readability at 32px. No frame, no text, no lettering, no logos, no colored tones. Fully opaque square.

Regenerate native assets: `pnpm tauri icon public/icon.png`.
