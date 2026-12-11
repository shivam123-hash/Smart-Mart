import React, { useEffect, useRef } from 'react';
import {
  Animated,
  Dimensions,
  Easing,
  StyleProp,
  StyleSheet,
  View,
  ViewStyle,
} from 'react-native';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

interface ShimmerBoxProps {
  width?: number | `${number}%`;
  height: number;
  borderRadius?: number;
  delay?: number;
  style?: StyleProp<ViewStyle>;
}

export const ShimmerBox: React.FC<ShimmerBoxProps> = ({
  width = '100%',
  height,
  borderRadius = 10,
  delay = 0,
  style,
}) => {
  const shimmer = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.delay(delay),
        Animated.timing(shimmer, {
          toValue: 1,
          duration: 750,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(shimmer, {
          toValue: 0,
          duration: 750,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [delay, shimmer]);

  const opacity = shimmer.interpolate({
    inputRange: [0, 1],
    outputRange: [0.45, 0.95],
  });

  const translateX = shimmer.interpolate({
    inputRange: [0, 1],
    outputRange: [-6, 6],
  });

  return (
    <Animated.View
      style={[
        {
          width,
          height,
          borderRadius,
          backgroundColor: '#e9ecef',
          opacity,
          overflow: 'hidden',
        },
        style,
      ]}
    >
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          {
            backgroundColor: 'rgba(255,255,255,0.45)',
            transform: [{ translateX }],
          },
        ]}
      />
    </Animated.View>
  );
};

const GRID_CARD_WIDTH = (SCREEN_WIDTH - 44) / 2;

export const ProductGridSkeleton: React.FC<{ count?: number }> = ({ count = 6 }) => {
  const items = Array.from({ length: count }, (_, i) => i);
  return (
    <View style={styles.grid}>
      {items.map((idx) => {
        const delay = (idx % 4) * 90;
        return (
          <View key={idx} style={styles.gridCard}>
            <ShimmerBox height={110} borderRadius={12} delay={delay} />
            <ShimmerBox width="85%" height={14} borderRadius={6} delay={delay + 40} style={styles.mt10} />
            <ShimmerBox width="50%" height={12} borderRadius={6} delay={delay + 80} style={styles.mt6} />
            <View style={styles.rowBetween}>
              <ShimmerBox width={52} height={16} borderRadius={6} delay={delay + 100} />
              <ShimmerBox width={34} height={34} borderRadius={10} delay={delay + 120} />
            </View>
          </View>
        );
      })}
    </View>
  );
};

export const OrderListSkeleton: React.FC<{ count?: number }> = ({ count = 4 }) => {
  const items = Array.from({ length: count }, (_, i) => i);
  return (
    <View style={styles.listWrap}>
      {items.map((idx) => {
        const delay = idx * 100;
        return (
          <View key={idx} style={styles.orderCard}>
            <View style={styles.rowStart}>
              <ShimmerBox width={54} height={54} borderRadius={14} delay={delay} />
              <View style={styles.orderMeta}>
                <View style={styles.rowBetweenNoTop}>
                  <ShimmerBox width={110} height={15} borderRadius={6} delay={delay + 30} />
                  <ShimmerBox width={72} height={22} borderRadius={11} delay={delay + 60} />
                </View>
                <ShimmerBox width="75%" height={12} borderRadius={6} delay={delay + 80} style={styles.mt8} />
                <View style={styles.rowBetween}>
                  <ShimmerBox width={90} height={12} borderRadius={6} delay={delay + 100} />
                  <ShimmerBox width={56} height={15} borderRadius={6} delay={delay + 120} />
                </View>
              </View>
            </View>
          </View>
        );
      })}
    </View>
  );
};

export const ListRowsSkeleton: React.FC<{ count?: number }> = ({ count = 5 }) => {
  const items = Array.from({ length: count }, (_, i) => i);
  return (
    <View style={styles.listWrap}>
      {items.map((idx) => {
        const delay = idx * 80;
        return (
          <View key={idx} style={styles.rowCard}>
            <ShimmerBox width={42} height={42} borderRadius={21} delay={delay} />
            <View style={styles.rowMeta}>
              <ShimmerBox width="65%" height={14} borderRadius={6} delay={delay + 40} />
              <ShimmerBox width="90%" height={12} borderRadius={6} delay={delay + 80} style={styles.mt8} />
            </View>
          </View>
        );
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 12,
  },
  gridCard: {
    width: GRID_CARD_WIDTH,
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 12,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#f1f3f5',
  },
  listWrap: {
    paddingHorizontal: 16,
    paddingTop: 12,
  },
  orderCard: {
    backgroundColor: '#ffffff',
    borderRadius: 18,
    padding: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#f1f3f5',
  },
  rowCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#f1f3f5',
  },
  rowStart: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  orderMeta: {
    flex: 1,
    marginLeft: 12,
  },
  rowMeta: {
    flex: 1,
    marginLeft: 12,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 12,
  },
  rowBetweenNoTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  mt6: { marginTop: 6 },
  mt8: { marginTop: 8 },
  mt10: { marginTop: 10 },
});
