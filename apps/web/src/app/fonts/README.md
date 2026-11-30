# Bundled fonts

`inter-latin.woff2` (Inter, variable weight 300-600) and `jetbrains-mono-latin.woff2`
(JetBrains Mono, variable weight 400-500), latin subset only, taken from Google Fonts
(Inter v20, JetBrains Mono v24). Both are licensed under the SIL Open Font License 1.1.

Why they are bundled: `next/font/google` downloads fonts during `next build`, and on
2026-11-30 that step failed intermittently on Vercel under Turbopack
("Can't resolve '@vercel/turbopack-next/internal/font/google/font'") with the same
unchanged code that built fine a minute later. A font file in the repo cannot fail a build.

To change a font: replace the file and keep the `weight` range in `layout.tsx` in step.
