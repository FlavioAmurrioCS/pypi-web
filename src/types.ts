export interface Artifact {
  filename: string;
  url: string;
  requires_python: string | null;
  has_core_metadata: boolean;
  is_wheel: boolean;
  sha256: string | null;
}

export interface Package {
  name: string;
  version: string;
  summary: string | null;
  description: string | null;
  description_content_type: string | null;
  requires_dist: string[];
  requires_python: string | null;
  license: string | null;
  license_expression: string | null;
  classifier: string[];
  project_url: string[];
  body: string | null;
  is_latest: number;
  artifacts: Artifact[];
  author: string | null;
  author_email: string | null;
  keywords: string | null;
  updated_at: string | null;
}

export interface PackageSummary {
  name: string;
  version: string;
  summary: string | null;
  keywords: string | null;
}

export interface VersionSummary {
  version: string;
  is_latest: number;
}
