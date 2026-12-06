import type { HighlightAppearance } from "./settings";

export type AnnotationKind = "highlight" | "underline";

export interface TextQuoteSelector {
  exact: string;
  prefix: string;
  suffix: string;
  occurrence?: number;
  start?: number;
}

interface TextAnnotation {
  id: string;
  selector: TextQuoteSelector;
  color: string;
  createdAt: number;
}

export interface MarkAnnotation extends TextAnnotation {
  kind: "mark";
  doodleId: string;
  appearance: HighlightAppearance;
  note: string;
  modifiedAt: number;
  noteRevision: number;
  highlightHidden?: boolean;
}

export type Annotation = (TextAnnotation & { kind: AnnotationKind }) | MarkAnnotation;

export interface PenPoint { x: number; y: number }

export interface PenAnchor {
  selector: string;
  tag: string;
  fingerprint: string;
  width: number;
  height: number;
}

export interface PenStyle {
  strokeWidth: number;
  opacity: number;
  roughness: number;
  bowing: number;
  disableMultiStroke: boolean;
  smoothing: boolean;
}

export interface PenStroke extends PenStyle {
  id: string;
  doodleId: string;
  points: PenPoint[];
  anchored?: { anchor: PenAnchor; points: PenPoint[] };
  color: string;
  seed: number;
  createdAt: number;
}

export interface InkEdit {
  kind: "draw" | "erase";
  entries: { index: number; stroke: PenStroke }[];
  text?: TextEdit;
}

export interface TextEdit {
  kind: "text";
  added?: { index: number; annotation: Annotation }[];
  removed?: { index: number; annotation: Annotation }[];
  hidden?: { id: string; before?: boolean }[];
}

export type PenEdit = InkEdit | TextEdit;

export interface Doodle {
  id: string;
  name: string;
  page: string;
  createdAt: number;
  modifiedAt: number;
  annotations: Annotation[];
  strokes?: PenStroke[];
  penHistory?: { undo: PenEdit[]; redo: PenEdit[] };
}

export interface PageState {
  version: 2;
  activeId: string | null;
  doodles: Doodle[];
}

export type WorkspaceAction =
  | { kind: "read" | "create" }
  | { kind: "switch" | "clear"; id: string }
  | { kind: "rename"; id: string; name: string }
  | { kind: "delete"; id: string; confirmed: boolean }
  | { kind: AnnotationKind; selector: TextQuoteSelector; expectedId?: string | null; color?: string }
  | { kind: "mark"; id: string; selector: TextQuoteSelector; expectedId?: string | null; color?: string }
  | { kind: "save-mark"; doodleId: string; id: string; note: string; revision: number }
  | { kind: "unhighlight"; doodleId: string; ids: string[] }
  | { kind: "pen-draw"; id: string | null; stroke: Omit<PenStroke, "doodleId" | "createdAt"> }
  | { kind: "pen-erase"; id: string; strokeIds: string[]; annotationIds?: string[] }
  | { kind: "pen-undo" | "pen-redo"; id: string };

export type WorkspaceResponse = { state: PageState } | { error: string };
