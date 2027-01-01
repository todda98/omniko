import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

import { getQuickGalleryItems } from '../src/lib/mediaStudioState.ts';
import {
  APP_TABS,
  BOTTOM_NAV_ENTRIES,
  canOpenModelPicker,
  getNavBackTarget,
  isBottomNavActive,
  NAV_ROUTES,
  PRIMARY_NAV_ORDER,
} from '../src/lib/navigation.ts';
import { buildSearchIndex, filterSearchResults } from '../src/lib/searchPalette.ts';
import {
  SETTINGS_CENSUS,
  SETTINGS_GROUPS,
  SETTINGS_SECTIONS,
} from '../src/lib/settingsRegistry.ts';
import type { GalleryItem } from '../src/types.ts';

function makeGalleryItem(idx: number, createdAt: string): GalleryItem {
  return {
    id: `img_${idx}`,
    prompt: `Prompt ${idx}`,
    model_id: 'flux-klein',
    model_name: 'FLUX Klein',
    filename: `out_${idx}.png`,
    url: `/api/media/files/out_${idx}.png`,
    width: 1024,
    height: 1024,
    steps: 4,
    guidance: 1.0,
    seed: 100 + idx,
    created_at: createdAt,
  };
}

test('Media Studio quick gallery caps at 5 items newest-first without mutating input', () => {
  const items: GalleryItem[] = [
    makeGalleryItem(1, '2027-01-01T08:00:00Z'),
    makeGalleryItem(2, '2027-01-01T12:00:00Z'),
    makeGalleryItem(3, '2027-01-01T09:00:00Z'),
    makeGalleryItem(4, '2027-01-01T15:00:00Z'),
    makeGalleryItem(5, '2027-01-01T10:00:00Z'),
    makeGalleryItem(6, '2027-01-01T14:00:00Z'),
    makeGalleryItem(7, '2027-01-01T11:00:00Z'),
  ];
  const originalOrder = items.map(i => i.id);

  const quick5 = getQuickGalleryItems(items);
  assert.equal(quick5.length, 5);
  assert.deepEqual(
    quick5.map(i => i.id),
    ['img_4', 'img_6', 'img_2', 'img_7', 'img_5'],
  );
  assert.deepEqual(
    items.map(i => i.id),
    originalOrder,
    'getQuickGalleryItems must not mutate source array',
  );

  const quick4 = getQuickGalleryItems(items, 4);
  assert.equal(quick4.length, 4);
  assert.deepEqual(
    quick4.map(i => i.id),
    ['img_4', 'img_6', 'img_2', 'img_7'],
  );

  assert.equal(getQuickGalleryItems(items.slice(0, 2)).length, 2);
});

test('NAV_ROUTES covers calendar, wardrobe, journal, profile under apps and PRIMARY_NAV_ORDER aligns to 5 tabs', () => {
  assert.deepEqual(PRIMARY_NAV_ORDER, ['chat', 'media', 'projects', 'agents', 'apps']);
  assert.equal(PRIMARY_NAV_ORDER.length, 5);
  assert.deepEqual(
    BOTTOM_NAV_ENTRIES.map(e => e.id),
    [...PRIMARY_NAV_ORDER],
  );

  for (const tab of ['calendar', 'wardrobe', 'journal', 'profile'] as const) {
    assert.ok(APP_TABS.includes(tab), `${tab} missing from APP_TABS`);
    const route = NAV_ROUTES[tab];
    assert.ok(route, `${tab} missing from NAV_ROUTES`);
    assert.equal(route.parent, 'apps');
    assert.equal(route.bottomNavId, 'apps');
    assert.equal(route.supportsModelPicker, false);
    assert.equal(canOpenModelPicker(tab), false);
    assert.equal(getNavBackTarget(tab), 'apps');
    assert.equal(isBottomNavActive('apps', tab), true);
  }
});

test('i18n EN/IT parity covers all new Adaptive Personal OS & Media Studio keys with EN default', () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const i18nPath = path.resolve(here, '../src/lib/i18n.tsx');
  const source = fs.readFileSync(i18nPath, 'utf8');

  const match = source.match(/const STRINGS\s*=\s*(\{[\s\S]*?\n\});/);
  assert.ok(match, 'Could not locate STRINGS object in src/lib/i18n.tsx');

  const stringsObj = vm.runInNewContext(`(${match[1]})`) as {
    it: Record<string, string>;
    en: Record<string, string>;
  };

  const itKeys = Object.keys(stringsObj.it).sort();
  const enKeys = Object.keys(stringsObj.en).sort();
  assert.deepEqual(enKeys, itKeys, 'EN and IT i18n dictionaries must have identical key sets');

  const requiredNewKeys = [
    'navCalendar',
    'navWardrobe',
    'navJournal',
    'navProfile',
    'mediaQuickGallery',
    'mediaAllCreations',
    'mediaShowAdvanced',
    'mediaReusePrompt',
    'mediaUseReference',
    'mediaSelectModel',
  ];
  for (const key of requiredNewKeys) {
    assert.ok(typeof stringsObj.en[key] === 'string' && stringsObj.en[key].trim().length > 0, `Missing EN key: ${key}`);
    assert.ok(typeof stringsObj.it[key] === 'string' && stringsObj.it[key].trim().length > 0, `Missing IT key: ${key}`);
  }

  // Default language in initialLang() must remain 'en'
  assert.match(source, /function initialLang\(\):\s*Lang[\s\S]*?return 'en';/);
});

