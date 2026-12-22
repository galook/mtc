import type { Bend } from './bend';
import CREDITS from './bends/credits.json';
import SHAPES from './bends/shapes.json';

/** The built-in bends with their outlines, made by tools/cards.ts together with the pictures. */
export interface Listed extends Bend { id: string }
export const LISTED = SHAPES as Listed[];
const FILES = import.meta.glob<string>('./bends/*.webp', { eager: true, query: '?url', import: 'default' });
/** Address of a built-in bend's picture, if one has been made. */
export const picture = (id: string): string | undefined => FILES[`./bends/${id}.webp`];
/** Whose data the pictures are made of. */
export const CREDIT = CREDITS.join(' · ');
