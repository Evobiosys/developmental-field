Noto Sans Math, symbols subset (SIL OFL 1.1, licence text: OFL.txt)
JOB     Last-resort face for arrows, maths signs, check marks and shapes that the reading fonts lack (e.g. U+21D4). fonts.css registers it
        under every reading family name, so no glyph falls back to a system font (screen and PDF).
SOURCE  npm package @fontsource/noto-sans-math 5.3.0, file noto-sans-math-latin-400-normal.woff2 (fetched 2026-12-03 with `npm pack`).
MADE    uv run --no-project --with fonttools --with brotli pyftsubset <source.woff2> --unicodes="U+2190-21FF,U+2200-22FF,U+25A0-25FF,U+2713-2717,U+2605-2606,U+2B05-2B07" \
          --flavor=woff2 --layout-features= --no-hinting --output-file=noto-sans-math-symbols-400-normal.woff2
EXTEND  Another symbol range: widen --unicodes here AND the unicode-range of the 8 "Symbols fallback" rules at the top of ../../fonts.css (same list).
