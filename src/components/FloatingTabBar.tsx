import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { Sparkles } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, fonts } from '@/lib/theme';
import { useApp } from '@/state/app';

const TABS = [
  { name: 'index', label: '书架', icon: 'library-outline', active: 'library' },
  { name: 'settings', label: '我的', icon: 'person-outline', active: 'person' },
] as const;

export function FloatingTabBar({
  state,
  emitter,
  navigateToTab,
}: {
  state: any;
  emitter: any;
  navigateToTab: (routeKey: string) => void;
}) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const router = useRouter();
  const { openAgent, agentOpen, setSearchOpen } = useApp();
  const barWidth = Math.min(width - 24, 460);

  const pressTab = (routeKey: string, focused: boolean) => {
    if (focused) return;
    setSearchOpen(false);
    navigateToTab(routeKey);
  };

  return (
    <View
      pointerEvents="box-none"
      style={[
        styles.layer,
        {
          paddingBottom: Math.max(insets.bottom + 8, 28),
          paddingHorizontal: 12,
        },
      ]}>
      <View style={[styles.bar, { width: barWidth }]}>
        {TABS.map((tab) => {
          const routeIndex = state.routes.findIndex(
            (route: { name: string }) => route.name === tab.name
          );
          const route = state.routes[routeIndex];
          const focused = state.index === routeIndex;
          return (
            <Pressable
              key={tab.name}
              accessibilityRole="button"
              accessibilityLabel={tab.label}
              accessibilityState={focused ? { selected: true } : {}}
              onPress={() => {
                if (!route) return;
                const event = emitter?.emit({
                  type: 'tabPress',
                  target: route.key,
                  canPreventDefault: true,
                });
                if (!event?.defaultPrevented) pressTab(route.key, focused);
              }}
              style={({ pressed }) => [styles.item, pressed ? styles.pressed : null]}>
              <View style={styles.iconWrap}>
                <Ionicons
                  name={(focused ? tab.active : tab.icon) as any}
                  size={22}
                  color={focused ? colors.accentDeep : colors.faint}
                />
              </View>
              <Text style={[styles.label, focused ? styles.labelActive : null]}>
                {tab.label}
              </Text>
              <View style={[styles.dot, focused ? styles.dotActive : null]} />
            </Pressable>
          );
        })}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Agent"
          accessibilityState={agentOpen ? { selected: true } : {}}
          onPress={() => {
            setSearchOpen(false);
            void openAgent().then(() => router.push('/agent'));
          }}
          style={({ pressed }) => [styles.item, pressed ? styles.pressed : null]}>
          <View style={styles.iconWrap}>
            <Sparkles
              size={21}
              color={agentOpen ? colors.accentDeep : colors.faint}
              strokeWidth={1.8}
            />
          </View>
          <Text style={[styles.label, agentOpen ? styles.labelActive : null]}>Agent</Text>
          <View style={[styles.dot, agentOpen ? styles.dotActive : null]} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  layer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    zIndex: 20,
  },
  bar: {
    alignSelf: 'center',
    minHeight: 72,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 7,
    borderRadius: 36,
    backgroundColor: colors.background,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.lineStrong,
    shadowColor: '#2b211a',
    shadowOpacity: 0.18,
    shadowRadius: 22,
    shadowOffset: { width: 0, height: 10 },
    elevation: 12,
  },
  item: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 1,
    paddingVertical: 3,
  },
  iconWrap: {
    height: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 10,
    lineHeight: 13,
  },
  labelActive: {
    color: colors.accentDeep,
    fontFamily: fonts.bold,
  },
  dot: {
    width: 3,
    height: 3,
    borderRadius: 1.5,
    marginTop: 3,
    backgroundColor: 'transparent',
  },
  dotActive: {
    backgroundColor: colors.accent,
  },
  pressed: {
    opacity: 0.55,
  },
});
