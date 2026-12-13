'use strict';

/**
 * Single source of truth for photography presets. Served to the frontend via
 * GET /api/styles and used by the prompt builder, so cards always match prompts.
 */

const CATEGORIES = [
  'Rings',
  'Necklaces',
  'Earrings',
  'Bracelets',
  'Bangles',
  'Pendants',
  'Chains',
  'Jewellery Sets',
  'Bridal Jewellery',
  'Other',
];

const MATERIALS = [
  'Yellow Gold',
  'Rose Gold',
  'White Gold',
  'Silver',
  'Platinum',
  'Diamond',
  'Gemstone',
  'Mixed Material',
  'Unknown',
];

const LIGHTING = [
  'Auto (match style)',
  'Soft Studio',
  'Natural Daylight',
  'Dramatic Lighting',
  'Warm Luxury',
  'High-Key Lighting',
  'Low-Key Lighting',
];

const BACKGROUNDS = [
  'Auto (match style)',
  'Pure White',
  'Cream',
  'Beige Stone',
  'Marble',
  'Black Velvet',
  'Wooden Surface',
  'Floral',
  'Custom Background',
];

const COMPOSITIONS = [
  'Centred hero shot',
  'Top-down flat lay',
  'Three-quarter angle',
  'Close-up detail',
  'Editorial negative space',
  'Grouped set arrangement',
];

const ASPECT_RATIOS = [
  { id: '1:1', label: '1:1', sub: 'Square', w: 1, h: 1 },
  { id: '4:5', label: '4:5', sub: 'Portrait', w: 4, h: 5 },
  { id: '3:4', label: '3:4', sub: 'Portrait', w: 3, h: 4 },
  { id: '9:16', label: '9:16', sub: 'Story', w: 9, h: 16 },
  { id: '16:9', label: '16:9', sub: 'Landscape', w: 16, h: 9 },
];

const STYLES = [
  {
    id: 'white-studio',
    name: 'White Studio',
    purpose: 'E-commerce catalogue',
    thumb: '/assets/styles/white-studio.jpg',
    accent: '#F2F2F2',
    scene:
      'pure seamless white studio background with an infinite seamless sweep, professional softbox lighting from large rectangular softboxes, accurate true-to-life product presentation, a soft natural contact shadow under the jewellery, crisp sharp detail, balanced controlled reflections on the metal, clean centred commercial composition',
  },
  {
    id: 'luxury-beige',
    name: 'Luxury Beige',
    purpose: 'Premium brand photography',
    thumb: '/assets/styles/luxury-beige.jpg',
    accent: '#E8DFD2',
    scene:
      'warm beige editorial environment with a travertine or cream stone surface, soft diffused natural window light falling from the side, long elegant soft shadows, sophisticated understated styling with minimal stone props, premium jewellery brand campaign aesthetic',
  },
  {
    id: 'black-velvet',
    name: 'Black Velvet',
    purpose: 'Luxury advertising',
    thumb: '/assets/styles/black-velvet.jpg',
    accent: '#1B1B1D',
    scene:
      'deep black velvet surface with rich soft nap texture, controlled dramatic directional lighting with a single refined key light, subtle rim light on the metal edges, deep shadows, refined mirror-like reflections, rich contrast, high-end luxury advertising presentation',
  },
  {
    id: 'marble-studio',
    name: 'Marble Studio',
    purpose: 'Premium catalogue',
    thumb: '/assets/styles/marble-studio.jpg',
    accent: '#DEDAD2',
    scene:
      'cream marble slab background with natural soft grey veining, visible polished stone surface texture, soft daylight from a large diffused source, elegant gentle shadows, minimal uncluttered composition with generous breathing space',
  },
  {
    id: 'floral-lifestyle',
    name: 'Floral Lifestyle',
    purpose: 'Romantic campaigns',
    thumb: '/assets/styles/floral-lifestyle.jpg',
    accent: '#E7D6D6',
    scene:
      'carefully selected fresh flowers in soft blush, white and muted green tones arranged organically around the jewellery, elegant organic composition with shallow depth of field, soft natural lighting, romantic premium editorial photography',
  },
  {
    id: 'wedding-campaign',
    name: 'Wedding Campaign',
    purpose: 'Bridal and festive',
    thumb: '/assets/styles/wedding-campaign.jpg',
    accent: '#EADFD6',
    scene:
      'refined wedding-inspired environment with ivory silk, delicate lace and white roses, rich but controlled decorative elements, elegant warm lighting with gentle glow, premium bridal editorial presentation',
  },
  {
    id: 'macro',
    name: 'Macro Photography',
    purpose: 'Close-up detail',
    thumb: '/assets/styles/macro.jpg',
    accent: '#C9C3BC',
    scene:
      'extreme macro jewellery photography, very close framing filling the frame with the jewellery, razor sharp gemstone facet detail and visible fine metal texture, controlled specular highlights, professional 100mm macro jewellery lens appearance with shallow depth of field falloff',
  },
  {
    id: 'model',
    name: 'Model Photography',
    purpose: 'Worn on model',
    thumb: '/assets/styles/model.jpg',
    accent: '#D9C4B4',
    scene:
      'realistic human model wearing the jewellery, elegant cropped fashion editorial composition focusing on the jewellery and the skin area where it is worn, natural believable skin texture with fine detail, elegant soft lighting, premium magazine fashion photography',
    note: 'Model imagery is a creative mockup. AI may reinterpret how the piece sits on the body.',
  },
  {
    id: 'minimal-luxury',
    name: 'Minimal Luxury',
    purpose: 'Minimal brand visuals',
    thumb: '/assets/styles/minimal-luxury.jpg',
    accent: '#EDEBE6',
    scene:
      'clean neutral warm-grey background, one minimal geometric pedestal or no props at all, subtle soft directional shadow, generous negative space, elegant restrained composition with the jewellery as the single hero subject, premium minimal brand visual',
  },
  {
    id: 'festive-campaign',
    name: 'Festive Campaign',
    purpose: 'Seasonal marketing',
    thumb: '/assets/styles/festive-campaign.jpg',
    accent: '#6E3A2E',
    scene:
      'sophisticated festive environment with refined seasonal decorative details such as subtle warm fairy-light bokeh, dark green foliage or gold accents, rich warm lighting with controlled highlights, premium commercial campaign composition without clutter',
  },
];

