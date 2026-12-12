import { useRouter } from 'expo-router';
import { ArrowLeft, Wrench } from 'lucide-react-native';
import { ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { TOOL_META } from '@/lib/tools';
import { colors, fonts, radius, spacing } from '@/lib/theme';
import { useApp } from '@/state/app';
import { IconButton, SectionLabel } from '@/components/ui';

function prettyParameters(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

export default function AiToolsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { settings, updateSettings } = useApp();
  const groups = Array.from(new Set(TOOL_META.map((tool) => tool.group)));
  const enabledCount = TOOL_META.filter(
    (tool) => settings.tools[tool.name] !== false
  ).length;

  return (
    <View style={styles.page}>
      <View style={[styles.header, { paddingTop: insets.top + 6 }]}>
        <IconButton
          icon={ArrowLeft}
          onPress={() => router.back()}
          color={colors.textSoft}
          size={20}
        />
        <View style={styles.headerText}>
          <Text style={styles.headerKicker}>AI TOOLS</Text>
          <Text style={styles.headerTitle}>传给 AI 的工具</Text>
        </View>
        <Wrench size={18} color={colors.faint} strokeWidth={1.7} />
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.scroll,
          { paddingBottom: Math.max(insets.bottom + 28, 40) },
        ]}
        showsVerticalScrollIndicator={false}>
        <Text style={styles.intro}>
          当前启用 {enabledCount}/{TOOL_META.length} 个工具。关闭后不会出现在模型的工具列表里；工具参数就是实际传给模型的结构。
        </Text>

        {groups.map((group) => (
          <View key={group} style={styles.group}>
            <SectionLabel>{group}</SectionLabel>
            {TOOL_META.filter((tool) => tool.group === group).map((tool) => {
              const enabled = settings.tools[tool.name] !== false;
              return (
                <View key={tool.name} style={styles.tool}>
                  <View style={styles.toolHead}>
                    <View style={styles.toolHeadText}>
                      <Text style={styles.toolLabel}>{tool.label}</Text>
                      <Text style={styles.toolName}>{tool.name}</Text>
                    </View>
                    <Switch
                      value={enabled}
                      onValueChange={(value) =>
                        void updateSettings({
                          tools: { ...settings.tools, [tool.name]: value },
                        })
                      }
                      trackColor={{
                        false: colors.line,
                        true: colors.accentLine,
                      }}
                      thumbColor={enabled ? colors.accent : colors.panel}
                    />
                  </View>
                  <Text style={styles.toolDescription}>{tool.description}</Text>
                  <Text style={styles.codeLabel}>参数</Text>
                  <Text style={styles.code} selectable>
                    {prettyParameters(tool.parameters)}
                  </Text>
                </View>
              );
            })}
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  page: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    paddingHorizontal: spacing.three,
    paddingBottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
    backgroundColor: colors.background,
  },
  headerText: {
    flex: 1,
    gap: 1,
  },
  headerKicker: {
    color: colors.accent,
    fontFamily: fonts.bold,
    fontSize: 9.5,
    letterSpacing: 2.4,
  },
  headerTitle: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 15,
  },
  scroll: {
    padding: spacing.three,
    gap: 16,
  },
  intro: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 11,
    lineHeight: 18,
  },
  group: {
    gap: 7,
  },
  tool: {
    gap: 7,
    padding: 12,
    borderRadius: radius.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
    backgroundColor: colors.panel,
  },
  toolHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  toolHeadText: {
    flex: 1,
    gap: 1,
  },
  toolLabel: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 12.5,
  },
  toolName: {
    color: colors.faint,
    fontFamily: fonts.mono,
    fontSize: 9.5,
  },
  toolDescription: {
    color: colors.textSoft,
    fontFamily: fonts.regular,
    fontSize: 11,
    lineHeight: 18,
  },
  codeLabel: {
    color: colors.faint,
    fontFamily: fonts.bold,
    fontSize: 8.5,
    letterSpacing: 0.8,
  },
  code: {
    color: colors.textSoft,
    fontFamily: fonts.mono,
    fontSize: 9.5,
    lineHeight: 15,
    padding: 9,
    borderRadius: 8,
    backgroundColor: colors.backgroundSoft,
  },
});
