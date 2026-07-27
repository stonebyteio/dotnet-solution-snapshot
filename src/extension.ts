import * as vscode from 'vscode';
import {
  ProjectInfo,
  SolutionInfo,
  applyCentralVersions,
  parseCentralPackageVersions,
  parseProject,
  parseSolution,
  parseSolutionX
} from './parser';
import { renderSnapshot } from './render';

const CONFIG_SECTION = 'dotnetSolutionSnapshot';

function excludePattern(): string {
  const config = vscode.workspace.getConfiguration(CONFIG_SECTION);
  const globs = config.get<string[]>('exclude') ?? [];
  return globs.length > 0 ? `{${globs.join(',')}}` : '';
}

async function readText(uri: vscode.Uri): Promise<string> {
  const bytes = await vscode.workspace.fs.readFile(uri);
  return new TextDecoder('utf-8').decode(bytes).replace(/^\uFEFF/, '');
}

function relativePath(uri: vscode.Uri): string {
  return vscode.workspace.asRelativePath(uri, false).replace(/\\/g, '/');
}

async function collectSnapshot(
  token: vscode.CancellationToken
): Promise<{ solutions: SolutionInfo[]; projects: ProjectInfo[]; cpm: boolean }> {
  const config = vscode.workspace.getConfiguration(CONFIG_SECTION);
  const wantedProperties = config.get<string[]>('includeProperties') ?? [];
  const maxProjects = config.get<number>('maxProjects') ?? 300;
  const exclude = excludePattern();

  const projectUris = await vscode.workspace.findFiles(
    '**/*.{csproj,fsproj,vbproj}',
    exclude,
    maxProjects,
    token
  );
  const solutionUris = await vscode.workspace.findFiles('**/*.{sln,slnx}', exclude, 50, token);
  const cpmUris = await vscode.workspace.findFiles('**/Directory.Packages.props', exclude, 5, token);

  const projects: ProjectInfo[] = [];
  for (const uri of projectUris) {
    if (token.isCancellationRequested) {
      break;
    }
    try {
      projects.push(parseProject(relativePath(uri), await readText(uri), wantedProperties));
    } catch {
      // A single unreadable project must not abort the whole snapshot.
    }
  }
  projects.sort((a, b) => a.path.localeCompare(b.path));

  const solutions: SolutionInfo[] = [];
  for (const uri of solutionUris) {
    try {
      const text = await readText(uri);
      const path = relativePath(uri);
      solutions.push(
        path.toLowerCase().endsWith('.slnx')
          ? parseSolutionX(path, text)
          : parseSolution(path, text)
      );
    } catch {
      // Ignore unreadable solution files.
    }
  }
  solutions.sort((a, b) => a.path.localeCompare(b.path));

  const central = new Map<string, string>();
  for (const uri of cpmUris) {
    try {
      for (const [id, version] of parseCentralPackageVersions(await readText(uri))) {
        central.set(id, version);
      }
    } catch {
      // Ignore unreadable props files.
    }
  }
  applyCentralVersions(projects, central);

  return { solutions, projects, cpm: central.size > 0 };
}

async function buildMarkdown(): Promise<string | undefined> {
  const folders = vscode.workspace.workspaceFolders;
  if (!folders || folders.length === 0) {
    void vscode.window.showWarningMessage(
      'Solution Snapshot: open a folder or workspace containing a .NET solution first.'
    );
    return undefined;
  }

  return vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title: 'Solution Snapshot: scanning projects…',
      cancellable: true
    },
    async (_progress, token) => {
      const { solutions, projects, cpm } = await collectSnapshot(token);
      if (token.isCancellationRequested) {
        return undefined;
      }
      if (projects.length === 0 && solutions.length === 0) {
        void vscode.window.showWarningMessage(
          'Solution Snapshot: no .sln, .slnx or project files found in this workspace.'
        );
        return undefined;
      }
      return renderSnapshot({
        workspaceName: folders[0].name,
        generatedOn: new Date().toISOString().slice(0, 10),
        solutions,
        projects,
        centralPackageManagement: cpm
      });
    }
  );
}

export function activate(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    vscode.commands.registerCommand('dotnetSolutionSnapshot.openDocument', async () => {
      const markdown = await buildMarkdown();
      if (!markdown) {
        return;
      }
      const document = await vscode.workspace.openTextDocument({
        content: markdown,
        language: 'markdown'
      });
      await vscode.window.showTextDocument(document, { preview: false });
    }),
    vscode.commands.registerCommand('dotnetSolutionSnapshot.copyToClipboard', async () => {
      const markdown = await buildMarkdown();
      if (!markdown) {
        return;
      }
      await vscode.env.clipboard.writeText(markdown);
      void vscode.window.showInformationMessage('Solution Snapshot: Markdown copied to clipboard.');
    })
  );
}

export function deactivate(): void {
  // Nothing to clean up.
}