const LIGHTING_TEXT = {
  'Soft Studio': 'large soft softbox studio lighting, even wrap-around illumination, gentle falloff, neutral white balance',
  'Natural Daylight': 'soft natural daylight from a large window, gentle directional shadows, slightly warm neutral white balance',
  'Dramatic Lighting': 'dramatic directional lighting with a strong key light, deep controlled shadows, bright specular highlights on the metal',
  'Warm Luxury': 'warm golden luxury lighting with a soft amber glow, rich highlights, cosy premium mood',
  'High-Key Lighting': 'high-key lighting, bright airy exposure, minimal shadows, clean luminous whites',
  'Low-Key Lighting': 'low-key lighting, deep dark background, precise rim and accent lights sculpting the jewellery',
  'Auto (match style)': 'lighting that best suits the selected photography style',
};

const BACKGROUND_TEXT = {
  'Pure White': 'a pure white seamless background',
  Cream: 'a soft cream ivory background',
  'Beige Stone': 'a warm beige natural stone surface',
  Marble: 'a cream marble surface with subtle veining',
  'Black Velvet': 'a deep black velvet surface',
  'Wooden Surface': 'a refined dark walnut wooden surface',
  Floral: 'a tasteful arrangement of fresh flowers and greenery',
  'Custom Background': 'the background described in the user instructions',
  'Auto (match style)': '',
};

const COMPOSITION_TEXT = {
  'Centred hero shot': 'the jewellery centred as a single hero subject, straight-on camera angle, symmetrical balanced framing',
  'Top-down flat lay': 'a top-down flat lay camera angle looking directly down at the jewellery',
  'Three-quarter angle': 'a three-quarter angled camera view that shows the depth and profile of the piece',
  'Close-up detail': 'a close-up framing that emphasises the craftsmanship detail of the piece',
  'Editorial negative space': 'off-centre editorial framing with deliberate negative space for copy',
  'Grouped set arrangement': 'an ordered arrangement showing the complete set or multiple matching pieces',
};

module.exports = {
  CATEGORIES,
  MATERIALS,
  LIGHTING,
  BACKGROUNDS,
  COMPOSITIONS,
  ASPECT_RATIOS,
  STYLES,
  LIGHTING_TEXT,
  BACKGROUND_TEXT,
  COMPOSITION_TEXT,
};