test('searchPalette indexes new Personal OS destinations in EN and IT', () => {
  const idx = buildSearchIndex({ conversations: [], projects: [] });
  for (const tab of ['calendar', 'wardrobe', 'journal', 'profile'] as const) {
    assert.ok(idx.some(item => item.tab === tab), `searchPalette missing destination for ${tab}`);
  }
  assert.ok(filterSearchResults(idx, 'wardrobe').some(r => r.tab === 'wardrobe'));
  assert.ok(filterSearchResults(idx, 'guardaroba').some(r => r.tab === 'wardrobe'));
  assert.ok(filterSearchResults(idx, 'diario').some(r => r.tab === 'journal'));
  assert.ok(filterSearchResults(idx, 'archetype').some(r => r.tab === 'profile'));
});

test('settingsRegistry preserves the exact 6 canonical groups and unique section/census keys', () => {
  const groupIds = SETTINGS_GROUPS.filter(g => g.id !== 'tutto').map(g => g.id);
  assert.deepEqual(groupIds, ['connessione', 'modelli', 'voce', 'dati_permessi', 'aspetto', 'avanzate']);
  assert.equal(groupIds.length, 6);

  const sectionIds = SETTINGS_SECTIONS.map(s => s.id);
  assert.equal(new Set(sectionIds).size, sectionIds.length);

  const censusKeys = SETTINGS_CENSUS.map(c => c.key);
  assert.equal(new Set(censusKeys).size, censusKeys.length);
});

test('Regression: Hybrid insights & Personal OS views align with backend nested payload shapes', () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const useProfileSrc = fs.readFileSync(path.resolve(here, '../src/hooks/useAdaptiveProfile.ts'), 'utf8');
  const cardsSrc = fs.readFileSync(path.resolve(here, '../src/components/AdaptiveInsightCards.tsx'), 'utf8');
  const dashSrc = fs.readFileSync(path.resolve(here, '../src/views/DashboardView.tsx'), 'utf8');
  const calSrc = fs.readFileSync(path.resolve(here, '../src/views/CalendarView.tsx'), 'utf8');
  const journalSrc = fs.readFileSync(path.resolve(here, '../src/views/JournalView.tsx'), 'utf8');
  const wardrobeSrc = fs.readFileSync(path.resolve(here, '../src/views/WardrobeView.tsx'), 'utf8');
  const briefingSrc = fs.readFileSync(path.resolve(here, '../src/components/BriefingBanner.tsx'), 'utf8');

  // 1. /api/hybrid/insights returns nested { cascades }, { roles }, { links } objects — must be unwrapped safely
  assert.ok(
    useProfileSrc.includes('.cascades') || cardsSrc.includes('.cascades'),
    'prep_cascades must unwrap nested .cascades array from /api/hybrid/insights',
  );
  assert.ok(
    useProfileSrc.includes('.roles') || dashSrc.includes('.roles'),
    'DashboardView / useAdaptiveProfile must unwrap craft_cadence.roles for craft_streak KPI',
  );
  assert.ok(
    useProfileSrc.includes('.links') || cardsSrc.includes('.links'),
    'gift_links must unwrap nested .links array from /api/hybrid/insights',
  );
  assert.ok(
    !cardsSrc.includes('{energy.overload_warnings[0]}'),
    'overload_warnings elements are objects ({kind, severity, message_en, message_it}) and must not be rendered raw',
  );
  assert.ok(
    cardsSrc.includes('title_en') || cardsSrc.includes('title_it') || useProfileSrc.includes('title_en'),
    'prep_cascades items must support backend title_en / title_it fields',
  );
  assert.ok(
    cardsSrc.includes('candidate_gifts') || useProfileSrc.includes('candidate_gifts'),
    'gift_links items must support backend candidate_gifts field',
  );

  // 2. Calendar suggest-gifts returns { ideas, evidence } (alongside optional gift_ideas/evidence_snippets)
  assert.ok(
    calSrc.includes('data?.ideas') || calSrc.includes('.ideas'),
    'CalendarView suggest-gifts must consume backend data.ideas',
  );
  assert.ok(
    calSrc.includes('data?.evidence') || calSrc.includes('.evidence'),
    'CalendarView suggest-gifts must consume backend data.evidence',
  );

  // 3. Journal, Wardrobe, and BriefingBanner payload contracts
  assert.ok(journalSrc.includes('today_signals') && journalSrc.includes('indices'), 'JournalView must consume today_signals & indices');
  assert.ok(wardrobeSrc.includes('outfits'), 'WardrobeView must consume outfits array');
  assert.ok(briefingSrc.includes('outfit') && briefingSrc.includes('outfits'), 'BriefingBanner must consume payload.outfit.outfits');
});
