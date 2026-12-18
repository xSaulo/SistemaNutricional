import type { LearningCategory } from '@sn/shared';
import { BookOpen, Dumbbell, GlassWater, Hand, type LucideIcon, Scale } from 'lucide-react';

/** Ícono de cada tema de las guías, para las listas del equipo y del portal. */
export const GUIDE_CATEGORY_ICON: Record<LearningCategory, LucideIcon> = {
  food_weighing: Scale,
  portion_guide: Hand,
  hydration: GlassWater,
  training: Dumbbell,
  general: BookOpen,
};
