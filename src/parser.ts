/**
 * Pure parsing helpers for MSBuild project files, solution files and
 * Central Package Management. No VS Code API here on purpose: this module
 * is unit-tested with plain Node.
 */

export interface PackageRef {
  id: string;
  version?: string;
  /** true when the version comes from Directory.Packages.props (CPM) */
  central?: boolean;
}

export interface ProjectInfo {
  /** workspace-relative path, forward slashes */
  path: string;
  /** file name without extension */
  name: string;
  sdk?: string;
  targetFrameworks: string[];
  outputType?: string;
  properties: Record<string, string>;
  packages: PackageRef[];
  projectRefs: string[];
}

export interface SolutionInfo {
  path: string;
  name: string;
  /** project paths as declared inside the solution, forward slashes */
  projects: string[];
}

/** Strips XML comments so commented-out nodes are not parsed. */
export function stripComments(xml: string): string {
  return xml.replace(/<!--[\s\S]*?-->/g, '');
}

export function normalizeSlashes(p: string): string {
  return p.replace(/\\/g, '/');
}

export function baseName(p: string): string {
  const parts = normalizeSlashes(p).split('/');
  return parts[parts.length - 1] ?? p;
}

export function fileNameWithoutExtension(p: string): string {
  const file = baseName(p);
  const dot = file.lastIndexOf('.');
  return dot > 0 ? file.slice(0, dot) : file;
}

function attribute(tag: string, name: string): string | undefined {
  const match = new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`, 'i').exec(tag);
  return match ? match[1].trim() : undefined;
}

function childElement(body: string | undefined, name: string): string | undefined {
  if (!body) {
    return undefined;
  }
  const match = new RegExp(`<${name}\\s*>([\\s\\S]*?)</${name}>`, 'i').exec(body);
  return match ? match[1].trim() : undefined;
}

function firstProperty(xml: string, name: string): string | undefined {
  const match = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i').exec(xml);
  return match ? match[1].trim() : undefined;
}

function splitList(value: string | undefined): string[] {
  if (!value) {
    return [];
  }
  return value
    .split(';')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

/**
 * Matches every occurrence of an element, returning the raw tag and, for
 * non-self-closing elements, the inner body.
 */
function elements(xml: string, name: string): Array<{ tag: string; body?: string }> {
  const result: Array<{ tag: string; body?: string }> = [];
  const pattern = new RegExp(`<${name}\\b([^>]*?)(/>|>([\\s\\S]*?)</${name}>)`, 'gi');
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(xml)) !== null) {
    result.push({ tag: match[1] ?? '', body: match[3] });
  }
  return result;
}

/** Parses a .csproj / .fsproj / .vbproj file. */
export function parseProject(
  relativePath: string,
  content: string,
  wantedProperties: string[] = []
): ProjectInfo {
  const xml = stripComments(content);

  const projectTag = /<Project\b([^>]*)>/i.exec(xml);
  const sdk = projectTag ? attribute(projectTag[1], 'Sdk') : undefined;

  const frameworks = [
    ...splitList(firstProperty(xml, 'TargetFrameworks')),
    ...splitList(firstProperty(xml, 'TargetFramework'))
  ];
  const targetFrameworks = [...new Set(frameworks)];

  const properties: Record<string, string> = {};
  for (const name of wantedProperties) {
    const value = firstProperty(xml, name);
    if (value) {
      properties[name] = value;
    }
  }

  const packages: PackageRef[] = [];
  for (const element of elements(xml, 'PackageReference')) {
    const id = attribute(element.tag, 'Include') ?? attribute(element.tag, 'Update');
    if (!id) {
      continue;
    }
    const version = attribute(element.tag, 'Version') ?? childElement(element.body, 'Version');
    packages.push(version ? { id, version } : { id });
  }

  const projectRefs: string[] = [];
  for (const element of elements(xml, 'ProjectReference')) {
    const include = attribute(element.tag, 'Include');
    if (include) {
      projectRefs.push(normalizeSlashes(include));
    }
  }

  return {
    path: normalizeSlashes(relativePath),
    name: fileNameWithoutExtension(relativePath),
    sdk,
    targetFrameworks,
    outputType: firstProperty(xml, 'OutputType'),
    properties,
    packages,
    projectRefs
  };
}

/** Parses Directory.Packages.props into a package id -> version map. */
export function parseCentralPackageVersions(content: string): Map<string, string> {
  const versions = new Map<string, string>();
  const xml = stripComments(content);
  for (const element of elements(xml, 'PackageVersion')) {
    const id = attribute(element.tag, 'Include');
    const version = attribute(element.tag, 'Version') ?? childElement(element.body, 'Version');
    if (id && version) {
      versions.set(id, version);
    }
  }
  return versions;
}

/** Parses a classic .sln file, returning the project paths it declares. */
export function parseSolution(relativePath: string, content: string): SolutionInfo {
  const projects: string[] = [];
  const pattern = /^Project\("\{[^}]+\}"\)\s*=\s*"[^"]*"\s*,\s*"([^"]+)"/gm;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(content)) !== null) {
    const path = normalizeSlashes(match[1]);
    if (/\.[a-z]+proj$/i.test(path)) {
      projects.push(path);
    }
  }
  return {
    path: normalizeSlashes(relativePath),
    name: fileNameWithoutExtension(relativePath),
    projects
  };
}

/** Parses the XML .slnx solution format. */
export function parseSolutionX(relativePath: string, content: string): SolutionInfo {
  const xml = stripComments(content);
  const projects: string[] = [];
  for (const element of elements(xml, 'Project')) {
    const path = attribute(element.tag, 'Path');
    if (path && /\.[a-z]+proj$/i.test(path)) {
      projects.push(normalizeSlashes(path));
    }
  }
  return {
    path: normalizeSlashes(relativePath),
    name: fileNameWithoutExtension(relativePath),
    projects
  };
}

/**
 * Fills in versions for PackageReference entries that rely on Central Package
 * Management, marking them so the report can show where the version came from.
 */
export function applyCentralVersions(
  projects: ProjectInfo[],
  central: Map<string, string>
): void {
  if (central.size === 0) {
    return;
  }
  for (const project of projects) {
    for (const pkg of project.packages) {
      if (!pkg.version) {
        const version = central.get(pkg.id);
        if (version) {
          pkg.version = version;
          pkg.central = true;
        }
      }
    }
  }
}

export interface PackageUsage {
  id: string;
  /** version -> project names using it */
  versions: Map<string, string[]>;
  central: boolean;
}

/** Aggregates package usage across projects, sorted by package id. */
export function collectPackageUsage(projects: ProjectInfo[]): PackageUsage[] {
  const usage = new Map<string, PackageUsage>();
  for (const project of projects) {
    for (const pkg of project.packages) {
      let entry = usage.get(pkg.id);
      if (!entry) {
        entry = { id: pkg.id, versions: new Map(), central: false };
        usage.set(pkg.id, entry);
      }
      if (pkg.central) {
        entry.central = true;
      }
      const version = pkg.version ?? '(unresolved)';
      const users = entry.versions.get(version) ?? [];
      users.push(project.name);
      entry.versions.set(version, users);
    }
  }
  return [...usage.values()].sort((a, b) => a.id.localeCompare(b.id));
}

/** Packages referenced with more than one version across the workspace. */
export function findVersionConflicts(usage: PackageUsage[]): PackageUsage[] {
  return usage.filter((entry) => entry.versions.size > 1);
}
