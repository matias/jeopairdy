import type { GameConfig } from '../../shared/types';
export type Pair = { clue: string; answer: string };
export type Grid = { name: string; clues: Pair[] }[];
export type Final = Pair & { category: string };
export type Draft = {
  legacyLength?: boolean; // Offline replay of pipeline 3 only.
  topics: string;
  difficulty: string;
  source: string;
  feedback: string;
  sample?: Grid;
  reviewFirst?: boolean;
  reviewSecond?: boolean;
  reviewStart?: number;
  awaitingApproval?: boolean;
  previousBoard?: Grid;
  variety?: { avoid: string[]; angle: string };
  spentTokens?: number;
  rounds: Grid[];
  final?: Final;
  notes: string[];
  reviews?: ('checked' | 'fixing' | 'checking' | 'warning' | 'skipped')[][];
  finalPreview?: Final;
  pending?: Grid;
  candidates?: Final[];
  recommended?: number;
  selectedFinal?: number;
  finalReviews?: Record<
    number,
    { mark: 'checked' | 'warning'; notes: string[] }
  >;
  finalNotesStart?: number;
};
export const empty = (): Draft => ({
  topics: '',
  difficulty: 'Mixed group of adults',
  source: '',
  feedback: '',
  rounds: [],
  notes: [],
});
function required(x: unknown) {
  if (typeof x !== 'string' || !x.trim() || x.length > 2000)
    throw Error(
      'Missing or invalid text. Check the clue, answer and category.',
    );
  return x.trim();
}
export function pair(x: Pair): Pair {
  return { clue: required(x?.clue), answer: required(x?.answer) };
}
export function grid(x: Grid, count = 5): Grid {
  if (!Array.isArray(x) || x.length !== 6)
    throw Error('Expected six categories.');
  return x.map((c) => {
    if (!Array.isArray(c?.clues) || c.clues.length !== count)
      throw Error('Expected ' + count + ' clues per category.');
    return { name: required(c.name), clues: c.clues.map(pair) };
  });
}
export function final(x: Final) {
  return { ...pair(x), category: required(x.category) };
}
export function normalize(input: GameConfig): GameConfig {
  function round(key: 'jeopardy' | 'doubleJeopardy') {
    const categories = grid(input[key]?.categories);
    return {
      round: key,
      categories: categories.map((c, i) => ({
        id: key + i,
        name: c.name,
        clues: c.clues.map((p, j) => ({
          ...p,
          id: key + i + '-' + j,
          category: c.name,
          value: (j + 1) * (key === 'jeopardy' ? 200 : 400),
          revealed: false,
          answered: false,
        })),
      })),
    };
  }
  return {
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    metadata: {
      ...(input?.metadata?.name?.trim() && {
        name: required(input.metadata.name),
      }),
      topics: required(input?.metadata?.topics || 'Imported game'),
      difficulty: required(input?.metadata?.difficulty || 'Mixed'),
    },
    jeopardy: round('jeopardy'),
    doubleJeopardy: round('doubleJeopardy'),
    finalJeopardy: final(input.finalJeopardy),
  };
}
export function compile(d: Draft) {
  return normalize({
    metadata: { topics: d.topics, difficulty: d.difficulty },
    jeopardy: { categories: d.rounds[0] },
    doubleJeopardy: { categories: d.rounds[1] },
    finalJeopardy: d.final,
  } as GameConfig);
}
export const allPairs = (g: GameConfig) =>
  [...g.jeopardy.categories, ...g.doubleJeopardy.categories]
    .flatMap((c) => c.clues as Pair[])
    .concat(g.finalJeopardy);
export function example() {
  const cats =
    `Night sky|Our nearest star/Sun|Planet known for the Great Red Spot/Jupiter|Our galaxy/Milky Way|First human to orbit Earth/Yuri Gagarin|Moon home to the Sea of Tranquility/Earth's Moon
On the map|Boot-shaped European country/Italy|River through Paris/Seine|Capital of Canada/Ottawa|Strait dividing Istanbul/Bosporus|Landlocked kingdom inside South Africa/Lesotho
In the kitchen|Main ingredient in guacamole/Avocado|Grain used in risotto/Rice|Legume in traditional hummus/Chickpea|Spice harvested from crocus stigmas/Saffron|Mother sauce made of milk and white roux/Béchamel
Animals|Largest living land animal/African elephant|Bird used as a symbol of peace/Dove|Only mammals capable of sustained powered flight/Bats|Egg-laying mammal with a ducklike bill/Platypus|Striped-legged forest relative of the giraffe/Okapi
By the numbers|Sides of a hexagon/6|Squares on a chessboard/64|Smallest prime number/2|Degrees in a triangle on a plane/180|Number of faces on an icosahedron/20
In print|Author of Hamlet/William Shakespeare|Baker Street detective/Sherlock Holmes|Author of Pride and Prejudice/Jane Austen|Captain who hunts a white whale/Ahab|Fictional town of One Hundred Years of Solitude/Macondo
Color theory|Mix blue and yellow paint to get this/Green|Color of ripe cranberries/Red|RGB primary absent from pure cyan/Red light|Complement of blue on a traditional artist wheel/Orange|Purple dye once prized by Roman emperors/Tyrian purple
Time travelers|Century in which 1776 falls/18th|Year the Berlin Wall fell/1989|Empire ruled by Mansa Musa/Mali|Site of Napoleon’s final defeat/Waterloo|Treaty city that ended the US Revolutionary War in 1783/Paris
Elements|Metal with symbol Au/Gold|Most abundant gas in Earth's atmosphere/Nitrogen|Liquid metal in old thermometers/Mercury|Element named after the country of Marie Curie’s birth/Polonium|Lightest noble gas/Helium
World capitals|Japan's capital/Tokyo|Capital on the Tiber/Rome|Capital of Kenya/Nairobi|Capital of New Zealand/Wellington|Capital on the Daugava in Latvia/Riga
Fine art|Painter of the Mona Lisa/Leonardo da Vinci|Dutch artist who painted The Starry Night/Vincent van Gogh|Artist behind the melting clocks of The Persistence of Memory/Salvador Dalí|Artist who painted Guernica/Pablo Picasso|Sculptor of The Burghers of Calais/Auguste Rodin
Word play|Palindrome meaning midday/Noon|Silent letter in knife/K|Anagram of listen meaning quiet/Silent|Term for words like pair and pear/Homophones|Figure of speech in deafening silence/Oxymoron`
      .split('\n')
      .map((line) => {
        const [name, ...rest] = line.split('|');
        return {
          name,
          clues: rest.map((item) => {
            const [clue, answer] = item.split('/');
            return { clue, answer };
          }),
        };
      });
  return compile({
    ...empty(),
    topics: 'Around the table',
    rounds: [cats.slice(0, 6), cats.slice(6)],
    final: {
      category: 'Names on the map',
      clue: 'This South American country takes its name from an imaginary line that also crosses its island province in the Pacific.',
      answer: 'Ecuador',
    },
  });
}
