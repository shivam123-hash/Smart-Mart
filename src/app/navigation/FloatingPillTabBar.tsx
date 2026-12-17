import React, { useEffect, useRef } from 'react';
import {
  Animated,
  Easing,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Icon from '@react-native-vector-icons/feather';

type FeatherIconName = React.ComponentProps<typeof Icon>['name'];

export interface FloatingPillTabBarProps extends BottomTabBarProps {
  getIconName: (routeName: string) => FeatherIconName;
  getBadgeCount?: (routeName: string) => number | undefined;
}

const SPRING_CONFIG = {
  damping: 24,
  stiffness: 150,
  mass: 1,
  useNativeDriver: true,
};

function getCircleTargetX(
  index: number,
  activeIndex: number,
  step: number,
  circleSize: number,
  activeWidth: number,
): number {
  if (index < activeIndex) {
    return index * step;
  }
  if (index === activeIndex) {
    return activeIndex * step + (activeWidth - circleSize) / 2;
  }
  return (index - 1) * step + activeWidth - 4;
}

interface CircleTabProps {
  index: number;
  activeIndex: number;
  step: number;
  circleSize: number;
  activeWidth: number;
  iconName: FeatherIconName;
  badgeCount?: number;
  label: string;
  accessibilityLabel?: string;
  testID?: string;
  onPress: () => void;
  onLongPress: () => void;
}

const CircleTab: React.FC<CircleTabProps> = React.memo(({
  index,
  activeIndex,
  step,
  circleSize,
  activeWidth,
  iconName,
  badgeCount,
  label,
  accessibilityLabel,
  testID,
  onPress,
  onLongPress,
}) => {
  const isFocused = index === activeIndex;
  const targetX = getCircleTargetX(index, activeIndex, step, circleSize, activeWidth);

  const translateX = useRef(new Animated.Value(targetX)).current;
  const circleOpacity = useRef(new Animated.Value(isFocused ? 0 : 1)).current;
  const circleScale = useRef(new Animated.Value(isFocused ? 0.85 : 1)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.spring(translateX, {
        toValue: targetX,
        ...SPRING_CONFIG,
      }),
      Animated.timing(circleOpacity, {
        toValue: isFocused ? 0 : 1,
        duration: 300,
        easing: Easing.bezier(0.32, 0.72, 0, 1),
        useNativeDriver: true,
      }),
      Animated.spring(circleScale, {
        toValue: isFocused ? 0.85 : 1,
        ...SPRING_CONFIG,
      }),
    ]).start();
  }, [targetX, isFocused, translateX, circleOpacity, circleScale]);

  const badgeLabel =
    badgeCount && badgeCount > 0
      ? badgeCount > 99
        ? '99+'
        : String(badgeCount)
      : null;

  return (
    <Animated.View
      pointerEvents={isFocused ? 'none' : 'auto'}
      style={[
        styles.circleSlot,
        {
          width: circleSize,
          height: circleSize,
          opacity: circleOpacity,
          transform: [{ translateX }, { scale: circleScale }],
        },
      ]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityState={isFocused ? { selected: true } : {}}
        accessibilityLabel={accessibilityLabel ?? label}
        testID={testID}
        onPress={onPress}
        onLongPress={onLongPress}
        style={[
          styles.circleButton,
          {
            width: circleSize,
            height: circleSize,
            borderRadius: circleSize / 2,
          },
        ]}
      >
        <View style={styles.iconWrap}>
          <Icon name={iconName} size={20} color="#18271D" />
          {badgeLabel ? (
            <View style={styles.badge}>
              <Text style={styles.badgeText} numberOfLines={1}>
                {badgeLabel}
              </Text>
            </View>
          ) : null}
        </View>
      </Pressable>
    </Animated.View>
  );
});

