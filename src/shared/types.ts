export type AnnotationKind = "highlight";

export interface TextQuoteSelector {
  exact: string;
  prefix: string;
  suffix: string;
  occurrence?: number;
}

export interface Annotation {
  id: string;
  kind: AnnotationKind;
  selector: TextQuoteSelector;
  color: string;
  createdAt: number;
}

export interface PageState {
  enabled: boolean;
  annotations: Annotation[];
}
