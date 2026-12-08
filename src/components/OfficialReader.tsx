import { X } from 'lucide-react-native';
import { useState } from 'react';
import { ActivityIndicator, Modal, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';

import { colors } from '@/lib/theme';
import { UA } from '@/lib/constants';
import { IconButton } from './ui';

export function OfficialReader({
  visible,
  url,
  onClose,
}: {
  visible: boolean;
  url?: string;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [loading, setLoading] = useState(true);
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.root}>
        <WebView
          source={url ? { uri: url } : { uri: 'https://weread.qq.com/' }}
          style={styles.webview}
          userAgent={UA}
          sharedCookiesEnabled
          thirdPartyCookiesEnabled
          domStorageEnabled
          javaScriptEnabled
          setSupportMultipleWindows={false}
          onLoadEnd={() => setLoading(false)}
          onShouldStartLoadWithRequest={(request) => !request.url.startsWith('http://')}
        />
        {loading ? (
          <View style={styles.loading}>
            <ActivityIndicator color={colors.accent} size="small" />
          </View>
        ) : null}
        <View style={[styles.bar, { paddingTop: insets.top + 4 }]}>
          <IconButton icon={X} onPress={onClose} color={colors.background} size={20} />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  webview: {
    flex: 1,
    backgroundColor: colors.background,
  },
  loading: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
  },
  bar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 6,
    backgroundColor: 'rgba(43, 33, 26, 0.42)',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255,255,255,0.12)',
  },
});
