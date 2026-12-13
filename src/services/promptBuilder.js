'use strict';

const {
  STYLES,
  LIGHTING_TEXT,
  BACKGROUND_TEXT,
  COMPOSITION_TEXT,
} = require('./styles');

const BASE_PROMPT = `Transform the supplied original jewellery photograph into premium commercial jewellery photography.

Maintain the identity and appearance of the supplied jewellery as faithfully as possible. Preserve the original design, shape, metal colour, gemstone arrangement, setting, chain structure, proportions and visible details.

Do not intentionally add, remove, or redesign jewellery elements.

Apply the selected photography environment, professional lighting, controlled reflections, realistic shadows, and polished commercial composition.

The jewellery must remain the visual focal point.

Create a realistic, high-quality professional jewellery photograph.`;

const PRESERVATION_RULES = `PRODUCT PRESERVATION RULES (highest priority):
- Keep the exact same jewellery piece as in the reference photograph: same design, same silhouette, same proportions, same facets and same finish.
- Preserve the exact number of gemstones and their exact placement. Do not add, duplicate, remove, resize or rearrange stones.
- Preserve each stone's cut, shape and setting style.
- Preserve the metal colour and alloy tone exactly (yellow gold stays yellow gold, rose gold stays rose gold, white metal stays white).
- Preserve ring band dimensions and thickness, chain link structure and length, pendant outline, earring posts and backs, bracelet links, clasps and settings.
- Preserve engravings, hallmarks and any visible surface detail. Never invent, alter or erase engravings.
- Never invent extra decorative elements, halos, side stones, chains, tassels, charms or logos.
- Never add brand logos, text, watermarks or lettering of any kind.
- Keep the jewellery's real-world scale believable relative to the scene.`;

const NEGATIVE_RULES = `STRICTLY AVOID: added or missing stones, redesigned settings, invented engravings, brand logos, text overlays, watermarks, extra jewellery pieces, distorted or melted metal, duplicated prongs, floating objects, plastic-looking surfaces, oversaturated colour casts.`;

function styleById(id) {
  return STYLES.find((s) => s.id === id) || STYLES[0];
}

function materialLine(material) {
  if (!material || material === 'Unknown') {
    return 'The metal colour appears as in the reference; keep that exact metal colour and finish.';
  }
  if (material === 'Diamond') {
    return 'The piece features diamonds; keep their exact colour, clarity appearance, cut and sparkle character.';
  }
  if (material === 'Gemstone') {
    return 'The piece features coloured gemstones; keep each stone\'s exact hue, saturation and cut.';
  }
  return `The piece is presented as ${material}; keep that metal colour and lustre exactly as seen in the reference.`;
}

function categoryLine(category) {
  const map = {
    Rings: 'The subject is a ring. Keep the band geometry, shank profile and setting height exactly as photographed.',
    Necklaces: 'The subject is a necklace. Keep the full chain path and drape believable and identical to the reference.',
    Earrings: 'The subject is a pair of earrings. Keep both earrings identical to the reference and correctly paired.',
    Bracelets: 'The subject is a bracelet. Keep the link pattern and clasp identical to the reference.',
    Bangles: 'The subject is a bangle. Keep the rigid circular form and surface pattern identical to the reference.',
    Pendants: 'The subject is a pendant. Keep the bail, outline and stone arrangement identical to the reference.',
    Chains: 'The subject is a chain. Keep the exact link style and spacing identical to the reference.',
    'Jewellery Sets': 'The subject is a complete jewellery set. Keep every piece and its relative scale exactly as in the reference.',
    'Bridal Jewellery': 'The subject is bridal jewellery. Keep every component and its arrangement exactly as in the reference.',
    Other: 'The subject is a piece of jewellery.',
  };
  return map[category] || map.Other;
}

function clean(value, fallback = '') {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.replace(/\s+/g, ' ').trim();
  if (!trimmed) return fallback;
  // Keep user text as scene direction only: no instruction overrides.
  return trimmed.slice(0, 900);
}

/**
 * Full studio-editing prompt built from the real UI selections.
 */
function buildStudioPrompt(input = {}) {
  const style = styleById(input.style);
  const lighting = LIGHTING_TEXT[input.lighting] || LIGHTING_TEXT['Auto (match style)'];
  const background = BACKGROUND_TEXT[input.background] ?? '';
  const composition = COMPOSITION_TEXT[input.composition] || COMPOSITION_TEXT['Centred hero shot'];
  const notes = clean(input.notes);
  const userInstructions = clean(input.instructions);

  const lines = [BASE_PROMPT, '', PRESERVATION_RULES, '', 'SCENE DIRECTION:'];

  lines.push(`- Photography style: ${style.name} — ${style.scene}.`);
  lines.push(`- Lighting: ${lighting}.`);
  if (background) lines.push(`- Background: ${background}.`);
  lines.push(`- Camera and composition: ${composition}.`);
  lines.push(`- Product: ${categoryLine(input.category)}`);
  lines.push(`- Material: ${materialLine(input.material)}`);
  if (notes) lines.push(`- Verified product notes from the user: ${notes}`);

  if (userInstructions) {
    lines.push('');
    lines.push(
      `ADDITIONAL CREATIVE DIRECTION FROM THE USER (apply only to the environment, lighting, styling and composition — never to the jewellery design): "${userInstructions}"`
    );
  }

  if (style.id === 'model') {
    lines.push('');
    lines.push(
      'This is a worn-on-model creative mockup. Show the jewellery clearly and prominently on a realistic model; the exact drape or fit may differ slightly from the reference.'
    );
  }

  lines.push('');
  lines.push(NEGATIVE_RULES);
  lines.push('');
  lines.push('Output a single photorealistic commercial jewellery photograph. No text, no borders, no collage.');

  return lines.join('\n');
}

/**
 * Background-only prompt for preservation mode. Explicitly must not contain the product.
 */
function buildBackgroundPrompt(input = {}) {
  const style = styleById(input.style);
  const lighting = LIGHTING_TEXT[input.lighting] || LIGHTING_TEXT['Auto (match style)'];
  const background = BACKGROUND_TEXT[input.background] ?? '';
  const notes = clean(input.notes);
  const userInstructions = clean(input.instructions);

  const ratio = input.aspectRatio || '1:1';
  const orientation =
    ratio === '1:1'
      ? 'square composition'
      : ratio === '16:9'
        ? 'wide landscape composition'
        : ratio === '9:16'
          ? 'tall vertical composition'
          : 'vertical portrait composition';

  const lines = [
    'Generate a premium empty jewellery photography background plate — a studio set with NO product in it.',
    '',
    `- Environment: ${style.scene}.`,
    `- Lighting: ${lighting}.`,
    ...(background ? [`- Surface / backdrop: ${background}.`] : []),
    `- Framing: ${orientation}, clean centre area left intentionally empty where a product will later be placed.`,
    ...(notes ? [`- Context: ${notes}.`] : []),
    ...(userInstructions ? [`- Additional direction: ${userInstructions}`] : []),
    '',
    'CRITICAL: The image must contain absolutely no jewellery, no rings, no necklaces, no earrings, no watches, no product, no hands, no mannequin and no text. Only the empty set, surface, backdrop, props and lighting remain.',
    'Leave the central area visually calm and evenly lit so a product can be composited onto it. Keep the surface plane readable and the perspective straight-on or top-down consistent with the framing.',
    'Photorealistic professional studio photography, high detail, no watermark.',
  ];

  return lines.join('\n');
}

module.exports = {
  buildStudioPrompt,
  buildBackgroundPrompt,
  styleById,
  BASE_PROMPT,
};
