import {
  type Announcements,
  closestCenter,
  closestCorners,
  type CollisionDetection,
  DndContext,
  type DragEndEvent,
  type DragOverEvent,
  DragOverlay,
  type DragStartEvent,
  KeyboardSensor,
  MeasuringStrategy,
  PointerSensor,
  pointerWithin,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import { horizontalListSortingStrategy, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { GripVertical } from 'lucide-react';
import { createContext, type HTMLAttributes, type ReactNode, useContext, useMemo, useState } from 'react';
import { cn } from '@/lib/cn';

/*
 * Tablero tipo kanban para armar rutinas y planes (D143): una biblioteca a la
 * izquierda de la que se arrastran tarjetas a columnas, tarjetas que se
 * reordenan o pasan de una columna a otra, y columnas que se reordenan.
 * Funciona con ratón, con el dedo (manteniendo presionado) y con el teclado
 * (espacio para tomar, flechas para mover, espacio para soltar).
 */

const COL = 'col:';
const BOX = 'box:';
const ITEM = 'it:';
const LIB = 'lib:';

type ActiveKind = 'column' | 'item' | 'library';
export interface ActiveDrag {
  kind: ActiveKind;
  id: string;
  payload?: unknown;
}

/** Una caja donde caen tarjetas: su id y las tarjetas que tiene, en orden. */
export interface BoardBoxModel {
  id: string;
  items: readonly string[];
}

interface BoardState {
  active: ActiveDrag | null;
  overBox: string | null;
  overItem: string | null;
}
const BoardCtx = createContext<BoardState>({ active: null, overBox: null, overItem: null });
export const useBoardState = () => useContext(BoardCtx);

const strip = (id: string | number, prefix: string) => String(id).slice(prefix.length);
const is = (id: string | number, prefix: string) => String(id).startsWith(prefix);

export interface BoardProps {
  /** Ids de las columnas, en orden (se pueden reordenar arrastrando su encabezado). */
  columns: readonly string[];
  /** Cajas visibles y sus tarjetas. */
  boxes: readonly BoardBoxModel[];
  onMoveItem: (itemId: string, toBox: string, toIndex: number) => void;
  onMoveColumn?: (from: number, to: number) => void;
  onDropLibrary: (payload: unknown, toBox: string, toIndex: number) => void;
  renderOverlay: (active: ActiveDrag) => ReactNode;
  /** Nombre de una tarjeta, una columna o algo de la biblioteca, para el lector de pantalla. */
  describe: (active: ActiveDrag) => string;
  /** La biblioteca y el tablero: todo lo que se arrastra debe quedar adentro. */
  children: ReactNode;
}

export function Board({ columns, boxes, onMoveItem, onMoveColumn, onDropLibrary, renderOverlay, describe, children }: BoardProps) {
  const [active, setActive] = useState<ActiveDrag | null>(null);
  const [overBox, setOverBox] = useState<string | null>(null);
  const [overItem, setOverItem] = useState<string | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const boxOf = useMemo(() => {
    const m = new Map<string, string>();
    for (const b of boxes) for (const i of b.items) m.set(i, b.id);
    return m;
  }, [boxes]);
  const itemsOf = useMemo(() => new Map(boxes.map((b) => [b.id, b.items])), [boxes]);

  /** Caja e índice donde caería lo que se suelta sobre `overId`. */
  const target = (overId: string | number | undefined, activeTop?: number, overTop?: number, overHeight?: number) => {
    if (overId == null) return null;
    if (is(overId, BOX)) {
      const box = strip(overId, BOX);
      return { box, index: itemsOf.get(box)?.length ?? 0 };
    }
    if (is(overId, ITEM)) {
      const item = strip(overId, ITEM);
      const box = boxOf.get(item);
      if (!box) return null;
      const list = itemsOf.get(box) ?? [];
      let index = list.indexOf(item);
      if (activeTop != null && overTop != null && overHeight != null && activeTop > overTop + overHeight / 2) index += 1;
      return { box, index };
    }
    return null;
  };

  const collision: CollisionDetection = (args) => {
    const kind = args.active.data.current?.kind as ActiveKind | undefined;
    if (kind === 'column') {
      return closestCenter({ ...args, droppableContainers: args.droppableContainers.filter((c) => is(c.id, COL)) });
    }
    const targets = args.droppableContainers.filter((c) => !is(c.id, COL) && c.id !== args.active.id);
    if (args.pointerCoordinates) {
      const within = pointerWithin({ ...args, droppableContainers: targets });
      const item = within.find((c) => is(c.id, ITEM));
      if (item) return [item];
      if (within[0]) return [within[0]];
      // La biblioteca solo cae donde está el puntero; una tarjeta busca la caja más cercana.
      if (kind === 'library') return [];
    }
    return closestCorners({ ...args, droppableContainers: targets });
  };

  const reset = () => {
    setActive(null);
    setOverBox(null);
    setOverItem(null);
  };

  const onDragStart = (e: DragStartEvent) => {
    const kind = e.active.data.current?.kind as ActiveKind;
    const prefix = kind === 'column' ? COL : kind === 'item' ? ITEM : LIB;
    setActive({ kind, id: strip(e.active.id, prefix), payload: e.active.data.current?.payload });
  };

  const onDragOver = (e: DragOverEvent) => {
    const kind = e.active.data.current?.kind as ActiveKind;
    if (kind === 'column') return;
    const t = target(e.over?.id, e.active.rect.current.translated?.top, e.over?.rect.top, e.over?.rect.height);
    setOverBox(t?.box ?? null);
    setOverItem(e.over && is(e.over.id, ITEM) ? strip(e.over.id, ITEM) : null);
    if (kind !== 'item' || !t) return;
    const id = strip(e.active.id, ITEM);
    const from = boxOf.get(id);
    // Al pasar a otra columna la tarjeta se mueve ya, para que se vea dónde queda.
    if (from && from !== t.box) onMoveItem(id, t.box, t.index);
  };

  const onDragEnd = (e: DragEndEvent) => {
    const kind = e.active.data.current?.kind as ActiveKind;
    const over = e.over?.id;
    reset();
    if (over == null) return;
    if (kind === 'column') {
      const from = columns.indexOf(strip(e.active.id, COL));
      const to = columns.indexOf(strip(over, COL));
      if (from >= 0 && to >= 0 && from !== to) onMoveColumn?.(from, to);
      return;
    }
    if (kind === 'library') {
      const t = target(over, e.active.rect.current.translated?.top, e.over?.rect.top, e.over?.rect.height);
      if (t) onDropLibrary(e.active.data.current?.payload, t.box, t.index);
      return;
    }
    const id = strip(e.active.id, ITEM);
    const box = boxOf.get(id);
    if (!box) return;
    if (is(over, ITEM)) {
      const list = itemsOf.get(box) ?? [];
      const to = list.indexOf(strip(over, ITEM));
      if (to >= 0 && to !== list.indexOf(id)) onMoveItem(id, box, to);
    }
  };

  const name = (id: string | number, data: Record<string, unknown> | undefined) => {
    const kind = data?.kind as ActiveKind | undefined;
    if (kind === undefined) return 'el elemento';
    if ((kind as string) === 'box') return 'la columna';
    const prefix = kind === 'column' ? COL : kind === 'item' ? ITEM : LIB;
    return describe({ kind, id: strip(id, prefix), payload: data?.payload });
  };
  const announcements: Announcements = {
    onDragStart: ({ active: a }) => `Tomaste ${name(a.id, a.data.current)}.`,
    onDragOver: ({ active: a, over }) => (over ? `${name(a.id, a.data.current)} está sobre ${name(over.id, over.data.current)}.` : `${name(a.id, a.data.current)} está fuera del tablero.`),
    onDragEnd: ({ active: a, over }) => (over ? `Soltaste ${name(a.id, a.data.current)} en ${name(over.id, over.data.current)}.` : `Soltaste ${name(a.id, a.data.current)} sin moverlo.`),
    onDragCancel: ({ active: a }) => `Cancelaste: ${name(a.id, a.data.current)} vuelve a su lugar.`,
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={collision}
      measuring={{ droppable: { strategy: MeasuringStrategy.Always } }}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragEnd={onDragEnd}
      onDragCancel={reset}
      accessibility={{
        announcements,
        screenReaderInstructions: {
          draggable: 'Para tomarlo presioná espacio o Enter. Movelo con las flechas y soltalo con espacio o Enter. Escape cancela.',
        },
      }}
    >
      <BoardCtx.Provider value={{ active, overBox, overItem }}>
        <SortableContext items={columns.map((c) => COL + c)} strategy={horizontalListSortingStrategy}>
          {children}
        </SortableContext>
      </BoardCtx.Provider>
      <DragOverlay dropAnimation={{ duration: 220, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' }}>
        {active ? <div className="board-lift pointer-events-none">{renderOverlay(active)}</div> : null}
      </DragOverlay>
    </DndContext>
  );
}

// -----------------------------------------------------------------------------
// Piezas
// -----------------------------------------------------------------------------

export type HandleProps = HTMLAttributes<HTMLButtonElement> & { ref?: (el: HTMLElement | null) => void };

/** Agarradera para arrastrar: solo ella toma la tarjeta, así los campos se pueden usar. */
export function DragHandle({ label, className, ...props }: HandleProps & { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      className={cn(
        'flex size-7 shrink-0 cursor-grab touch-none items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground active:cursor-grabbing',
        className,
      )}
      {...props}
    >
      <GripVertical className="size-4" aria-hidden />
    </button>
  );
}

/** Columna que se puede reordenar; el encabezado recibe la agarradera. */
export function BoardColumn({
  id,
  name,
  className,
  children,
}: {
  id: string;
  name: string;
  className?: string;
  children: (handle: HandleProps) => ReactNode;
}) {
  const s = useSortable({ id: COL + id, data: { kind: 'column', name } });
  return (
    <section
      ref={s.setNodeRef}
      aria-label={name}
      style={{ transform: CSS.Translate.toString(s.transform), transition: s.transition }}
      className={cn('flex w-72 shrink-0 flex-col rounded-2xl border bg-muted/60 transition-opacity', s.isDragging && 'opacity-40', className)}
    >
      {children({ ref: s.setActivatorNodeRef, ...s.attributes, ...s.listeners })}
    </section>
  );
}

/** Caja donde caen y se ordenan las tarjetas de una columna. */
export function BoardBox({ id, items, empty, className, children }: { id: string; items: readonly string[]; empty: ReactNode; className?: string; children: ReactNode }) {
  const { setNodeRef } = useDroppable({ id: BOX + id, data: { kind: 'box' } });
  const { active, overBox } = useBoardState();
  const receiving = active && active.kind !== 'column' && overBox === id;
  return (
    <SortableContext items={items.map((i) => ITEM + i)} strategy={verticalListSortingStrategy}>
      <div
        ref={setNodeRef}
        className={cn(
          'flex min-h-28 flex-1 flex-col gap-2 rounded-xl p-2 transition-[background-color,box-shadow] duration-200',
          receiving && 'bg-secondary/70 ring-2 ring-primary/30 ring-inset',
          className,
        )}
      >
        {children}
        {items.length === 0 && (
          <div
            className={cn(
              'flex flex-1 flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed px-3 py-6 text-center text-sm text-muted-foreground transition-colors',
              receiving && 'border-primary/50 text-primary',
            )}
          >
            {empty}
          </div>
        )}
      </div>
    </SortableContext>
  );
}

/** Tarjeta que se reordena y pasa de una columna a otra. */
export function BoardCard({ id, className, children }: { id: string; className?: string; children: (handle: HandleProps) => ReactNode }) {
  const s = useSortable({ id: ITEM + id, data: { kind: 'item' } });
  const { active, overItem } = useBoardState();
  const insertHere = active?.kind === 'library' && overItem === id;
  return (
    <div
      ref={s.setNodeRef}
      style={{ transform: CSS.Translate.toString(s.transform), transition: s.transition }}
      className={cn('board-card-in relative', s.isDragging && 'z-10 opacity-40', className)}
    >
      {insertHere && <div aria-hidden className="absolute inset-x-2 -top-1.5 h-1 rounded-full bg-primary" />}
      {children({ ref: s.setActivatorNodeRef, ...s.attributes, ...s.listeners })}
    </div>
  );
}

/** Algo de la biblioteca que se arrastra al tablero (se copia, no se mueve). */
export function LibraryItem({ id, payload, name, className, children }: { id: string; payload: unknown; name: string; className?: string; children: ReactNode }) {
  const d = useDraggable({ id: LIB + id, data: { kind: 'library', payload, name } });
  return (
    <div
      ref={d.setNodeRef}
      {...d.attributes}
      {...d.listeners}
      aria-roledescription="elemento de la biblioteca"
      className={cn(
        'cursor-grab touch-none select-none rounded-xl border bg-card transition-[box-shadow,border-color,transform,opacity] duration-150 hover:-translate-y-px hover:border-primary/40 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing',
        d.isDragging && 'opacity-50',
        className,
      )}
    >
      {children}
    </div>
  );
}

/** Mueve un elemento de una lista a otra (o dentro de la misma) por su llave. */
export function moveBetween<T extends { key: string }>(lists: T[][], fromList: number, key: string, toList: number, toIndex: number): T[][] {
  const next = lists.map((l) => [...l]);
  const from = next[fromList];
  const to = next[toList];
  if (!from || !to) return lists;
  const i = from.findIndex((x) => x.key === key);
  if (i < 0) return lists;
  const [item] = from.splice(i, 1);
  to.splice(Math.max(0, Math.min(toIndex, to.length)), 0, item!);
  return next;
}
