import type { FoodGroupCode } from '@sn/shared';
import {
  Apple,
  Banana,
  Bean,
  Beef,
  Candy,
  Carrot,
  Cherry,
  Citrus,
  Coffee,
  Cookie,
  Croissant,
  CupSoda,
  Droplet,
  Drumstick,
  Egg,
  Fish,
  GlassWater,
  Grape,
  Ham,
  LeafyGreen,
  type LucideIcon,
  Milk,
  Nut,
  Salad,
  Sandwich,
  Shrimp,
  Soup,
  Utensils,
  Wheat,
} from 'lucide-react';
import { cn } from '@/lib/cn';

/**
 * Ícono de cada alimento en el checklist del portal (D163). Primero por
 * palabras del nombre (huevo, pollo, banano…); si no hay una conocida, por el
 * grupo de intercambio del alimento. Solo íconos de la app y colores del tema.
 */
type Look = { icon: LucideIcon; tone: string };

const TONES = {
  green: 'bg-accent-soft text-accent-soft-foreground',
  amber: 'bg-warning-soft text-warning-soft-foreground',
  blue: 'bg-info-soft text-info-soft-foreground',
  violet: 'bg-violet-soft text-violet-soft-foreground',
  red: 'bg-attention-soft text-attention-soft-foreground',
  muted: 'bg-muted text-muted-foreground',
} as const;

/** Palabras del nombre (sin tildes) y su ícono. El orden importa: lo más específico primero. */
const BY_WORD: Array<[RegExp, Look]> = [
  [/\bhuevo|clara de huevo|omelet|tortilla de huevo/, { icon: Egg, tone: TONES.amber }],
  [/\bpollo|pavo|muslo|pechuga|ala de/, { icon: Drumstick, tone: TONES.amber }],
  [/\bcamaron|langost|marisco|pulpo|calamar/, { icon: Shrimp, tone: TONES.red }],
  [/\bpescado|atun|salmon|tilapia|sardina|bacalao|corvina|pargo|trucha/, { icon: Fish, tone: TONES.blue }],
  [/\bjamon|tocino|chorizo|salchich|mortadela/, { icon: Ham, tone: TONES.red }],
  [/\bres\b|carne|bistec|lomo|cerdo|chuleta|molida|higado/, { icon: Beef, tone: TONES.red }],
  [/\bleche|yogur|kefir|queso|natilla|requeson|cuajada/, { icon: Milk, tone: TONES.blue }],
  [/\bcafe|\bte\b|infusion/, { icon: Coffee, tone: TONES.amber }],
  [/\bagua\b/, { icon: GlassWater, tone: TONES.blue }],
  [/\bjugo|refresco|batido|licuado|gaseosa/, { icon: CupSoda, tone: TONES.amber }],
  [/\bsopa|caldo|crema de/, { icon: Soup, tone: TONES.amber }],
  [/\bsandwich|emparedado|wrap/, { icon: Sandwich, tone: TONES.amber }],
  [/\bpan\b|pan integral|bollo|croissant|galleta salada|tostada/, { icon: Croissant, tone: TONES.amber }],
  [/\bgalleta|queque|pastel|reposteria/, { icon: Cookie, tone: TONES.amber }],
  [/\barroz|avena|trigo|cereal|granola|pasta|fideo|espagueti|tortilla|maiz|harina|quinoa|cuscus|elote/, { icon: Wheat, tone: TONES.amber }],
  [/\bfrijol|garbanzo|lenteja|arveja|soya|tofu|edamame|gallo pinto/, { icon: Bean, tone: TONES.violet }],
  [/\bbanano|platano|guineo/, { icon: Banana, tone: TONES.amber }],
  [/\bnaranja|mandarina|limon|toronja|lima\b/, { icon: Citrus, tone: TONES.amber }],
  [/\buva|pasas/, { icon: Grape, tone: TONES.violet }],
  [/\bfresa|cereza|mora|frambuesa|arandano|frutos rojos/, { icon: Cherry, tone: TONES.red }],
  [/\bmanzana|pera|durazno|melocoton|mango|papaya|pina|sandia|melon|kiwi|guayaba|cas\b|fruta/, { icon: Apple, tone: TONES.green }],
  [/\bzanahoria|ayote|zapallo|calabaza|camote|remolacha/, { icon: Carrot, tone: TONES.amber }],
  [/\blechuga|espinaca|ensalada|repollo|kale|acelga|arugula|berro/, { icon: Salad, tone: TONES.green }],
  [/\bbrocoli|coliflor|chayote|pepino|tomate|vainica|zucchini|pipian|chile|cebolla|vegetal|verdura|hongo|esparrago/, { icon: LeafyGreen, tone: TONES.green }],
  [/\baguacate/, { icon: LeafyGreen, tone: TONES.green }],
  [/\balmendra|mani|nuez|nueces|maranon|pistacho|semilla|chia|linaza|mantequilla de mani/, { icon: Nut, tone: TONES.amber }],
  [/\baceite|mantequilla|margarina|mayonesa/, { icon: Droplet, tone: TONES.amber }],
  [/\bazucar|miel|chocolate|dulce|mermelada|helado|gelatina/, { icon: Candy, tone: TONES.violet }],
  [/\bpapa|yuca|tiquisque|name|malanga/, { icon: Soup, tone: TONES.amber }],
];

const BY_GROUP: Record<FoodGroupCode, Look> = {
  starch: { icon: Wheat, tone: TONES.amber },
  vegetable: { icon: LeafyGreen, tone: TONES.green },
  fruit: { icon: Apple, tone: TONES.green },
  dairy: { icon: Milk, tone: TONES.blue },
  dairy_reduced: { icon: Milk, tone: TONES.blue },
  dairy_whole: { icon: Milk, tone: TONES.blue },
  protein_lean: { icon: Drumstick, tone: TONES.amber },
  protein: { icon: Beef, tone: TONES.red },
  protein_high: { icon: Beef, tone: TONES.red },
  fat: { icon: Droplet, tone: TONES.amber },
  sugar: { icon: Candy, tone: TONES.violet },
};

const plain = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

export function foodLook(name: string | null | undefined, group: FoodGroupCode | null | undefined): Look {
  const n = plain(name ?? '');
  if (n) for (const [re, look] of BY_WORD) if (re.test(n)) return look;
  if (group && BY_GROUP[group]) return BY_GROUP[group];
  return { icon: Utensils, tone: TONES.muted };
}

/** Cuadrito redondeado con el ícono del alimento. */
export function FoodIcon({ name, group, className }: { name: string | null | undefined; group?: FoodGroupCode | null; className?: string }) {
  const look = foodLook(name, group);
  return (
    <span aria-hidden className={cn('grid size-11 shrink-0 place-items-center rounded-2xl', look.tone, className)}>
      <look.icon className="size-5" strokeWidth={2} />
    </span>
  );
}