const FloatingPillTabBar: React.FC<FloatingPillTabBarProps> = ({
  state,
  descriptors,
  navigation,
  getIconName,
  getBadgeCount,
}) => {
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const bottomOffset = Math.max(insets.bottom, 12);

  const circleSize = 52;
  const overlap = 4;
  const step = circleSize - overlap;
  const routeCount = Math.max(state.routes.length, 1);
  const maxBarWidth = Math.min(windowWidth - 32, 400);
  const activeWidth = Math.min(
    158,
    Math.max(126, maxBarWidth - (routeCount - 1) * step),
  );
  const totalWidth = (routeCount - 1) * step + activeWidth;

  const activeIndex = state.index;
  const activeRoute = state.routes[activeIndex];
  const activeOptions = activeRoute ? descriptors[activeRoute.key]?.options : undefined;
  const activeLabel =
    typeof activeOptions?.tabBarLabel === 'string'
      ? activeOptions.tabBarLabel
      : typeof activeOptions?.title === 'string'
        ? activeOptions.title
        : activeRoute?.name ?? '';
  const activeIconName = activeRoute ? getIconName(activeRoute.name) : 'home';
  const activeBadgeCount =
    activeRoute && getBadgeCount ? getBadgeCount(activeRoute.name) : undefined;
  const activeBadgeLabel =
    activeBadgeCount && activeBadgeCount > 0
      ? activeBadgeCount > 99
        ? '99+'
        : String(activeBadgeCount)
      : null;

  const pillTranslateX = useRef(new Animated.Value(activeIndex * step)).current;
  const contentAnim = useRef(new Animated.Value(1)).current;
  const prevActiveIndexRef = useRef(activeIndex);

  useEffect(() => {
    const tabChanged = prevActiveIndexRef.current !== activeIndex;
    prevActiveIndexRef.current = activeIndex;

    if (tabChanged) {
      contentAnim.setValue(0.45);
    }
    Animated.parallel([
      Animated.spring(pillTranslateX, {
        toValue: activeIndex * step,
        ...SPRING_CONFIG,
      }),
      ...(tabChanged
        ? [
            Animated.timing(contentAnim, {
              toValue: 1,
              duration: 340,
              easing: Easing.bezier(0.32, 0.72, 0, 1),
              useNativeDriver: true,
            }),
          ]
        : []),
    ]).start();
  }, [activeIndex, step, pillTranslateX, contentAnim]);

  const contentScale = contentAnim.interpolate({
    inputRange: [0.45, 1],
    outputRange: [0.94, 1],
    extrapolate: 'clamp',
  });

  const labelTranslateX = contentAnim.interpolate({
    inputRange: [0.45, 1],
    outputRange: [4, 0],
    extrapolate: 'clamp',
  });

  return (
    <View
      pointerEvents="box-none"
      style={[styles.floatingWrapper, { bottom: bottomOffset }]}
    >
      <View style={[styles.dockContainer, { width: totalWidth, height: circleSize }]}>
        {state.routes.map((route, index) => {
          const { options } = descriptors[route.key];
          const rawLabel =
            typeof options.tabBarLabel === 'string'
              ? options.tabBarLabel
              : typeof options.title === 'string'
                ? options.title
                : route.name;

          const isFocused = activeIndex === index;

          const onPress = () => {
            const event = navigation.emit({
              type: 'tabPress',
              target: route.key,
              canPreventDefault: true,
            });

            if (!isFocused && !event.defaultPrevented) {
              navigation.navigate(route.name, route.params);
            }
          };

          const onLongPress = () => {
            navigation.emit({
              type: 'tabLongPress',
              target: route.key,
            });
          };

          return (
            <CircleTab
              key={route.key}
              index={index}
              activeIndex={activeIndex}
              step={step}
              circleSize={circleSize}
              activeWidth={activeWidth}
              iconName={getIconName(route.name)}
              badgeCount={getBadgeCount ? getBadgeCount(route.name) : undefined}
              label={rawLabel}
              accessibilityLabel={options.tabBarAccessibilityLabel}
              testID={options.tabBarButtonTestID}
              onPress={onPress}
              onLongPress={onLongPress}
            />
          );
        })}

        {/* Active sliding pill rendered on top with 100% native-driver transform */}
        <Animated.View
          style={[
            styles.activePill,
            {
              width: activeWidth,
              height: circleSize,
              borderRadius: circleSize / 2,
              transform: [{ translateX: pillTranslateX }],
            },
          ]}
        >
          <Animated.View
            style={[
              styles.activeContent,
              {
                opacity: contentAnim,
                transform: [{ scale: contentScale }],
              },
            ]}
          >
            <View style={styles.iconWrap}>
              <Icon name={activeIconName} size={20} color="#ffffff" />
              {activeBadgeLabel ? (
                <View style={[styles.badge, styles.badgeActive]}>
                  <Text style={[styles.badgeText, styles.badgeTextActive]} numberOfLines={1}>
                    {activeBadgeLabel}
                  </Text>
                </View>
              ) : null}
            </View>
            <Animated.Text
              style={[
                styles.activeLabel,
                { transform: [{ translateX: labelTranslateX }] },
              ]}
              numberOfLines={1}
            >
              {activeLabel}
            </Animated.Text>
          </Animated.View>
        </Animated.View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  floatingWrapper: {
    position: 'absolute',
    left: 16,
    right: 16,
    backgroundColor: 'transparent',
    alignItems: 'center',
  },
  dockContainer: {
    position: 'relative',
    backgroundColor: 'transparent',
  },
  circleSlot: {
    position: 'absolute',
    top: 0,
    left: 0,
    zIndex: 1,
  },
  circleButton: {
    backgroundColor: '#ffffff',
    borderWidth: 1.5,
    borderColor: '#E2EAE4',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#0E1F13',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 3,
  },
  activePill: {
    position: 'absolute',
    top: 0,
    left: 0,
    zIndex: 3,
    backgroundColor: '#258B3E',
    borderWidth: 2,
    borderColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    shadowColor: '#0E1F13',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 10,
    elevation: 4,
  },
  activeContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconWrap: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  activeLabel: {
    marginLeft: 8,
    fontFamily: 'Poppins-SemiBold',
    fontSize: 13,
    color: '#ffffff',
    includeFontPadding: false,
  },
  badge: {
    position: 'absolute',
    top: -6,
    right: -10,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: '#258B3E',
    borderWidth: 1.5,
    borderColor: '#ffffff',
    paddingHorizontal: 3.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeActive: {
    backgroundColor: '#ffffff',
    borderColor: '#258B3E',
  },
  badgeText: {
    color: '#ffffff',
    fontFamily: 'Poppins-SemiBold',
    fontSize: 8.5,
    lineHeight: 11,
  },
  badgeTextActive: {
    color: '#258B3E',
  },
});

export default FloatingPillTabBar;
