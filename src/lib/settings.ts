import type { AppSettings, LlmSettings, SettingsPatch, SettingsView } from '@/types';
import { DEFAULT_TOOLS } from './tools';

export const DEFAULT_SETTINGS: AppSettings = {
  llm: {
    baseUrl: 'https://opencode.ai/inference/go/openai/v1',
    model: 'deepseek-v4.1-flash',
    temperature: 0.45,
    maxTokens: 4096,
    maxToolCalls: 8,
  },
  reading: {
    maxToolCalls: 8,
    contextNotes: 40,
    includePublicReviews: true,
    autoSync: true,
    syncReadingTime: true,
    downloadConcurrency: 2,
  },
  reader: {
    fontSize: 17,
    lineHeight: 1.75,
    theme: 'paper',
    font: 'serif',
    textAlign: 'justify',
    marginTop: 24,
    marginBottom: 36,
    marginLeft: 22,
    marginRight: 22,
  },
  tools: { ...DEFAULT_TOOLS },
};

export function mergeSettings(
  base: AppSettings,
  patch?: Partial<SettingsPatch> | null
): AppSettings {
  const llm: Partial<LlmSettings> = { ...(patch?.llm ?? {}) };
  delete (llm as { apiKey?: string }).apiKey;
  const readerPatch = (patch?.reader ?? {}) as Partial<AppSettings['reader']> & {
    margin?: number;
  };
  const reader = { ...base.reader, ...readerPatch };
  if (readerPatch.margin !== undefined) {
    if (readerPatch.marginLeft === undefined) reader.marginLeft = readerPatch.margin;
    if (readerPatch.marginRight === undefined) reader.marginRight = readerPatch.margin;
  }
  delete (reader as { margin?: number }).margin;
  return {
    llm: { ...base.llm, ...llm },
    reading: { ...base.reading, ...(patch?.reading ?? {}) },
    reader,
    tools: { ...base.tools, ...(patch?.tools ?? {}) },
  };
}

export function settingsView(
  settings: AppSettings,
  hasWereadKey: boolean,
  hasLlmKey: boolean
): SettingsView {
  return {
    llm: { ...settings.llm, hasApiKey: hasLlmKey },
    reading: { ...settings.reading },
    reader: { ...settings.reader },
    tools: { ...settings.tools },
    wereadApiKeySet: hasWereadKey,
  };
}
