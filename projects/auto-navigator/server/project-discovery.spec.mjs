import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { test } from 'node:test';
import { createNavigatorProjectDiscovery, sourceParents } from './project-discovery.mjs';

async function projectFixture(context, files) {
  const parent = tmpdir();
  const root = await mkdtemp(join(parent, 'navigator-project-test-'));
  context.after(async () => {
    if (dirname(root) !== parent || !basename(root).startsWith('navigator-project-test-')) return;
    await rm(root, { recursive: true, force: true });
  });
  for (const [name, source] of Object.entries(files)) {
    const path = join(root, name);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, source);
  }
  return root;
}

test('discovers Angular areas, routes, real declarations, and fixed labels without forwarding source', async (context) => {
  const root = await projectFixture(context, {
    'src/app/app.routes.ts': `
      import { Routes } from '@angular/router';
      export const routes: Routes = [{ path: 'dashboard', loadComponent: loadDashboard }];
      // { path: 'do-not-discover' }
      const fake = "{ path: 'also-not-a-route' }";
    `,
    'src/app/AI/ai-scribe/ai-transcribe/ai-transcribe.component.ts': `
      import { Component } from '@angular/core';
      // @Component({}) export class FakeCommentComponent {}
      const fake = '@Component({}) export class FakeStringComponent {}';
      const providerCredential = 'never-return-this-value';
      @Component({ selector: 'app-ai-transcribe' }) export class AiTranscribeComponent {}
    `,
    'src/app/AI/ai-scribe/ai-transcribe/ai-transcribe.component.html': `
      <button type="button">Generate Note</button>
      <button aria-label="Provider Note"><svg></svg></button>
      <button>{{ patient.name }}</button>
      <button>MRN 678901234</button>
      <!-- <button>Fake Hidden Control</button> -->
    `,
    'src/app/AI/ai-scribe/summary/summary.component.ts': `
      @Component({}) export class ScribeSummaryComponent {}
    `,
    'src/app/AI/ai-scribe/scribe.module.ts': `
      @NgModule({ imports: [] }) export class ScribeModule {}
    `,
    'src/app/reports/reports.ts': '@Component({}) export class Reports {}',
    'src/app/reports/reports.html': '<button>Export Reports</button>',
    'src/app/environments/private.component.ts': '@Component({}) export class PrivateEnvironmentComponent {}',
    'src/app/AI/samples/mock.component.ts': '@Component({}) export class ExampleMockComponent {}',
    'src/app/AI/ignore-me.component.spec.ts': '@Component({}) export class FakeTestComponent {}',
    'src/app/.env': 'API_KEY=never-return-this-value',
  });
  const discovery = createNavigatorProjectDiscovery({ projectRoot: root });
  const found = new Map();
  const knowledge = await discovery.loadKnowledge((feature) => {
    found.set(feature.name, feature);
    return true;
  });
  assert.equal(found.get('AI Scribe')?.source, 'area');
  assert.equal(found.get('Dashboard')?.source, 'route');
  assert.equal(found.get('AI Transcribe')?.source, 'component');
  assert.equal(found.get('Scribe')?.source, 'module');
  assert.equal(found.get('Reports')?.source, 'component');
  assert.equal(found.get('Export Reports')?.source, 'label');
  assert.equal(found.get('Provider Note')?.source, 'label');
  assert.deepEqual(Object.keys(found.get('Provider Note')).sort(),
    ['description', 'id', 'kind', 'name', 'source', 'sources', 'status']);
  assert.equal(found.get('Provider Note').kind, 'button');
  assert.deepEqual(knowledge.screens, []);
  assert.deepEqual(knowledge.controls, []);
  assert.ok(knowledge.features.every((feature) => !feature.workflows && !feature.location));
  assert.equal(knowledge.index.discovered, knowledge.features.length);
  assert.ok(knowledge.relationships.some(({ type }) => type === 'parent'));
  const scribeModule = knowledge.modules.find((module) => module.name === 'AI Scribe');
  assert.ok(scribeModule.featureIds.includes(found.get('Provider Note').id));
  assert.ok(scribeModule.featureIds.includes(`module-${scribeModule.id}`));
  assert.deepEqual(knowledge.features.find((feature) => feature.name === 'AI Transcribe').options,
    ['Generate Note', 'Provider Note']);
  assert.doesNotMatch(JSON.stringify(knowledge), /never-return|private environment|example mock|fake test|fake (?:comment|string|hidden)|also not|do not discover|patient\.name|678901234|ai-transcribe\.component/i);
});

