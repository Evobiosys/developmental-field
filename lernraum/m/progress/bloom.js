// SPDX-License-Identifier: LicenseRef-AMPL-1.0 OR AGPL-3.0-or-later
// The growth picture: a bloom whose petals open with readiness (soft petals, violet on cream).
// petalsFor() is pure geometry (node-tested); drawBloom() turns it into an SVG. Procedural, no clip-art, no emoji.
// Mayer coherence / Kosslyn R7: the picture carries one number only (the same one as the headline), nothing decorative besides it.

const SVG = "http://www.w3.org/2000/svg";
const PETALS_PER_RING = 8;
const CENTRE = 100; // viewBox 0 0 200 200

/** Petal list for a readiness 0..1 (clamped): outer ring first. length/width in viewBox units, angle in degrees from "up". */
export function petalsFor(readiness) {
  const open = Number.isFinite(readiness) ? Math.min(1, Math.max(0, readiness)) : 0;
  const petals = [];
  for (let i = 0; i < PETALS_PER_RING; i += 1) {
    petals.push({ ring: "outer", angle: (360 / PETALS_PER_RING) * i, length: 12 + 70 * open, width: 6 + 14 * open, opacity: 0.35 + 0.4 * open });
  }
  for (let i = 0; i < PETALS_PER_RING; i += 1) {
    petals.push({ ring: "inner", angle: (360 / PETALS_PER_RING) * (i + 0.5), length: 8 + 40 * open, width: 5 + 9 * open, opacity: 0.5 + 0.45 * open });
  }
  return petals;
}

/** One petal as a closed teardrop path pointing up from the centre, then rotated by `angle`. */
function petalPath(length, width) {
  const tip = CENTRE - length;
  return `M${CENTRE} ${CENTRE} C${CENTRE - width} ${CENTRE - length * 0.35} ${CENTRE - width * 0.7} ${tip + length * 0.2} ${CENTRE} ${tip} `
    + `C${CENTRE + width * 0.7} ${tip + length * 0.2} ${CENTRE + width} ${CENTRE - length * 0.35} ${CENTRE} ${CENTRE}Z`;
}

/** Builds the <svg>. label = the aria-label (the percentage, said in words by the page). Colours are theme variables. */
export function drawBloom(readiness, label) {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", "0 0 200 200");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", label);
  svg.classList.add("bloom");
  for (const petal of petalsFor(readiness)) {
    // the rotation sits on a wrapper <g> so the CSS unfolding animation (transform: scale) on the path cannot replace it
    const group = document.createElementNS(SVG, "g");
    group.setAttribute("transform", `rotate(${petal.angle} ${CENTRE} ${CENTRE})`);
    const path = document.createElementNS(SVG, "path");
    path.setAttribute("d", petalPath(petal.length, petal.width));
    path.setAttribute("class", `petal ${petal.ring}`);
    path.setAttribute("fill-opacity", String(petal.opacity));
    group.append(path);
    svg.append(group);
  }
  const heart = document.createElementNS(SVG, "circle");
  heart.setAttribute("cx", String(CENTRE));
  heart.setAttribute("cy", String(CENTRE));
  heart.setAttribute("r", "7");
  heart.setAttribute("class", "heart");
  svg.append(heart);
  return svg;
}
