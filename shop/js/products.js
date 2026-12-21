export const products = [
  {
    id: 'mug',
    name: 'Fernhill Mug',
    category: 'Mug',
    price: 1800,
    stock: 12,
    image: './assets/mug.svg',
    tone: 'sage',
    alt: 'Clay mug with a green glaze and a rounded handle',
    description: 'A generous wheel-thrown cup with a thumb-rest handle and a soft green glaze. Holds a full cup of tea or coffee.'
  },
  {
    id: 'bowl',
    name: 'Harvest Bowl',
    category: 'Bowl',
    price: 2200,
    stock: 6,
    image: './assets/bowl.svg',
    tone: 'clay',
    alt: 'Wide clay bowl with a pale rim and green glazed inside',
    description: 'A deep everyday bowl for porridge, soup or pasta. The pale rim shows the warm toasted clay beneath the glaze.'
  },
  {
    id: 'vase',
    name: 'Meadow Vase',
    category: 'Vase',
    price: 4200,
    stock: 4,
    image: './assets/vase.svg',
    tone: 'mist',
    alt: 'Tall green glazed vase with a narrow neck',
    description: 'A balanced stoneware vase with a narrow neck for garden stems. Dipped in a deep green glaze that pools towards the base.'
  },
  {
    id: 'jug',
    name: 'Orchard Jug',
    category: 'Jug',
    price: 3600,
    stock: 5,
    image: './assets/jug.svg',
    tone: 'sage',
    alt: 'Clay jug with a pouring lip and a large looped handle',
    description: 'A sturdy pouring jug for water, milk or flowers. The handle is pulled by hand, so each one has its own gentle curve.'
  },
  {
    id: 'plate',
    name: 'Sunday Plate',
    category: 'Plate',
    price: 2500,
    stock: 8,
    image: './assets/plate.svg',
    tone: 'clay',
    alt: 'Round plate with a pale glaze and a clay coloured rim',
    description: 'A wide dinner plate with a softly raised rim. Glazed in cool off-white with a band of raw clay around the edge.'
  },
  {
    id: 'planter',
    name: 'Window Planter',
    category: 'Planter',
    price: 2900,
    stock: 3,
    image: './assets/planter.svg',
    tone: 'mist',
    alt: 'Clay planter holding a small leafy green plant',
    description: 'A footed planter for herbs and small houseplants. It has a drainage hole and a matching saucer tucked underneath.'
  },
  {
    id: 'teapot',
    name: 'Studio Teapot',
    category: 'Teapot',
    price: 4800,
    stock: 2,
    image: './assets/teapot.svg',
    tone: 'sage',
    alt: 'Round clay teapot with a short spout and green lid knob',
    description: 'A round two-cup teapot with a short spout that pours cleanly. Finished in a warm clay glaze with deep green details.'
  },
  {
    id: 'egg-cup',
    name: 'Speckled Egg Cup',
    category: 'Egg cup',
    price: 1400,
    stock: 9,
    image: './assets/egg-cup.svg',
    tone: 'clay',
    alt: 'Small green egg cup holding a pale speckled egg',
    description: 'A cheerful little egg cup with a broad foot and a glossy green cup. The speckles come from the clay body itself.'
  },
  {
    id: 'candle-holder',
    name: 'Evening Candle Holder',
    category: 'Candle holder',
    price: 1700,
    stock: 7,
    image: './assets/candle-holder.svg',
    tone: 'mist',
    alt: 'Clay candle holder with a green dish and a lit candle',
    description: 'A simple candlestick with a wide drip dish. Made to hold a standard taper candle and bring a warm glow to the table.'
  }
];

export function getProduct(id) {
  return products.find((product) => product.id === id) || null;
}
