import { describe, expect, test } from "bun:test";
import {
  createDefaultSettings,
  createSettingsEnvelope,
  migrateSettingsEnvelope,
  SETTINGS_SCHEMA_VERSION,
  SETTINGS_SCHEMA_V2_VERSION,
  settingsSchema,
} from "../src/persistence/settingsSchema";

function createV1Settings() {
  const {
    slideshowIntervalSeconds: _slideshowIntervalSeconds,
    inputBindings: _inputBindings,
    autoCheckUpdates: _autoCheckUpdates,
    externalDropBehavior: _externalDropBehavior,
    ...settings
  } = createDefaultSettings();
  return settings;
}

function createV2Settings() {
  const {
    slideshowIntervalSeconds: _slideshowIntervalSeconds,
    inputBindings: _inputBindings,
    externalDropBehavior: _externalDropBehavior,
    ...settings
  } = createDefaultSettings();
  return settings;
}

describe("settings schema", () => {
  test("round-trips the current versioned envelope", () => {
    const settings = createDefaultSettings();
    const envelope = createSettingsEnvelope(settings);

    expect(envelope.version).toBe(6);
    expect(SETTINGS_SCHEMA_VERSION).toBe(6);
    expect(settings.slideshowIntervalSeconds).toBe(5);
    expect(settings.autoCheckUpdates).toBe(true);
    expect(settings.externalDropBehavior).toBe("add-and-open");
    expect(migrateSettingsEnvelope(envelope)).toEqual(envelope);
  });

  test("rejects unsupported and unversioned persisted documents", () => {
    expect(() => migrateSettingsEnvelope({ settings: {} })).toThrow();
    expect(() => migrateSettingsEnvelope({ version: 7, settings: {} })).toThrow(
      "Unsupported settings schema version: 7",
    );
  });

  test("rejects the removed duplicate thumbnailSizes field", () => {
    const oldDocument = {
      ...createDefaultSettings(),
      thumbnailSizes: [320, 640],
    };

    expect(settingsSchema.safeParse(oldDocument).success).toBe(false);
  });

  test("migrates v1 settings to the current version and keeps existing preferences", () => {
    const v1Settings = {
      ...createV1Settings(),
      language: "zh-hant" as const,
      theme: "dark" as const,
      sortMethod: "time-desc" as const,
      cachePolicy: {
        extracted: { mode: "lru-capped" as const, maxSizePerSource: 50 },
        thumbnails: { retain: "lru-capped" as const, maxTotalSize: 80 },
        thumbnailSizes: [320, 800],
      },
    };

    const migrated = migrateSettingsEnvelope({
      version: 1,
      settings: v1Settings,
    });

    expect(migrated.version).toBe(6);
    expect(migrated.settings.autoCheckUpdates).toBe(true);
    expect(migrated.settings.externalDropBehavior).toBe("add-and-open");
    expect(migrated.settings.language).toBe("zh-hant");
    expect(migrated.settings.theme).toBe("dark");
    expect(migrated.settings.sortMethod).toBe("time-desc");
    expect(migrated.settings.cachePolicy).toEqual(v1Settings.cachePolicy);
  });

  test("migrates v2 settings to the current version with add-and-open as the drop default", () => {
    const v2Settings = {
      ...createV2Settings(),
      language: "ja" as const,
      autoCheckUpdates: false,
    };

    const migrated = migrateSettingsEnvelope({
      version: 2,
      settings: v2Settings,
    });

    expect(migrated.version).toBe(6);
    expect(SETTINGS_SCHEMA_V2_VERSION).toBe(2);
    expect(migrated.settings.autoCheckUpdates).toBe(false);
    expect(migrated.settings.externalDropBehavior).toBe("add-and-open");
    expect(migrated.settings.language).toBe("ja");
  });

  test("drops unpublished v1 theme presets instead of discarding the document", () => {
    const v1Settings = createV1Settings();
    const migrated = migrateSettingsEnvelope({
      version: 1,
      settings: {
        ...v1Settings,
        themePreset: "mason",
        accentPreset: "rose",
        customAccent: "#e75b73",
        customTheme: {},
      },
    });

    expect(migrated.version).toBe(6);
    expect(migrated.settings.language).toBe(v1Settings.language);
    expect(migrated.settings.theme).toBe(v1Settings.theme);
    expect(
      (migrated.settings as unknown as Record<string, unknown>).themePreset,
    ).toBeUndefined();
  });

  test("adds the slideshow interval to v4 without changing saved preferences", () => {
    const { slideshowIntervalSeconds: _, gallery, positions, ...settings } = createDefaultSettings();
    settings.theme = "dark";
    settings.inputBindings = {
      preset: "wheel-navigation",
      overrides: { "viewer.next": [] },
    };

    expect(migrateSettingsEnvelope({ version: 4, settings })).toEqual({
      version: 6,
      settings: { ...settings, gallery, positions, slideshowIntervalSeconds: 5 },
    });
  });

  test("migrates v5 to classic mode without collecting reading history",()=>{
    const {gallery,positions,...settings}=createDefaultSettings();
    const migrated=migrateSettingsEnvelope({version:5,settings});
    expect(migrated.settings).toEqual({...settings,gallery,positions});
    expect(gallery.mode).toBe("classic");
    expect(gallery.rememberPosition).toBe(false);
    expect(settingsSchema.safeParse({...migrated.settings,gallery:{...gallery,controls:"invalid"}}).success).toBe(false);
  });

  test("rejects the removed plaintext password mode", () => {
    expect(
      settingsSchema.safeParse({
        ...createDefaultSettings(),
        passwordStorageMode: "plaintext",
      }).success,
    ).toBe(false);
  });

  test("canonicalizes authoritative thumbnail widths", () => {
    const parsed = settingsSchema.parse({
      ...createDefaultSettings(),
      cachePolicy: {
        ...createDefaultSettings().cachePolicy,
        thumbnailSizes: [800, 320, 800],
      },
    });

    expect(parsed.cachePolicy.thumbnailSizes).toEqual([320, 800]);
  });
});
