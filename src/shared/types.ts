export type AnnotationKind = "highlight";

export interface TextQuoteSelector {
  exact: string;
  prefix: string;
  suffix: string;
  occurrence?: number;
  start?: number;
}

export interface Annotation {
  id: string;
  kind: AnnotationKind;
  selector: TextQuoteSelector;
  color: string;
  createdAt: number;
}

export interface Doodle {
  id: string;
  name: string;
  page: string;
  createdAt: number;
  modifiedAt: number;
  annotations: Annotation[];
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
  | { kind: "highlight"; selector: TextQuoteSelector };

export type WorkspaceResponse = { state: PageState } | { error: string };
