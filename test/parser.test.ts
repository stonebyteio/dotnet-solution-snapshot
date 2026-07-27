import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import {
  applyCentralVersions,
  collectPackageUsage,
  findVersionConflicts,
  parseCentralPackageVersions,
  parseProject,
  parseSolution,
  parseSolutionX
} from '../src/parser';

const csproj = `<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <TargetFramework>net8.0</TargetFramework>
    <OutputType>Exe</OutputType>
    <Nullable>enable</Nullable>
  </PropertyGroup>
  <ItemGroup>
    <PackageReference Include="Serilog" Version="4.0.0" />
    <PackageReference Include="Dapper">
      <Version>2.1.35</Version>
    </PackageReference>
    <!-- <PackageReference Include="Ignored" Version="9.9.9" /> -->
  </ItemGroup>
  <ItemGroup>
    <ProjectReference Include="..\\Core\\Core.csproj" />
  </ItemGroup>
</Project>`;

test('parses framework, output type and properties', () => {
  const project = parseProject('src/App/App.csproj', csproj, ['Nullable', 'LangVersion']);
  assert.equal(project.name, 'App');
  assert.deepEqual(project.targetFrameworks, ['net8.0']);
  assert.equal(project.outputType, 'Exe');
  assert.equal(project.sdk, 'Microsoft.NET.Sdk');
  assert.equal(project.properties.Nullable, 'enable');
  assert.equal(project.properties.LangVersion, undefined);
});

test('reads package versions from attribute and child element', () => {
  const project = parseProject('src/App/App.csproj', csproj);
  const ids = project.packages.map((p) => p.id).sort();
  assert.deepEqual(ids, ['Dapper', 'Serilog']);
  assert.equal(project.packages.find((p) => p.id === 'Dapper')?.version, '2.1.35');
  assert.equal(project.packages.find((p) => p.id === 'Serilog')?.version, '4.0.0');
});

test('ignores commented-out nodes', () => {
  const project = parseProject('src/App/App.csproj', csproj);
  assert.equal(project.packages.some((p) => p.id === 'Ignored'), false);
});

test('normalizes project reference separators', () => {
  const project = parseProject('src/App/App.csproj', csproj);
  assert.deepEqual(project.projectRefs, ['../Core/Core.csproj']);
});

test('parses multiple target frameworks', () => {
  const multi = `<Project Sdk="Microsoft.NET.Sdk">
    <PropertyGroup><TargetFrameworks>net8.0;net9.0</TargetFrameworks></PropertyGroup>
  </Project>`;
  const project = parseProject('Lib.csproj', multi);
  assert.deepEqual(project.targetFrameworks, ['net8.0', 'net9.0']);
});

test('resolves versions from Central Package Management', () => {
  const props = `<Project>
    <ItemGroup>
      <PackageVersion Include="Serilog" Version="4.1.0" />
    </ItemGroup>
  </Project>`;
  const central = parseCentralPackageVersions(props);
  assert.equal(central.get('Serilog'), '4.1.0');

  const project = parseProject(
    'src/App/App.csproj',
    `<Project Sdk="Microsoft.NET.Sdk">
      <ItemGroup><PackageReference Include="Serilog" /></ItemGroup>
    </Project>`
  );
  assert.equal(project.packages[0].version, undefined);

  applyCentralVersions([project], central);
  assert.equal(project.packages[0].version, '4.1.0');
  assert.equal(project.packages[0].central, true);
});

test('detects packages referenced with conflicting versions', () => {
  const a = parseProject(
    'A/A.csproj',
    `<Project><ItemGroup><PackageReference Include="Serilog" Version="4.0.0" /></ItemGroup></Project>`
  );
  const b = parseProject(
    'B/B.csproj',
    `<Project><ItemGroup><PackageReference Include="Serilog" Version="3.1.1" /></ItemGroup></Project>`
  );
  const conflicts = findVersionConflicts(collectPackageUsage([a, b]));
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0].id, 'Serilog');
  assert.deepEqual([...conflicts[0].versions.keys()].sort(), ['3.1.1', '4.0.0']);
});

test('parses classic .sln project entries and skips solution folders', () => {
  const sln = [
    'Microsoft Visual Studio Solution File, Format Version 12.00',
    'Project("{9A19103F-16F7-4668-BE54-9A1E7A4F7556}") = "App", "src\\App\\App.csproj", "{111}"',
    'EndProject',
    'Project("{2150E333-8FDC-42A3-9474-1A3956D46DE8}") = "solution items", "solution items", "{222}"',
    'EndProject'
  ].join('\n');
  const solution = parseSolution('App.sln', sln);
  assert.deepEqual(solution.projects, ['src/App/App.csproj']);
});

test('parses the .slnx solution format', () => {
  const slnx = `<Solution>
    <Project Path="src/App/App.csproj" />
    <Folder Name="/docs/" />
  </Solution>`;
  const solution = parseSolutionX('App.slnx', slnx);
  assert.deepEqual(solution.projects, ['src/App/App.csproj']);
});
