import React, { useCallback, useMemo, useRef } from 'react';
import {
  Animated,
  Easing,
  GestureResponderEvent,
  StyleSheet,
  TouchableOpacity,
  TouchableOpacityProps,
} from 'react-native';
import { useLocalization } from '../i18n/LocalizationProvider';

const NativeAnimatedTouchableOpacity =
  Animated.createAnimatedComponent(TouchableOpacity);

const AnimatedTouchableOpacity = (props: TouchableOpacityProps) => {
  const { accessibilityLabel, onPressIn, onPressOut, style, ...rest } = props;
  const { t } = useLocalization();
  const scale = useRef(new Animated.Value(1)).current;

  const handlePressIn = useCallback((event: GestureResponderEvent) => {
    onPressIn?.(event);
    Animated.timing(scale, {
      toValue: 0.97,
      duration: 90,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    }).start();
  }, [onPressIn, scale]);

  const handlePressOut = useCallback((event: GestureResponderEvent) => {
    onPressOut?.(event);
    Animated.spring(scale, {
      toValue: 1,
      damping: 18,
      stiffness: 280,
      mass: 0.65,
      useNativeDriver: true,
    }).start();
  }, [onPressOut, scale]);

  const animatedStyle = useMemo(() => {
    const transforms = StyleSheet.flatten(style)?.transform;
    return [
      style,
      { transform: [...(Array.isArray(transforms) ? transforms : []), { scale }] },
    ];
  }, [scale, style]);

  return (
    <NativeAnimatedTouchableOpacity
      {...rest}
      accessibilityLabel={
        accessibilityLabel ? t(accessibilityLabel) : accessibilityLabel
      }
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      style={animatedStyle}
    />
  );
};

export default AnimatedTouchableOpacity;
