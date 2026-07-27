import {
  PackageUsage,
  ProjectInfo,
  SolutionInfo,
  collectPackageUsage,
  findVersionConflicts
} from './parser';

export interface SnapshotInput {
  workspaceName: string;
  generatedOn: string;
  solutions: SolutionInfo[];
  projects: ProjectInfo[];
  centralPackageManagement: boolean;
}

function escapeCell(value: string): string {
  return value.replace(/\|/g, '\\|');
}

function table(headers: string[], rows: string[][]): string[] {
  const lines = [
    `| ${headers.join(' | ')} |`,
    `| ${headers.map(() => '---').join(' | ')} |`
  ];
  for (const row of rows) {
    lines.push(`| ${row.map(escapeCell).join(' | ')} |`);
  }
  return lines;
}

function joinOrDash(values: string[]): string {
  return values.length > 0 ? values.join(', ') : '—';
}

function versionSummary(entry: PackageUsage): string {
  return [...entry.versions.keys()].sort().join(', ');
}

export function renderSnapshot(input: SnapshotInput): string {
  const { workspaceName, generatedOn, solutions, projects } = input;
  const usage = collectPackageUsage(projects);
  const conflicts = findVersionConflicts(usage);
  const lines: string[] = [];

  lines.push(`# Solution snapshot — ${workspaceName}`);
  lines.push('');
  lines.push(`Generated on ${generatedOn} by Solution Snapshot for .NET.`);
  lines.push('');

  lines.push('## Summary');
  lines.push('');
  lines.push(`- Solutions: ${solutions.length}`);
  lines.push(`- Projects: ${projects.length}`);
  lines.push(`- Distinct NuGet packages: ${usage.length}`);
  lines.push(`- Central Package Management: ${input.centralPackageManagement ? 'yes' : 'no'}`);
  if (conflicts.length > 0) {
    lines.push(`- Packages with conflicting versions: ${conflicts.length}`);
  }
  lines.push('');

  if (solutions.length > 0) {
    lines.push('## Solutions');
    lines.push('');
    for (const solution of solutions) {
      lines.push(`### ${solution.name}`);
      lines.push('');
      lines.push(`\`${solution.path}\` — ${solution.projects.length} project(s)`);
      lines.push('');
      for (const project of solution.projects) {
        lines.push(`- \`${project}\``);
      }
      lines.push('');
    }
  }

  lines.push('## Projects');
  lines.push('');
  if (projects.length === 0) {
    lines.push('No project files found.');
    lines.push('');
  } else {
    lines.push(
      ...table(
        ['Project', 'Target framework(s)', 'Output', 'Packages', 'Project refs'],
        projects.map((project) => [
          project.name,
          joinOrDash(project.targetFrameworks),
          project.outputType ?? '—',
          String(project.packages.length),
          String(project.projectRefs.length)
        ])
      )
    );
    lines.push('');
  }

  return lines.concat(renderDetails(input, usage, conflicts)).join('\n');
}

function renderDetails(
  input: SnapshotInput,
  usage: PackageUsage[],
  conflicts: PackageUsage[]
): string[] {
  const lines: string[] = [];
  const { projects } = input;

  const withRefs = projects.filter((project) => project.projectRefs.length > 0);
  if (withRefs.length > 0) {
    lines.push('## Project references');
    lines.push('');
    for (const project of withRefs) {
      lines.push(`- **${project.name}** → ${project.projectRefs.map((ref) => `\`${ref}\``).join(', ')}`);
    }
    lines.push('');
  }

  if (conflicts.length > 0) {
    lines.push('## Version conflicts');
    lines.push('');
    lines.push('The same package is referenced with different versions:');
    lines.push('');
    for (const entry of conflicts) {
      lines.push(`- **${entry.id}**`);
      for (const [version, users] of [...entry.versions.entries()].sort()) {
        lines.push(`  - \`${version}\` — ${users.join(', ')}`);
      }
    }
    lines.push('');
  }

  if (usage.length > 0) {
    lines.push('## NuGet packages');
    lines.push('');
    lines.push(
      ...table(
        ['Package', 'Version(s)', 'Used by'],
        usage.map((entry) => [
          entry.central ? `${entry.id} (CPM)` : entry.id,
          versionSummary(entry),
          [...new Set([...entry.versions.values()].flat())].sort().join(', ')
        ])
      )
    );
    lines.push('');
  }

  const detailed = projects.filter(
    (project) => Object.keys(project.properties).length > 0 || project.sdk
  );
  if (detailed.length > 0) {
    lines.push('## Project details');
    lines.push('');
    for (const project of detailed) {
      lines.push(`### ${project.name}`);
      lines.push('');
      lines.push(`- Path: \`${project.path}\``);
      if (project.sdk) {
        lines.push(`- SDK: \`${project.sdk}\``);
      }
      for (const [name, value] of Object.entries(project.properties)) {
        lines.push(`- ${name}: \`${value}\``);
      }
      lines.push('');
    }
  }

  return lines;
}
