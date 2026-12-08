import { useRef, useState } from 'react';
import {
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';

export type ParagraphLine = {
  text: string;
  width: number;
  height: number;
  y: number;
};

function sameLines(previous: ParagraphLine[], next: ParagraphLine[]): boolean {
  if (previous.length !== next.length) return false;
  return previous.every(
    (line, index) =>
      line.text === next[index].text &&
      line.width === next[index].width &&
      line.height === next[index].height &&
      line.y === next[index].y
  );
}

/**
 * Android's `justify` only distributes space at word boundaries. Chinese has
 * no spaces, so full lines never reach the right edge. Measure the paragraph
 * with a hidden left-aligned Text, then draw each line as one Text whose
 * letterSpacing fills the available width. The last line stays left-aligned,
 * as it should.
 */
export function JustifiedParagraph({
  text,
  width,
  textStyle,
  containerStyle,
  onLayout,
  onLines,
}: {
  text: string;
  width: number;
  textStyle: StyleProp<TextStyle>;
  containerStyle?: StyleProp<ViewStyle>;
  onLayout?: (event: LayoutChangeEvent) => void;
  onLines?: (lines: ParagraphLine[]) => void;
}) {
  const [lines, setLines] = useState<ParagraphLine[]>([]);
  const measuredText = useRef<string | null>(null);
  const measuredLines = useRef<ParagraphLine[]>([]);

  const handleTextLayout = (event: any) => {
    const next: ParagraphLine[] = event.nativeEvent.lines.map((line: any) => ({
      text: line.text,
      width: line.width,
      height: line.height,
      y: line.y,
    }));
    if (sameLines(measuredLines.current, next)) {
      measuredText.current = text;
      return;
    }
    measuredText.current = text;
    measuredLines.current = next;
    setLines(next);
    onLines?.(next);
  };

  const ready = measuredText.current === text && lines.length > 0;

  return (
    <View style={containerStyle} onLayout={onLayout}>
      <Text
        pointerEvents="none"
        style={[textStyle, styles.hidden, { width }]}
        onTextLayout={handleTextLayout}>
        {text}
      </Text>
      {ready
        ? lines.map((line, index) => {
            const last = index === lines.length - 1;
            const content = line.text || ' ';
            const spacing = last
              ? 0
              : Math.max(0, (width - line.width) / Math.max(1, content.length));
            return (
              <Text
                key={`${index}-${content.length}`}
                numberOfLines={1}
                ellipsizeMode="clip"
                style={[
                  textStyle,
                  { textAlign: 'left', letterSpacing: spacing },
                ]}>
                {content}
              </Text>
            );
          })
        : null}
      {ready ? null : (
        <Text style={[textStyle, styles.placeholder]}>{text}</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  hidden: {
    position: 'absolute',
    top: 0,
    left: 0,
    opacity: 0,
    textAlign: 'left',
  },
  placeholder: {
    opacity: 0,
  },
});
