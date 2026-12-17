import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { LoginGate } from '@/components/LoginGate';
import { colors } from '@/lib/theme';
import { AppProvider } from '@/state/app';

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <AppProvider>
          <StatusBar style="dark" />
          <Stack
            screenOptions={{
              headerShown: false,
              contentStyle: { backgroundColor: colors.background },
              animation: 'slide_from_right',
            }}>
            <Stack.Screen name="index" options={{ animation: 'none' }} />
            <Stack.Screen name="ai" />
            <Stack.Screen name="chat-history" />
            <Stack.Screen name="settings" />
            <Stack.Screen name="reading" />
            <Stack.Screen name="notes" />
            <Stack.Screen name="note/[id]" />
            <Stack.Screen name="book/[id]" />
            <Stack.Screen name="group/[id]" options={{ animation: 'none' }} />
            <Stack.Screen name="client-login" />
            <Stack.Screen name="reader/[id]" options={{ animation: 'fade' }} />
            <Stack.Screen name="agent" />
            <Stack.Screen name="ai-tools" />
            <Stack.Screen name="fonts" />
          </Stack>
          <LoginGate />
        </AppProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