test('classifies registered static UI metadata without reading values or creating live controls', async (context) => {
  const root = await projectFixture(context, {
    'src/app/settings/settings.component.ts': `
      @Component({ selector: 'app-settings', templateUrl: './settings.component.html' })
      export class SettingsComponent {}
    `,
    'src/app/settings/settings.component.html': `
      <a aria-label="Side Settings">ignored dynamic</a>
      <button>Save Settings</button>
      <a role="tab">General</a>
      <summary>Advanced Options</summary>
      <select aria-label="Practice Location"><option>Choose Location</option></select>
      <input aria-label="Search Settings" [value]="privateRecord.name" />
      <form aria-label="Settings Form"><input value="PRIVATE_VALUE" /></form>
      <dialog aria-label="Edit Settings"><span>{{ privateRecord.name }}</span></dialog>
    `,
  });
  const knowledge = await createNavigatorProjectDiscovery({ projectRoot: root }).loadKnowledge(() => true);
  const kinds = new Map(knowledge.features.map(({ name, kind }) => [name, kind]));
  assert.equal(kinds.get('Save Settings'), 'settings');
  assert.equal(kinds.get('General'), 'tab');
  assert.equal(kinds.get('Advanced Options'), 'accordion');
  assert.equal(kinds.get('Practice Location'), 'dropdown');
  assert.equal(kinds.get('Search Settings'), 'settings');
  assert.equal(kinds.get('Settings Form'), 'settings');
  assert.equal(kinds.get('Edit Settings'), 'settings');
  assert.deepEqual(knowledge.controls, []);
  assert.doesNotMatch(JSON.stringify(knowledge), /PRIVATE_VALUE|privateRecord|\[value\]/i);
});

test('refreshes the static index explicitly after registered metadata changes', async (context) => {
  const root = await projectFixture(context, {
    'src/app/home/home.component.ts': '@Component({}) export class HomeComponent {}',
  });
  const discovery = createNavigatorProjectDiscovery({ projectRoot: root });
  const first = await discovery.loadKnowledge(() => true);
  await writeFile(join(root, 'src/app/home/home.component.html'), '<button>New Registered Action</button>');
  discovery.invalidate();
  const second = await discovery.loadKnowledge(() => true);
  assert.notEqual(second.version, first.version);
  assert.ok(second.features.some(({ name }) => name === 'New Registered Action'));
});

test('links a nested Angular tab and inline component labels without exporting source or actions', async (context) => {
  const root = await projectFixture(context, {
    'src/app/visits/encounter.component.ts': "@Component({ selector: 'app-encounter', templateUrl: './encounter-view.html' }) export class EncounterComponent {}",
    'src/app/visits/encounter-view.html': `
      <ul ngbNav>
        <li [ngbNavItem]="'examination'">
          <a ngbNavLink>Examination</a>
          <ng-template ngbNavContent><app-vitals [visible]="count > 0" /></ng-template>
        </li>
      </ul>`,
    'src/app/visits/vitals.component.ts': `@Component({ selector: 'app-vitals', template: \`
      <h3>Blood Pressure</h3><div>{{ patient.name }}</div>
    \` }) export class VitalsComponent {}`,
  });
  const discovery = createNavigatorProjectDiscovery({ projectRoot: root });
  const inspect = async (allow) => {
    const knowledge = await discovery.loadKnowledge(allow);
    const byId = new Map(knowledge.features.map((feature) => [feature.id, feature]));
    const leaf = knowledge.features.find(({ name }) => name === 'Blood Pressure');
    return { knowledge, ancestors: sourceParents(leaf, byId).map(({ name }) => name) };
  };
  const { knowledge, ancestors } = await inspect(() => true);
  assert.deepEqual(ancestors, ['Vitals', 'Visits', 'Examination', 'Encounter']);
  assert.deepEqual((await inspect(({ name }) => name !== 'Examination')).ancestors, ['Vitals', 'Visits']);
  assert.doesNotMatch(JSON.stringify(knowledge), /app-vitals|patient\.name|encounter-view\.html/);
  assert.ok(knowledge.features.every((feature) => !feature.workflows && !feature.location));
});

test('requires strict authorization on every request and hides denied related labels', async (context) => {
  const root = await projectFixture(context, {
    'src/app/notes/notes.component.ts': '@Component({}) export class NotesComponent {}',
    'src/app/notes/notes.component.html': '<button>Restricted Note</button>',
    'src/app/notes/preview.component.ts': '@Component({}) export class NotesPreviewComponent {}',
  });
  const discovery = createNavigatorProjectDiscovery({ projectRoot: root });
  await assert.rejects(discovery.loadKnowledge(), /authorization callback/);
  const first = await discovery.loadKnowledge(async () => true);
  const second = await discovery.loadKnowledge((feature) => feature.source !== 'label');
  assert.ok(first.features.some((feature) => feature.name === 'Restricted Note'));
  assert.doesNotMatch(JSON.stringify(second), /Restricted Note/);
  const firstNotes = first.features.find((feature) => feature.name === 'Notes');
  const secondNotes = second.features.find((feature) => feature.name === 'Notes');
  assert.equal(firstNotes.id, secondNotes.id);
  assert.notEqual(first.version, second.version);
  assert.deepEqual((await discovery.loadKnowledge(() => 'truthy')).features, []);
  await assert.rejects(discovery.loadKnowledge(() => true, AbortSignal.abort()), { name: 'AbortError' });
});

test('does not index a directory link pointing outside the selected Angular source root', async (context) => {
  const root = await projectFixture(context, {
    'src/app/home.component.ts': '@Component({}) export class HomeComponent {}',
    'other/private.component.ts': '@Component({}) export class OutsideDirectoryComponent {}',
  });
  try {
    await symlink(join(root, 'other'), join(root, 'src', 'app', 'foreign'), 'junction');
  } catch (error) {
    if (error.code === 'EPERM' || error.code === 'EACCES') return context.skip('Directory links unavailable.');
    throw error;
  }
  const knowledge = await createNavigatorProjectDiscovery({ projectRoot: root }).loadKnowledge(() => true);
  assert.deepEqual(knowledge.features.map((feature) => feature.name), ['Home']);
});
